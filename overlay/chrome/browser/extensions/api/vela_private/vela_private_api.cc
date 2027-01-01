// Part of Vela.

#include "chrome/browser/extensions/api/vela_private/vela_private_api.h"

#include <memory>
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "base/base64.h"
#include "base/functional/bind.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/thread_pool.h"
#include "base/time/time.h"
#include "base/values.h"
#include "base/win/registry.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/favicon/favicon_service_factory.h"
#include "chrome/browser/history/history_service_factory.h"
#include "chrome/browser/lifetime/application_lifetime.h"
#include "chrome/browser/password_manager/factories/profile_password_store_factory.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/common/pref_names.h"
#include "components/favicon/core/favicon_service.h"
#include "components/history/core/browser/history_service.h"
#include "components/history/core/browser/history_types.h"
#include "components/keyed_service/core/service_access_type.h"
#include "components/os_crypt/async/browser/os_crypt_async.h"
#include "components/os_crypt/async/common/encryptor.h"
#include "components/password_manager/core/browser/password_store/password_store_interface.h"
#include "components/prefs/pref_service.h"
#include "components/user_prefs/user_prefs.h"
#include "content/public/browser/browser_context.h"
#include "url/gurl.h"
#include "vela/browser/page_translation.h"
#include "vela/browser/quick_button.h"
#include "vela/extensions/translate_menu_observer.h"
#include "vela/import/browser_data.h"
#include "vela/media/media_service.h"
#include "vela/selection/options.h"
#include "vela/sync/password_vault.h"
#include "vela/ui/glass.h"
#include "vela/updates/update_service.h"

