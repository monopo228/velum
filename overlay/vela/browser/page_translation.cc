// Part of Vela.

#include "vela/browser/page_translation.h"

#include <map>
#include <utility>

#include "base/no_destructor.h"

namespace vela {
namespace {

std::map<int, PageTranslation*>& Tabs() {
  static base::NoDestructor<std::map<int, PageTranslation*>> tabs;
  return *tabs;
}

}  // namespace

PageTranslation::PageTranslation(content::WebContents* contents, int tab_id)
    : content::WebContentsObserver(contents),
      content::WebContentsUserData<PageTranslation>(*contents),
      tab_id_(tab_id) {
  Tabs()[tab_id_] = this;
}

PageTranslation::~PageTranslation() {
  Tabs().erase(tab_id_);
}

// static
void PageTranslation::SetTranslated(int tab_id, bool translated) {
  if (auto tab = Tabs().find(tab_id); tab != Tabs().end()) {
    tab->second->Set(translated);
  }
}

base::CallbackListSubscription PageTranslation::OnChange(
    base::RepeatingClosure callback) {
  return callbacks_.Add(std::move(callback));
}

void PageTranslation::PrimaryPageChanged(content::Page& page) {
  Set(false);
}

void PageTranslation::Set(bool translated) {
  if (std::exchange(translated_, translated) != translated) {
    callbacks_.Notify();
  }
}

WEB_CONTENTS_USER_DATA_KEY_IMPL(PageTranslation);

}  // namespace vela
