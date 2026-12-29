// Part of Vela.

#include "chrome/browser/ui/views/toolbar/vela_zoom_button.h"

#include <optional>
#include <string>
#include <utility>

#include "base/functional/bind.h"
#include "base/i18n/number_formatting.h"
#include "chrome/app/vector_icons/vector_icons.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "chrome/browser/ui/views/zoom/zoom_view_controller.h"
#include "components/tabs/public/tab_interface.h"
#include "components/zoom/zoom_controller.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/web_contents.h"
#include "content/public/browser/web_contents_observer.h"
#include "content/public/browser/web_contents_user_data.h"
#include "ui/base/metadata/metadata_impl_macros.h"
#include "ui/views/accessibility/view_accessibility.h"
#include "vela/text/text.h"

namespace {

// The press that closes the bubble must not open it again.
constexpr base::TimeDelta kSamePress = base::Milliseconds(250);

// The site whose zoom was changed in a tab. Its number stays in sight, at the
// usual zoom too, until the page is loaded anew or the tab leaves the site.
class ZoomedSite : public content::WebContentsObserver,
                   public content::WebContentsUserData<ZoomedSite> {
 public:
  ~ZoomedSite() override = default;

  void Remember(base::RepeatingClosure on_forget) {
    host_ = web_contents()->GetLastCommittedURL().host();
    on_forget_ = std::move(on_forget);
  }
  bool remembered() const { return !host_.empty(); }

  // content::WebContentsObserver:
  void DidFinishNavigation(content::NavigationHandle* navigation) override {
    if (!remembered() || !navigation->IsInPrimaryMainFrame() ||
        !navigation->HasCommitted() || navigation->IsSameDocument()) {
      return;
    }
    if (navigation->GetReloadType() != content::ReloadType::NONE ||
        navigation->GetURL().host() != host_) {
      host_.clear();
      on_forget_.Run();
    }
  }

 private:
  friend content::WebContentsUserData<ZoomedSite>;
  explicit ZoomedSite(content::WebContents* contents)
      : content::WebContentsObserver(contents),
        content::WebContentsUserData<ZoomedSite>(*contents) {}

  std::string host_;
  base::RepeatingClosure on_forget_;

  WEB_CONTENTS_USER_DATA_KEY_DECL();
};

WEB_CONTENTS_USER_DATA_KEY_IMPL(ZoomedSite);

}  // namespace

VelaZoomButton::VelaZoomButton(BrowserWindowInterface& browser)
    : VelaPill(base::BindRepeating(&VelaZoomButton::Pressed,
                                   base::Unretained(this))),
      browser_(browser) {
  SetVisible(false);
}

VelaZoomButton::~VelaZoomButton() = default;

void VelaZoomButton::Refresh(bool bubble_visible) {
  if (std::exchange(bubble_visible_, bubble_visible) && !bubble_visible) {
    bubble_closed_ = base::TimeTicks::Now();
  }
  content::WebContents* const contents =
      browser_->GetTabStripModel()->GetActiveWebContents();
  auto* const zoom =
      contents ? zoom::ZoomController::FromWebContents(contents) : nullptr;
  if (!zoom) {
    SetVisible(false);
    return;
  }
  const std::u16string percent = base::FormatPercent(zoom->GetZoomPercent());
  if (GetText() != percent) {
    SetHighlight(percent, std::nullopt);
    const std::u16string hint = vela::Text(u"Масштаб страницы: ") + percent;
    SetTooltipText(hint);
    GetViewAccessibility().SetName(hint);
  }
  SetVectorIcon(zoom->GetZoomRelativeToDefault() ==
                        zoom::ZoomController::ZOOM_BELOW_DEFAULT_ZOOM
                    ? kZoomMinusChromeRefreshOldIcon
                    : kZoomPlusChromeRefreshOldIcon);
  ZoomedSite::CreateForWebContents(contents);
  auto* const site = ZoomedSite::FromWebContents(contents);
  if (!zoom->IsAtDefaultZoom()) {
    site->Remember(base::BindRepeating(&VelaZoomButton::RefreshAfterLeaving,
                                       weak_factory_.GetWeakPtr()));
  }
  SetVisible(bubble_visible || !zoom->IsAtDefaultZoom() || site->remembered());
}

void VelaZoomButton::RefreshAfterLeaving() {
  Refresh(bubble_visible_);
}

void VelaZoomButton::PrepareAsAnchor() {
  Refresh(/*bubble_visible=*/true);
  if (parent()) {
    parent()->DeprecatedLayoutImmediately();
  }
}

void VelaZoomButton::Pressed() {
  if (base::TimeTicks::Now() - bubble_closed_ < kSamePress) {
    return;
  }
  if (auto* const controller =
          zoom::ZoomViewController::From(browser_->GetActiveTabInterface())) {
    controller->UpdatePageActionIconAndBubbleVisibility(
        /*prefer_to_show_bubble=*/true, /*from_user_gesture=*/true);
  }
}

BEGIN_METADATA(VelaZoomButton)
END_METADATA
