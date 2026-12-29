// Part of Vela.

#include "vela/sync/password_vault.h"

#include <algorithm>
#include <map>
#include <optional>
#include <utility>

#include "base/base64.h"
#include "base/functional/bind.h"
#include "base/json/json_reader.h"
#include "base/json/json_writer.h"
#include "base/location.h"
#include "base/memory/weak_ptr.h"
#include "base/strings/strcat.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/utf_string_conversions.h"
#include "base/time/time.h"
#include "components/password_manager/core/browser/password_store/password_store_consumer.h"
#include "components/password_manager/core/browser/password_store/password_store_interface.h"
#include "components/password_manager/core/browser/password_store/stored_credential.h"
#include "components/prefs/pref_registry_simple.h"
#include "crypto/aead.h"
#include "crypto/hash.h"
#include "crypto/hmac.h"
#include "crypto/kdf.h"
#include "crypto/random.h"

namespace vela {

namespace {

using password_manager::PasswordForm;
using password_manager::PasswordStoreBackendError;
using password_manager::PasswordStoreConsumer;
using password_manager::PasswordStoreInterface;
using password_manager::StoredCredential;
using Logins =
    base::expected<std::vector<StoredCredential>, PasswordStoreBackendError>;

constexpr size_t kNonceSize = 12;

std::array<uint8_t, PasswordVault::kKeySize> Derive(
    base::span<const uint8_t> key,
    std::string_view purpose) {
  return crypto::kdf::Hkdf<PasswordVault::kKeySize>(
      crypto::hash::kSha256, key, {}, base::as_byte_span(purpose));
}

// "Never save for this site" and signing in through another site stay local.
bool IsCarried(const StoredCredential& login) {
  return !login.blocked_by_user && !login.federation_origin.IsValid() &&
         login.scheme != PasswordForm::Scheme::kUsernameOnly &&
         !login.password_value.empty();
}

// What the store itself tells logins apart by. JSON keeps the parts separate.
std::string IdentityOf(const StoredCredential& login) {
  return base::WriteJson(base::ListValue()
                             .Append(login.signon_realm)
                             .Append(login.url.spec())
                             .Append(base::UTF16ToUTF8(login.username_element))
                             .Append(base::UTF16ToUTF8(login.username_value))
                             .Append(base::UTF16ToUTF8(login.password_element)))
      .value_or(std::string());
}

// The part that matters. Two devices with the same login get the same text, so
// the times and the like must stay out of it.
std::string EssenceOf(const StoredCredential& login) {
  return base::WriteJson(
             base::ListValue()
                 .Append(IdentityOf(login))
                 .Append(base::UTF16ToUTF8(login.password_value.value()))
                 .Append(base::UTF16ToUTF8(login.GetPasswordNote())))
      .value_or(std::string());
}

double ChangedAt(const StoredCredential& login) {
  return std::max(login.date_created, login.date_password_modified)
      .InMillisecondsFSinceUnixEpochIgnoringNull();
}

std::string Write(const StoredCredential& login) {
  return base::WriteJson(
             base::DictValue()
                 .Set("scheme", static_cast<int>(login.scheme))
                 .Set("realm", login.signon_realm)
                 .Set("url", login.url.spec())
                 .Set("action", login.action.spec())
                 .Set("userField", base::UTF16ToUTF8(login.username_element))
                 .Set("user", base::UTF16ToUTF8(login.username_value))
                 .Set("passwordField",
                      base::UTF16ToUTF8(login.password_element))
                 .Set("password",
                      base::UTF16ToUTF8(login.password_value.value()))
                 .Set("note", base::UTF16ToUTF8(login.GetPasswordNote()))
                 .Set("created",
                      login.date_created.InMillisecondsFSinceUnixEpoch()))
      .value_or(std::string());
}

std::optional<StoredCredential> Read(std::string_view text) {
  const std::optional<base::DictValue> dict =
      base::JSONReader::ReadDict(text, base::JSON_PARSE_RFC);
  if (!dict) {
    return std::nullopt;
  }
  const auto string = [&](std::string_view key) {
    const std::string* value = dict->FindString(key);
    return value ? *value : std::string();
  };
  const int scheme = dict->FindInt("scheme").value_or(-1);
  StoredCredential login;
  login.signon_realm = string("realm");
  login.url = GURL(string("url"));
  if (scheme < 0 || scheme >= static_cast<int>(PasswordForm::Scheme::kUsernameOnly) ||
      login.signon_realm.empty() || !login.url.is_valid() ||
      string("password").empty()) {
    return std::nullopt;
  }
  login.scheme = static_cast<PasswordForm::Scheme>(scheme);
  login.action = GURL(string("action"));
  login.username_element = base::UTF8ToUTF16(string("userField"));
  login.username_value = base::UTF8ToUTF16(string("user"));
  login.password_element = base::UTF8ToUTF16(string("passwordField"));
  login.password_value = password_manager::PasswordString(
      base::UTF8ToUTF16(string("password")));
  if (const std::string note = string("note"); !note.empty()) {
    login.SetPasswordNote(base::UTF8ToUTF16(note));
  }
  login.date_created = base::Time::FromMillisecondsSinceUnixEpoch(
      dict->FindDouble("created").value_or(0));
  return login;
}

// Asks the store once, answers and deletes itself.
class Reader : public PasswordStoreConsumer {
 public:
  using Callback = base::OnceCallback<void(Logins)>;

