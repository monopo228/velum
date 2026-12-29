// Part of Vela.

#ifndef VELA_BROWSER_START_PAGE_TAB_H_
#define VELA_BROWSER_START_PAGE_TAB_H_

#include <optional>

#include "third_party/skia/include/core/SkColor.h"

class PrefRegistrySimple;
class PrefService;

namespace content {
class NavigationEntry;
class WebContents;
}

namespace vela {

// Whether this is the start page, by the address the user asked for and not by
// the extension page that replaces it.
bool IsStartPage(content::NavigationEntry* entry);

// Whether the tab still shows the start page it was opened with. Such a tab
// lasts only while it is in front: it has no place of its own in the tab strip
// and closes when another tab is chosen.
bool IsUnusedStartPage(content::WebContents* contents);

// Whether a site was asked for on such a page and has not answered yet.
bool IsLeavingStartPage(content::WebContents* contents);

// Whether the start page is shown at all, used or not. It is gone, as far as the
// user can see, once a site was asked for.
bool ShowsStartPage(content::WebContents* contents);

// The colour of the last start page. It holds only for the mode, light or dark,
// the browser was in: the page may follow that mode.
void RegisterStartPagePrefs(PrefRegistrySimple* registry);
void SaveStartPageColor(PrefService& prefs, SkColor color, bool dark_mode);
std::optional<SkColor> LoadStartPageColor(const PrefService& prefs,
                                          bool dark_mode);

}  // namespace vela

#endif  // VELA_BROWSER_START_PAGE_TAB_H_
