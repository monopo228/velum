// Part of Vela.

#include "vela/browser/start_page_tab.h"

#include "components/prefs/pref_registry_simple.h"
#include "components/prefs/pref_service.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/navigation_entry.h"
#include "content/public/browser/web_contents.h"
#include "url/gurl.h"

namespace vela {

namespace {

constexpr char kColorPref[] = "vela.start_page.color";
constexpr char kDarkModePref[] = "vela.start_page.dark_mode";

}  // namespace

bool IsStartPage(content::NavigationEntry* entry) {
  const GURL& url = entry->GetVirtualURL();
  return url.SchemeIs("chrome") && url.host() == "newtab";
}

bool IsUnusedStartPage(content::WebContents* contents) {
  if (!contents || contents->IsBeingDestroyed()) {
    return false;
  }
  content::NavigationController& controller = contents->GetController();
  content::NavigationEntry* pending = controller.GetPendingEntry();
  if (pending && !IsStartPage(pending)) {
    return false;
  }
  content::NavigationEntry* visible = controller.GetVisibleEntry();
  return visible && controller.GetEntryCount() <= 1 && IsStartPage(visible);
}

bool IsLeavingStartPage(content::WebContents* contents) {
  if (!contents || contents->IsBeingDestroyed()) {
    return false;
  }
  content::NavigationController& controller = contents->GetController();
  content::NavigationEntry* pending = controller.GetPendingEntry();
  content::NavigationEntry* shown = controller.GetLastCommittedEntry();
  return pending && !IsStartPage(pending) && shown && IsStartPage(shown);
}

bool ShowsStartPage(content::WebContents* contents) {
  if (!contents || contents->IsBeingDestroyed()) {
    return false;
  }
  content::NavigationEntry* visible =
      contents->GetController().GetVisibleEntry();
  return visible && IsStartPage(visible) && !IsLeavingStartPage(contents);
}

void RegisterStartPagePrefs(PrefRegistrySimple* registry) {
  registry->RegisterIntegerPref(kColorPref, 0);
  registry->RegisterBooleanPref(kDarkModePref, false);
}

void SaveStartPageColor(PrefService& prefs, SkColor color, bool dark_mode) {
  prefs.SetInteger(kColorPref, static_cast<int>(color));
  prefs.SetBoolean(kDarkModePref, dark_mode);
}

std::optional<SkColor> LoadStartPageColor(const PrefService& prefs,
                                          bool dark_mode) {
  const int color = prefs.GetInteger(kColorPref);
  if (!color || prefs.GetBoolean(kDarkModePref) != dark_mode) {
    return std::nullopt;
  }
  return static_cast<SkColor>(color);
}

}  // namespace vela
