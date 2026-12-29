// Part of Vela.

#ifndef VELA_BROWSER_QUICK_BUTTON_H_
#define VELA_BROWSER_QUICK_BUTTON_H_

#include <string>

#include "ui/gfx/image/image_skia.h"

class PrefRegistrySimple;
class PrefService;

namespace vela {

// The quick access button is Chromium's home button with the icon of its site.
// A dictionary: "url" the icon belongs to, "title", "png" in base64.
inline constexpr char kQuickButtonPref[] = "vela.quick_button";

void RegisterQuickButtonPrefs(PrefRegistrySimple* registry);

struct QuickButtonLook {
  gfx::ImageSkia icon;  // Null: show the standard house.
  std::u16string title;
};

// `home_page` is compared with the address the icon was made for, so an address
// changed on Chromium's own settings page never shows a foreign icon.
QuickButtonLook GetQuickButtonLook(const PrefService& prefs,
                                   const std::string& home_page,
                                   int icon_size);

}  // namespace vela

#endif  // VELA_BROWSER_QUICK_BUTTON_H_
