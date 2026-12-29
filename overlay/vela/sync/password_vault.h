// Part of Vela.

#ifndef VELA_SYNC_PASSWORD_VAULT_H_
#define VELA_SYNC_PASSWORD_VAULT_H_

#include <array>
#include <cstdint>
#include <memory>
#include <string>
#include <string_view>
#include <vector>

#include "base/containers/span.h"
#include "base/functional/callback.h"
#include "base/memory/scoped_refptr.h"
#include "base/values.h"

class PrefRegistrySimple;

namespace password_manager {
class PasswordStoreInterface;
}

namespace vela {

// Profile preference: the key of the passwords, encrypted by Windows.
inline constexpr char kPasswordKeyPref[] = "vela.sync.password_key";

// Profile preference: what the menu says about the sync: "" (off), "ok",
// "running" or "error". See velaPrivate.setSyncState.
inline constexpr char kSyncStatePref[] = "vela.sync.state";

// Lets the sync, which is written in JavaScript, carry passwords it cannot
// read. A record is {id, tag, time, sealed}: `id` names the login and is the same on
// every device, `tag` changes with the contents, `time` is when
// it was changed, `sealed` is the login itself
// in AES-256-GCM. All but the time are made with keys derived from the one that is
// given here, so nothing in a record can be guessed without it.
class PasswordVault {
 public:
  static constexpr size_t kKeySize = 32;
  using ExportCallback =
      base::OnceCallback<void(bool success, base::ListValue records)>;
  // Gets the number of applied changes, or -1.
  using ImportCallback = base::OnceCallback<void(int applied)>;

  static void RegisterProfilePrefs(PrefRegistrySimple* registry);

  explicit PasswordVault(base::span<const uint8_t, kKeySize> key);
  PasswordVault(const PasswordVault&) = delete;
  PasswordVault& operator=(const PasswordVault&) = delete;
  ~PasswordVault();

  // Both keep the vault alive until they are done.
  static void Export(std::unique_ptr<PasswordVault> vault,
                     scoped_refptr<password_manager::PasswordStoreInterface>,
                     ExportCallback done);
  // `changes`: records, or {id} for a login that was deleted elsewhere. If one
  // of them cannot be opened, none is applied.
  static void Import(std::unique_ptr<PasswordVault> vault,
                     scoped_refptr<password_manager::PasswordStoreInterface>,
                     base::ListValue changes,
                     ImportCallback done);

  // Public for the implementation.
  std::string Name(std::string_view text) const;
  std::string Tag(std::string_view text) const;
  std::string Seal(std::string_view id, std::string_view text) const;
  // Empty if it was not sealed with this key for this id.
  std::string Open(std::string_view id, std::string_view sealed) const;

 private:
  using Key = std::array<uint8_t, kKeySize>;
  Key name_key_;
  Key tag_key_;
  Key seal_key_;
};

}  // namespace vela

#endif  // VELA_SYNC_PASSWORD_VAULT_H_
