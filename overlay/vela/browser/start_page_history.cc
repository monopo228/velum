// Part of Vela.

#include "vela/browser/start_page_history.h"

#include "base/functional/bind.h"
#include "base/functional/callback_helpers.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/navigation_entry.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "content/public/common/isolated_world_ids.h"
#include "vela/browser/start_page_tab.h"

namespace vela {

StartPageHistory::StartPageHistory(content::WebContents* contents)
    : content::WebContentsObserver(contents),
      content::WebContentsUserData<StartPageHistory>(*contents) {}

StartPageHistory::~StartPageHistory() = default;

void StartPageHistory::DidStartNavigation(
    content::NavigationHandle* navigation) {
  if (navigation->IsInPrimaryMainFrame()) {
    UpdateBlank();
  }
}

void StartPageHistory::DidStopLoading() {
  UpdateBlank();
}

void StartPageHistory::UpdateBlank() {
  const bool blank = IsLeavingStartPage(web_contents());
  content::NavigationEntry* const shown =
      web_contents()->GetController().GetLastCommittedEntry();
  content::RenderFrameHost* const frame = web_contents()->GetPrimaryMainFrame();
  if (blank == blank_ || !shown || !IsStartPage(shown) ||
      !frame->IsRenderFrameLive()) {
    return;
  }
  blank_ = blank;
  // The look is in modules/core/ntp/ntp.css.
  frame->ExecuteJavaScriptInIsolatedWorld(
      blank ? u"document.documentElement.toggleAttribute('data-blank', true)"
            : u"document.documentElement.toggleAttribute('data-blank', false)",
      base::DoNothing(), content::ISOLATED_WORLD_ID_MAX - 1);
}

void StartPageHistory::DidFinishNavigation(
    content::NavigationHandle* navigation) {
  if (navigation->IsInPrimaryMainFrame() && navigation->HasCommitted() &&
      !navigation->IsSameDocument()) {
    blank_ = false;
  }
  content::NavigationController& controller = web_contents()->GetController();
  if (!navigation->IsInPrimaryMainFrame() || !navigation->HasCommitted() ||
      IsStartPage(controller.GetLastCommittedEntry()) ||
      !controller.CanPruneAllButLastCommitted()) {
    return;
  }
  controller.DeleteNavigationEntries(base::BindRepeating(&IsStartPage));
}

WEB_CONTENTS_USER_DATA_KEY_IMPL(StartPageHistory);

}  // namespace vela
