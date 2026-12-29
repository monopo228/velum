// Part of Vela.

#ifndef VELA_BROWSER_PAGE_TRANSLATION_H_
#define VELA_BROWSER_PAGE_TRANSLATION_H_

#include "base/callback_list.h"
#include "content/public/browser/web_contents_observer.h"
#include "content/public/browser/web_contents_user_data.h"

namespace vela {

// Whether Vela Core currently shows a translation of the page in a tab.
class PageTranslation : public content::WebContentsObserver,
                        public content::WebContentsUserData<PageTranslation> {
 public:
  ~PageTranslation() override;

  // `tab_id` is the id extensions use. Unknown tabs are ignored.
  static void SetTranslated(int tab_id, bool translated);

  bool translated() const { return translated_; }
  int tab_id() const { return tab_id_; }
  base::CallbackListSubscription OnChange(base::RepeatingClosure callback);

  // content::WebContentsObserver:
  void PrimaryPageChanged(content::Page& page) override;

 private:
  friend class content::WebContentsUserData<PageTranslation>;
  PageTranslation(content::WebContents* contents, int tab_id);

  void Set(bool translated);

  const int tab_id_;
  bool translated_ = false;
  base::RepeatingClosureList callbacks_;

  WEB_CONTENTS_USER_DATA_KEY_DECL();
};

}  // namespace vela

#endif  // VELA_BROWSER_PAGE_TRANSLATION_H_
