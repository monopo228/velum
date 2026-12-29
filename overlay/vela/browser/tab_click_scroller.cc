// Part of Vela.

#include "vela/browser/tab_click_scroller.h"

#include "base/functional/callback_helpers.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "content/public/common/isolated_world_ids.h"
#include "vela/browser/tab_click_scroll_script.h"

namespace vela {
namespace {

// chrome/common/chrome_isolated_world_ids.h assigns ids upwards from
// ISOLATED_WORLD_ID_CONTENT_END; the last allowed one stays clear of them and
// of extension worlds, which start after ISOLATED_WORLD_ID_MAX.
constexpr int32_t kVelaIsolatedWorldId = content::ISOLATED_WORLD_ID_MAX - 1;

}  // namespace

void ToggleScrollToTop(content::WebContents* web_contents) {
  if (!web_contents || web_contents->IsCrashed()) {
    return;
  }
  content::RenderFrameHost* frame = web_contents->GetPrimaryMainFrame();
  if (!frame || !frame->IsRenderFrameLive()) {
    return;
  }
  frame->ExecuteJavaScriptInIsolatedWorld(
      kTabClickScrollScript, base::DoNothing(),
      kVelaIsolatedWorldId);
}

}  // namespace vela