namespace extensions {

namespace {

// Empty if it is not an ordinary web address.
GURL WebAddress(const std::string* text) {
  const GURL url(text ? *text : std::string());
  return url.is_valid() && url.SchemeIsHTTPOrHTTPS() ? url : GURL();
}

scoped_refptr<password_manager::PasswordStoreInterface> PasswordsOf(
    content::BrowserContext* context) {
  return ProfilePasswordStoreFactory::GetForProfile(
      Profile::FromBrowserContext(context), ServiceAccessType::EXPLICIT_ACCESS);
}

using VaultCallback =
    base::OnceCallback<void(std::unique_ptr<vela::PasswordVault>)>;

// Gives null if the passwords are not synchronized here.
void OpenVault(content::BrowserContext* context, VaultCallback done) {
  std::string stored = user_prefs::UserPrefs::Get(context)->GetString(
      vela::kPasswordKeyPref);
  if (stored.empty()) {
    std::move(done).Run(nullptr);
    return;
  }
  g_browser_process->os_crypt_async()->GetInstance(base::BindOnce(
      [](std::string stored, VaultCallback done,
         scoped_refptr<os_crypt_async::Encryptor> encryptor) {
        const std::optional<std::vector<uint8_t>> sealed =
            base::Base64Decode(stored);
        const std::optional<std::string> key =
            sealed ? encryptor->DecryptData(*sealed) : std::nullopt;
        std::unique_ptr<vela::PasswordVault> vault;
        if (key && key->size() == vela::PasswordVault::kKeySize) {
          vault = std::make_unique<vela::PasswordVault>(
              base::as_byte_span(*key).first<vela::PasswordVault::kKeySize>());
        }
        std::move(done).Run(std::move(vault));
      },
      std::move(stored), std::move(done)));
}

}  // namespace

ExtensionFunction::ResponseAction VelaPrivateSetTranslationFunction::Run() {
  EXTENSION_FUNCTION_VALIDATE(args().size() >= 3);
  EXTENSION_FUNCTION_VALIDATE(args()[0].is_int());
  EXTENSION_FUNCTION_VALIDATE(args()[1].is_string());
  EXTENSION_FUNCTION_VALIDATE(args()[2].is_bool());
  vela::TranslateMenuObserver::OnTranslation(
      args()[0].GetInt(), base::UTF8ToUTF16(args()[1].GetString()),
      args()[2].GetBool(),
      args().size() > 3 && args()[3].is_string()
          ? base::UTF8ToUTF16(args()[3].GetString())
          : std::u16string());
  return RespondNow(NoArguments());
}

ExtensionFunction::ResponseAction VelaPrivateSetPageTranslatedFunction::Run() {
  EXTENSION_FUNCTION_VALIDATE(args().size() >= 2);
  EXTENSION_FUNCTION_VALIDATE(args()[0].is_int());
  EXTENSION_FUNCTION_VALIDATE(args()[1].is_bool());
  vela::PageTranslation::SetTranslated(args()[0].GetInt(), args()[1].GetBool());
  return RespondNow(NoArguments());
}

ExtensionFunction::ResponseAction VelaPrivateGetGlassFunction::Run() {
  return RespondNow(WithArguments(static_cast<int>(vela::GetGlass())));
}

ExtensionFunction::ResponseAction VelaPrivateGetQuickButtonFunction::Run() {
  const PrefService* prefs = user_prefs::UserPrefs::Get(browser_context());
  base::DictValue state;
  state.Set("visible", prefs->GetBoolean(prefs::kShowHomeButton));
  // "url" is empty when the button opens the new tab page.
  state.Set("url", prefs->GetBoolean(prefs::kHomePageIsNewTabPage)
                       ? std::string()
                       : prefs->GetString(prefs::kHomePage));
  const base::DictValue& look = prefs->GetDict(vela::kQuickButtonPref);
  for (const char* key : {"title", "png", "iconUrl"}) {
    // The icon may belong to an address that was changed elsewhere.
    const std::string* value =
        look.FindString(std::string_view(key) == "iconUrl" ? "url" : key);
    state.Set(key, value ? *value : std::string());
  }
  return RespondNow(WithArguments(std::move(state)));
}

ExtensionFunction::ResponseAction VelaPrivateSetQuickButtonFunction::Run() {
  EXTENSION_FUNCTION_VALIDATE(args().size() >= 1 && args()[0].is_dict());
  const base::DictValue& options = args()[0].GetDict();
  PrefService* prefs = user_prefs::UserPrefs::Get(browser_context());
  if (std::optional<bool> visible = options.FindBool("visible")) {
    prefs->SetBoolean(prefs::kShowHomeButton, *visible);
  }
  if (const std::string* address = options.FindString("url")) {
    const GURL url(*address);
    if (!url.is_valid() || !url.SchemeIsHTTPOrHTTPS()) {
      return RespondNow(Error("Only http and https addresses are allowed"));
    }
    const std::string* title = options.FindString("title");
    const std::string* png = options.FindString("png");
    prefs->SetDict(vela::kQuickButtonPref,
                   base::DictValue()
                       .Set("url", url.spec())
                       .Set("title", title ? *title : url.host())
                       .Set("png", png ? *png : std::string()));
    prefs->SetString(prefs::kHomePage, url.spec());
    prefs->SetBoolean(prefs::kHomePageIsNewTabPage, false);
  }
  return RespondNow(NoArguments());
}

ExtensionFunction::ResponseAction
VelaPrivateGetSelectionOptionsFunction::Run() {
  return RespondNow(WithArguments(vela::selection::DescribeOptions(
      *user_prefs::UserPrefs::Get(browser_context()))));
}

ExtensionFunction::ResponseAction
VelaPrivateSetSelectionOptionsFunction::Run() {
  EXTENSION_FUNCTION_VALIDATE(args().size() >= 1 && args()[0].is_dict());
  vela::selection::SaveOptions(*user_prefs::UserPrefs::Get(browser_context()),
                               args()[0].GetDict());
  return RespondNow(NoArguments());
}

ExtensionFunction::ResponseAction VelaPrivateGetAcceptedTermsFunction::Run() {
  // Written by the setup window, see tools/setup/Setup.cs.
  std::wstring version;
  base::win::RegKey(HKEY_CURRENT_USER, L"Software\\Velum", KEY_QUERY_VALUE)
      .ReadValue(L"AcceptedTerms", &version);
  return RespondNow(WithArguments(base::WideToUTF8(version)));
}

ExtensionFunction::ResponseAction VelaPrivateDescribeMediaFunction::Run() {
  EXTENSION_FUNCTION_VALIDATE(args().size() >= 1 && args()[0].is_dict());
  const base::DictValue& options = args()[0].GetDict();
  const GURL url = WebAddress(options.FindString("url"));
  if (url.is_empty()) {
    return RespondNow(Error("Only http and https addresses are allowed"));
  }
  vela::MediaService::Get(browser_context())
      ->Describe(url, WebAddress(options.FindString("referrer")),
                 base::BindOnce(
                     [](scoped_refptr<VelaPrivateDescribeMediaFunction> self,
                        std::string json, std::string error) {
                       self->Respond(self->WithArguments(
                           base::DictValue()
                               .Set("json", std::move(json))
                               .Set("error", std::move(error))));
                     },
                     base::WrapRefCounted(this)));
  return RespondLater();
}

ExtensionFunction::ResponseAction VelaPrivateStartMediaFunction::Run() {
  EXTENSION_FUNCTION_VALIDATE(args().size() >= 1 && args()[0].is_dict());
  const base::DictValue& options = args()[0].GetDict();
  const std::string* const id = options.FindString("id");
  vela::MediaRequest request;
  request.url = WebAddress(options.FindString("url"));
  request.referrer = WebAddress(options.FindString("referrer"));
  if (!id || request.url.is_empty()) {
    return RespondNow(Error("Only http and https addresses are allowed"));
  }
  request.audio_only = options.FindBool("audio").value_or(false);
  request.height = options.FindInt("height").value_or(0);
  request.item = options.FindInt("item").value_or(0);
  request.start = options.FindDouble("start").value_or(0);
  request.end = options.FindDouble("end").value_or(0);
  EXTENSION_FUNCTION_VALIDATE(request.height >= 0 && request.start >= 0 &&
                              request.end >= 0);
  vela::MediaService::Get(browser_context())->Start(*id, request);
  return RespondNow(NoArguments());
}

ExtensionFunction::ResponseAction VelaPrivateCancelMediaFunction::Run() {
  EXTENSION_FUNCTION_VALIDATE(args().size() >= 1 && args()[0].is_string());
  vela::MediaService::Get(browser_context())->Cancel(args()[0].GetString());
  return RespondNow(NoArguments());
}

ExtensionFunction::ResponseAction VelaPrivateAnnounceMediaFunction::Run() {
  EXTENSION_FUNCTION_VALIDATE(args().size() >= 1 && args()[0].is_string());
  vela::MediaService::Get(browser_context())->Announce(args()[0].GetString());
  return RespondNow(NoArguments());
}

ExtensionFunction::ResponseAction VelaPrivateGetMediaTasksFunction::Run() {
  return RespondNow(WithArguments(
      vela::MediaService::Get(browser_context())->GetTasks()));
}

ExtensionFunction::ResponseAction VelaPrivateUpdateMediaToolsFunction::Run() {
  EXTENSION_FUNCTION_VALIDATE(args().size() >= 1 && args()[0].is_int());
  vela::MediaService::Get(browser_context())
      ->Update(base::Minutes(args()[0].GetInt()),
               base::BindOnce(
                   [](scoped_refptr<VelaPrivateUpdateMediaToolsFunction> self,
                      bool updated) {
                     self->Respond(self->WithArguments(updated));
                   },
                   base::WrapRefCounted(this)));
  return RespondLater();
}

ExtensionFunction::ResponseAction VelaPrivateGetUpdateStateFunction::Run() {
  return RespondNow(WithArguments(vela::UpdateService::Get().GetState()));
}

ExtensionFunction::ResponseAction VelaPrivateCheckForUpdateFunction::Run() {
  vela::UpdateService::Get().Check(/*by_user=*/true);
  return RespondNow(NoArguments());
}

ExtensionFunction::ResponseAction
VelaPrivateSetAutomaticUpdatesFunction::Run() {
  EXTENSION_FUNCTION_VALIDATE(args().size() >= 1 && args()[0].is_bool());
  vela::UpdateService::Get().SetAutomatic(args()[0].GetBool());
  return RespondNow(NoArguments());
}

ExtensionFunction::ResponseAction VelaPrivateRestartBrowserFunction::Run() {
  chrome::AttemptRestart();
  return RespondNow(NoArguments());
}

ExtensionFunction::ResponseAction VelaPrivateSetSyncStateFunction::Run() {
  EXTENSION_FUNCTION_VALIDATE(args().size() >= 1 && args()[0].is_string());
  user_prefs::UserPrefs::Get(browser_context())
      ->SetString(vela::kSyncStatePref, args()[0].GetString());
  return RespondNow(NoArguments());
}

ExtensionFunction::ResponseAction VelaPrivateSetPasswordKeyFunction::Run() {
  EXTENSION_FUNCTION_VALIDATE(args().size() >= 1 && args()[0].is_string());
  if (args()[0].GetString().empty()) {
    user_prefs::UserPrefs::Get(browser_context())
        ->ClearPref(vela::kPasswordKeyPref);
    return RespondNow(NoArguments());
  }
  const std::optional<std::vector<uint8_t>> key =
      base::Base64Decode(args()[0].GetString());
  if (!key || key->size() != vela::PasswordVault::kKeySize) {
    return RespondNow(Error("Not a key"));
  }
  g_browser_process->os_crypt_async()->GetInstance(base::BindOnce(
      [](scoped_refptr<VelaPrivateSetPasswordKeyFunction> self, std::string key,
         scoped_refptr<os_crypt_async::Encryptor> encryptor) {
        const std::optional<std::vector<uint8_t>> sealed =
            encryptor->EncryptString(key);
        if (!sealed || !self->browser_context()) {
          self->Respond(self->Error("The key cannot be stored"));
          return;
        }
        user_prefs::UserPrefs::Get(self->browser_context())
            ->SetString(vela::kPasswordKeyPref, base::Base64Encode(*sealed));
        self->Respond(self->NoArguments());
      },
      base::WrapRefCounted(this), std::string(key->begin(), key->end())));
  return RespondLater();
}

ExtensionFunction::ResponseAction VelaPrivateExportPasswordsFunction::Run() {
  OpenVault(
      browser_context(),
      base::BindOnce(
          [](scoped_refptr<VelaPrivateExportPasswordsFunction> self,
             std::unique_ptr<vela::PasswordVault> vault) {
            if (!vault || !self->browser_context()) {
              self->Respond(self->Error("No key for the passwords"));
              return;
            }
            vela::PasswordVault::Export(
                std::move(vault), PasswordsOf(self->browser_context()),
                base::BindOnce(
                    [](scoped_refptr<VelaPrivateExportPasswordsFunction> self,
                       bool success, base::ListValue records) {
                      self->Respond(
                          success ? self->WithArguments(std::move(records))
                                  : self->Error("The passwords cannot be read"));
                    },
                    self));
          },
          base::WrapRefCounted(this)));
  return RespondLater();
}

ExtensionFunction::ResponseAction VelaPrivateImportPasswordsFunction::Run() {
  EXTENSION_FUNCTION_VALIDATE(args().size() >= 1 && args()[0].is_list());
  OpenVault(
      browser_context(),
      base::BindOnce(
          [](scoped_refptr<VelaPrivateImportPasswordsFunction> self,
             base::ListValue changes,
             std::unique_ptr<vela::PasswordVault> vault) {
            if (!vault || !self->browser_context()) {
              self->Respond(self->Error("No key for the passwords"));
              return;
            }
            vela::PasswordVault::Import(
                std::move(vault), PasswordsOf(self->browser_context()),
                std::move(changes),
                base::BindOnce(
                    [](scoped_refptr<VelaPrivateImportPasswordsFunction> self,
                       int applied) {
                      self->Respond(
                          applied >= 0
                              ? self->WithArguments(applied)
                              : self->Error("The passwords cannot be changed"));
                    },
                    self));
          },
          base::WrapRefCounted(this), args()[0].GetList().Clone()));
  return RespondLater();
}

ExtensionFunction::ResponseAction VelaPrivateFindBrowsersFunction::Run() {
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock(), base::TaskPriority::USER_VISIBLE},
      base::BindOnce(&vela::FindBrowsers),
      base::BindOnce(
          [](scoped_refptr<VelaPrivateFindBrowsersFunction> self,
             base::ListValue browsers) {
            self->Respond(self->WithArguments(std::move(browsers)));
          },
          base::WrapRefCounted(this)));
  return RespondLater();
}

