// Part of Vela.

#ifndef VELA_BROWSER_TAB_CLICK_SCROLLER_H_
#define VELA_BROWSER_TAB_CLICK_SCROLLER_H_

namespace content {
class WebContents;
}

namespace vela {

// Scrolls the page to the top, or back to where it was on the next call.
void ToggleScrollToTop(content::WebContents* web_contents);

}  // namespace vela

#endif  // VELA_BROWSER_TAB_CLICK_SCROLLER_H_
