// Part of Vela.

#ifndef VELA_BROWSER_PAGE_TITLE_WATCHER_H_
#define VELA_BROWSER_PAGE_TITLE_WATCHER_H_

#include "base/functional/callback.h"
#include "content/public/browser/web_contents_observer.h"

namespace vela {

// Tells the address bar that the page's title changed.
class PageTitleWatcher : public content::WebContentsObserver {
 public:
  explicit PageTitleWatcher(base::RepeatingClosure changed);
  ~PageTitleWatcher() override;

  void Watch(content::WebContents* contents);

  // content::WebContentsObserver:
  void TitleWasSet(content::NavigationEntry* entry) override;

 private:
  const base::RepeatingClosure changed_;
};

}  // namespace vela

#endif  // VELA_BROWSER_PAGE_TITLE_WATCHER_H_
