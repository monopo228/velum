// Part of Vela.

#include "vela/browser/page_title_watcher.h"

#include <utility>

namespace vela {

PageTitleWatcher::PageTitleWatcher(base::RepeatingClosure changed)
    : changed_(std::move(changed)) {}

PageTitleWatcher::~PageTitleWatcher() = default;

void PageTitleWatcher::Watch(content::WebContents* contents) {
  if (contents != web_contents()) {
    Observe(contents);
  }
}

void PageTitleWatcher::TitleWasSet(content::NavigationEntry* entry) {
  changed_.Run();
}

}  // namespace vela