ExtensionFunction::ResponseAction VelaPrivateReadBrowserFunction::Run() {
  EXTENSION_FUNCTION_VALIDATE(args().size() >= 2 && args()[0].is_string() &&
                              args()[1].is_string());
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock(), base::TaskPriority::USER_VISIBLE},
      base::BindOnce(
          [](std::string browser, std::string profile) {
            return vela::ReadBrowser(browser, profile);
          },
          args()[0].GetString(), args()[1].GetString()),
      base::BindOnce(
          [](scoped_refptr<VelaPrivateReadBrowserFunction> self,
             std::optional<base::DictValue> data) {
            self->Respond(data ? self->WithArguments(std::move(*data))
                               : self->Error("No such profile"));
          },
          base::WrapRefCounted(this)));
  return RespondLater();
}

ExtensionFunction::ResponseAction VelaPrivateImportHistoryFunction::Run() {
  EXTENSION_FUNCTION_VALIDATE(args().size() >= 4 && args()[0].is_string() &&
                              args()[1].is_string() &&
                              (args()[2].is_double() || args()[2].is_int()) &&
                              args()[3].is_list());
  std::vector<std::string> bookmarks;
  for (const base::Value& page : args()[3].GetList()) {
    if (page.is_string()) {
      bookmarks.push_back(page.GetString());
    }
  }
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock(), base::TaskPriority::USER_VISIBLE},
      base::BindOnce(
          [](std::string browser, std::string profile, base::Time since,
             std::vector<std::string> bookmarks) {
            return vela::ReadHistory(browser, profile, since, bookmarks);
          },
          args()[0].GetString(), args()[1].GetString(),
          base::Time::FromMillisecondsSinceUnixEpoch(args()[2].GetDouble()),
          std::move(bookmarks)),
      base::BindOnce(
          [](scoped_refptr<VelaPrivateImportHistoryFunction> self,
             std::optional<vela::BrowserHistory> data) {
            if (!data || !self->browser_context()) {
              self->Respond(self->Error("The history cannot be read"));
              return;
            }
            Profile* profile =
                Profile::FromBrowserContext(self->browser_context());
            history::HistoryService* history =
                HistoryServiceFactory::GetForProfile(
                    profile, ServiceAccessType::EXPLICIT_ACCESS);
            favicon::FaviconService* icons =
                FaviconServiceFactory::GetForProfile(
                    profile, ServiceAccessType::EXPLICIT_ACCESS);
            if (!history || !icons) {
              self->Respond(self->Error("There is no history here"));
              return;
            }
            const int pages = static_cast<int>(data->pages.size());
            if (pages) {
              history->AddPagesWithDetails(
                  data->pages, history::SOURCE_OS_MIGRATION_IMPORTED);
            }
            // After the pages: icons of unknown ones are thrown away.
            if (!data->icons.empty()) {
              icons->SetImportedFavicons(data->icons);
            }
            self->Respond(self->WithArguments(pages));
          },
          base::WrapRefCounted(this)));
  return RespondLater();
}

}  // namespace extensions
