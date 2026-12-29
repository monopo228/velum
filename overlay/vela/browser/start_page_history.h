// Part of Vela.

#ifndef VELA_BROWSER_START_PAGE_HISTORY_H_
#define VELA_BROWSER_START_PAGE_HISTORY_H_

#include "content/public/browser/web_contents_observer.h"
#include "content/public/browser/web_contents_user_data.h"

namespace vela {

// A site opened from the start page looks like it got a tab of its own: the start
// page goes blank at once, before the site answers, and "Back" does not lead to
// it afterwards.
class StartPageHistory : public content::WebContentsObserver,
                         public content::WebContentsUserData<StartPageHistory> {
 public:
  ~StartPageHistory() override;

  // content::WebContentsObserver:
  void DidStartNavigation(content::NavigationHandle* navigation) override;
  void DidFinishNavigation(content::NavigationHandle* navigation) override;
  void DidStopLoading() override;

 private:
  friend content::WebContentsUserData<StartPageHistory>;
  explicit StartPageHistory(content::WebContents* contents);

  // Tells the page to go blank, or to come back when the user stopped.
  void UpdateBlank();

  bool blank_ = false;

  WEB_CONTENTS_USER_DATA_KEY_DECL();
};

}  // namespace vela

#endif  // VELA_BROWSER_START_PAGE_HISTORY_H_
