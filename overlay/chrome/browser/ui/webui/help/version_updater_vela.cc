// Part of Vela. The state of our updates for chrome://settings/help.

#include <memory>
#include <optional>
#include <string>
#include <tuple>
#include <utility>

#include "base/functional/bind.h"
#include "base/strings/strcat.h"
#include "base/strings/utf_string_conversions.h"
#include "base/time/time.h"
#include "base/timer/timer.h"
#include "base/values.h"
#include "chrome/browser/ui/webui/help/version_updater.h"
#include "vela/text/text.h"
#include "vela/updates/update_service.h"

namespace {

std::u16string Reason(const std::string& reason) {
  if (reason == "signature") {
    return vela::Text(
        u"Подпись обновления не подошла, поэтому Velum его не установил. "
        u"Попробуйте позже.");
  }
  if (reason == "damaged") {
    return vela::Text(
        u"Файл обновления скачался с ошибкой. Попробуйте ещё раз.");
  }
  if (reason == "disk") {
    return vela::Text(
        u"Не удалось сохранить обновление. Проверьте, есть ли место на диске.");
  }
  if (reason == "install") {
    return vela::Text(
        u"Обновление скачано, но не установилось. Попробуйте ещё раз или "
        u"скачайте установщик.");
  }
  return vela::Text(
      u"Не удалось связаться с GitHub. Проверьте интернет и попробуйте ещё "
      u"раз.");
}

class VelaVersionUpdater : public VersionUpdater {
 public:
  VelaVersionUpdater() = default;
  VelaVersionUpdater(const VelaVersionUpdater&) = delete;
  VelaVersionUpdater& operator=(const VelaVersionUpdater&) = delete;

  // The page asks once when it opens, after that only the user does.
  void CheckForUpdate(StatusCallback callback, PromoteCallback) override {
    callback_ = std::move(callback);
    auto& service = vela::UpdateService::Get();
    if (opened_ || *service.GetState().FindBool("automatic")) {
      service.Check(/*by_user=*/opened_);
      looked_ = true;
    }
    opened_ = true;
    shown_ = {};
    Report();
    timer_.Start(FROM_HERE, base::Milliseconds(400),
                 base::BindRepeating(&VelaVersionUpdater::Report,
                                     base::Unretained(this)));
  }

 private:
  using Shown = std::tuple<Status, int, std::u16string>;

  Shown Now() const {
    const base::DictValue state = vela::UpdateService::Get().GetState();
    const std::string& stage = *state.FindString("stage");
    const std::string* const page = state.FindString("page");
    // The page of settings keeps only harmless tags of a message, and shows
    // nothing at all if an address in it is not a secure one.
    const std::u16string link =
        page && page->starts_with("https://")
             ? base::StrCat({u"<br><a target=\"_blank\" href=\"",
                             base::UTF8ToUTF16(*page), u"\">",
                             vela::Text(u"Скачать с GitHub"), u"</a>"})
             : std::u16string();
    if (stage == "checking") {
      return {CHECKING, 0, {}};
    }
    if (stage == "downloading") {
      return {UPDATING,
              static_cast<int>(state.FindDouble("progress").value_or(0) * 100),
              {}};
    }
    if (stage == "installing") {
      return {UPDATING, 0, {}};
    }
    if (stage == "ready") {
      return {NEARLY_UPDATED, 0, {}};
    }
    if (stage == "available") {
      const std::u16string text =
          vela::Text(u"Вышла новая версия: ") + u"Velum " +
          base::UTF8ToUTF16(*state.FindString("newVersion"));
      return *state.FindBool("installable")
                 ? Shown(DEFERRED, 0, text)
                 : Shown(FAILED_DOWNLOAD, 0, text + link);
    }
    if (stage == "failed") {
      return {FAILED_DOWNLOAD, 0,
              Reason(*state.FindString("reason")) + link};
    }
    // Nothing is said about updates that nobody has looked for.
    return {stage == "idle" && looked_ ? UPDATED : DISABLED, 0, {}};
  }

  void Report() {
    Shown now = Now();
    if (shown_ == now) {
      return;
    }
    shown_ = now;
    const auto& [status, progress, message] = now;
    callback_.Run(status, progress, /*rollback=*/false, /*powerwash=*/false,
                  std::string(), 0, message);
  }

  bool opened_ = false;
  bool looked_ = false;
  std::optional<Shown> shown_;
  StatusCallback callback_;
  base::RepeatingTimer timer_;
};

}  // namespace

std::unique_ptr<VersionUpdater> VersionUpdater::Create(
    content::WebContents* web_contents) {
  return std::make_unique<VelaVersionUpdater>();
}
