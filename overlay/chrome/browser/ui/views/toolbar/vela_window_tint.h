// Part of Vela.

#ifndef CHROME_BROWSER_UI_VIEWS_TOOLBAR_VELA_WINDOW_TINT_H_
#define CHROME_BROWSER_UI_VIEWS_TOOLBAR_VELA_WINDOW_TINT_H_

#include "base/memory/raw_ref.h"
#include "content/public/browser/web_contents_observer.h"

class BrowserView;

// While the start page is in front, the window takes its colour from the page
// (its theme-color). The last colour is remembered, so that the next start page
// opens in it at once.
class VelaWindowTint : public content::WebContentsObserver {
 public:
  explicit VelaWindowTint(BrowserView& browser_view);
  VelaWindowTint(const VelaWindowTint&) = delete;
  VelaWindowTint& operator=(const VelaWindowTint&) = delete;
  ~VelaWindowTint() override;

  // `contents` is the active tab.
  void Follow(content::WebContents* contents);

  // content::WebContentsObserver:
  void DidChangeThemeColor() override;
  void PrimaryPageChanged(content::Page& page) override;
  void DidStartNavigation(content::NavigationHandle* navigation) override;
  void DidStopLoading() override;

 private:
  void Refresh();

  const raw_ref<BrowserView> browser_view_;
};

#endif  // CHROME_BROWSER_UI_VIEWS_TOOLBAR_VELA_WINDOW_TINT_H_