  static void Start(scoped_refptr<PasswordStoreInterface> store,
                    Callback done) {
    auto* reader = new Reader(store, std::move(done));
    store->GetAllLogins(reader->weak_factory_.GetWeakPtr());
  }

  void OnGetPasswordStoreResultsOrErrorFrom(PasswordStoreInterface* store,
                                            Logins logins) override {
    std::move(done_).Run(std::move(logins));
    delete this;
  }

 private:
  Reader(scoped_refptr<PasswordStoreInterface> store, Callback done)
      : store_(std::move(store)), done_(std::move(done)) {}
  ~Reader() override = default;

  const scoped_refptr<PasswordStoreInterface> store_;
  Callback done_;
  base::WeakPtrFactory<Reader> weak_factory_{this};
};

}  // namespace

// static
void PasswordVault::RegisterProfilePrefs(PrefRegistrySimple* registry) {
  registry->RegisterStringPref(kPasswordKeyPref, std::string());
  registry->RegisterStringPref(kSyncStatePref, std::string());
}

PasswordVault::PasswordVault(base::span<const uint8_t, kKeySize> key)
    : name_key_(Derive(key, "velum passwords name")),
      tag_key_(Derive(key, "velum passwords tag")),
      seal_key_(Derive(key, "velum passwords seal")) {}

PasswordVault::~PasswordVault() = default;

std::string PasswordVault::Name(std::string_view text) const {
  return base::HexEncode(
      crypto::hmac::SignSha256(name_key_, base::as_byte_span(text)));
}

std::string PasswordVault::Tag(std::string_view text) const {
  return base::Base64Encode(
      crypto::hmac::SignSha256(tag_key_, base::as_byte_span(text)));
}

std::string PasswordVault::Seal(std::string_view id,
                                std::string_view text) const {
  std::vector<uint8_t> result(kNonceSize);
  crypto::RandBytes(result);
  const std::vector<uint8_t> body = crypto::aead::Seal(
      crypto::aead::AES_256_GCM, seal_key_, base::as_byte_span(text), result,
      base::as_byte_span(id));
  result.insert(result.end(), body.begin(), body.end());
  return base::Base64Encode(result);
}

std::string PasswordVault::Open(std::string_view id,
                                std::string_view sealed) const {
  const std::optional<std::vector<uint8_t>> bytes = base::Base64Decode(sealed);
  if (!bytes || bytes->size() <= kNonceSize) {
    return std::string();
  }
  const auto span = base::span(*bytes);
  const std::optional<std::vector<uint8_t>> text = crypto::aead::Open(
      crypto::aead::AES_256_GCM, seal_key_, span.subspan(kNonceSize),
      span.first(kNonceSize), base::as_byte_span(id));
  return text ? std::string(text->begin(), text->end()) : std::string();
}

// static
void PasswordVault::Export(std::unique_ptr<PasswordVault> vault,
                           scoped_refptr<PasswordStoreInterface> store,
                           ExportCallback done) {
  Reader::Start(
      std::move(store),
      base::BindOnce(
          [](std::unique_ptr<PasswordVault> vault, ExportCallback done,
             Logins logins) {
            base::ListValue records;
            if (!logins.has_value()) {
              // Not the same as no passwords: that would delete them all.
              std::move(done).Run(false, std::move(records));
              return;
            }
            for (const StoredCredential& login : *logins) {
              if (!IsCarried(login)) {
                continue;
              }
              const std::string id = vault->Name(IdentityOf(login));
              records.Append(base::DictValue()
                                 .Set("id", id)
                                 .Set("time", ChangedAt(login))
                                 .Set("tag", vault->Tag(EssenceOf(login)))
                                 .Set("sealed", vault->Seal(id, Write(login))));
            }
            std::move(done).Run(true, std::move(records));
          },
          std::move(vault), std::move(done)));
}

// static
void PasswordVault::Import(std::unique_ptr<PasswordVault> vault,
                           scoped_refptr<PasswordStoreInterface> store,
                           base::ListValue changes,
                           ImportCallback done) {
  // Nothing for an id: the login was deleted.
  std::map<std::string, std::optional<StoredCredential>> wanted;
  for (const base::Value& change : changes) {
    const std::string* id =
        change.is_dict() ? change.GetDict().FindString("id") : nullptr;
    if (!id) {
      std::move(done).Run(-1);
      return;
    }
    const std::string* sealed = change.GetDict().FindString("sealed");
    std::optional<StoredCredential> login;
    if (sealed) {
      login = Read(vault->Open(*id, *sealed));
      if (!login || vault->Name(IdentityOf(*login)) != *id) {
        std::move(done).Run(-1);
        return;
      }
    }
    wanted.insert_or_assign(*id, std::move(login));
  }
  Reader::Start(
      store,
      base::BindOnce(
          [](std::unique_ptr<PasswordVault> vault,
             scoped_refptr<PasswordStoreInterface> store,
             std::map<std::string, std::optional<StoredCredential>> wanted,
             ImportCallback done, Logins logins) {
            if (!logins.has_value()) {
              std::move(done).Run(-1);
              return;
            }
            int applied = 0;
            std::vector<StoredCredential> updated;
            for (StoredCredential& login : *logins) {
              if (!IsCarried(login)) {
                continue;
              }
              const auto found = wanted.find(vault->Name(IdentityOf(login)));
              if (found == wanted.end()) {
                continue;
              }
              ++applied;
              if (found->second) {
                // The times of use and the like are this computer's own.
                login.password_value = found->second->password_value;
                login.action = found->second->action;
                login.date_created = found->second->date_created;
                login.date_password_modified = base::Time::Now();
                login.SetPasswordNote(found->second->GetPasswordNote());
                updated.push_back(std::move(login));
              } else {
                store->RemoveLogin(FROM_HERE, login);
              }
              wanted.erase(found);
            }
            std::vector<StoredCredential> added;
            for (auto& [id, login] : wanted) {
              if (login) {
                ++applied;
                login->date_password_modified = base::Time::Now();
                added.push_back(std::move(*login));
              }
            }
            auto finish = base::BindOnce(std::move(done), applied);
            store->UpdateLogins(
                std::move(updated),
                base::BindOnce(
                    [](scoped_refptr<PasswordStoreInterface> store,
                       std::vector<StoredCredential> added,
                       base::OnceClosure finish) {
                      store->AddLogins(std::move(added), std::move(finish));
                    },
                    store, std::move(added), std::move(finish)));
          },
          std::move(vault), store, std::move(wanted), std::move(done)));
}

}  // namespace vela
