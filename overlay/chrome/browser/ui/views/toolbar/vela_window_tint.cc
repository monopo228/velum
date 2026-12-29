// Part of Vela.

#include "chrome/browser/ui/views/toolbar/vela_window_tint.h"

#include <optional>

#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/themes/theme_service.h"
#include "chrome/browser/themes/theme_service_factory.h"
#include "chrome/browser/ui/views/frame/browser_view.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/web_contents.h"
#include "ui/color/color_provider_key.h"
#include "ui/gfx/color_utils.h"
#include "ui/native_theme/native_theme.h"
#include "ui/views/widget/widget.h"
#include "vela/browser/start_page_tab.h"
#include "vela/ui/start_page_tint.h"

VelaWindowTint::VelaWindowTint(BrowserView& browser_view)
    : browser_view_(browser_view) {}

VelaWindowTint::~VelaWindowTint() = default;

void VelaWindowTint::Follow(content::WebContents* contents) {
  Observe(contents);
  Refresh();
}

void VelaWindowTint::DidChangeThemeColor() {
  Refresh();
}

void VelaWindowTint::PrimaryPageChanged(content::Page& page) {
  Refresh();
}

void VelaWindowTint::DidStartNavigation(content::NavigationHandle* navigation) {
  if (navigation->IsInPrimaryMainFrame()) {
    Refresh();
  }
}

void VelaWindowTint::DidStopLoading() {
  Refresh();
}

void VelaWindowTint::Refresh() {
  using ColorMode = ui::ColorProviderKey::ColorMode;
  views::Widget* const widget = browser_view_->GetWidget();
  Profile* const profile = browser_view_->GetProfile();
  if (!widget || profile->IsOffTheRecord()) {
    return;
  }
  std::optional<SkColor> color;
  std::optional<ColorMode> mode;
  bool usual_dark = false;
  if (vela::ShowsStartPage(web_contents())) {
    // What the window would be without the page.
    const auto scheme =
        ThemeServiceFactory::GetForProfile(profile)->GetBrowserColorScheme();
    using Scheme = ThemeService::BrowserColorScheme;
    const ColorMode usual =
        scheme == Scheme::kLight  ? ColorMode::kLight
        : scheme == Scheme::kDark ? ColorMode::kDark
                                  : widget->GetNativeTheme()
                                        ->GetColorProviderKey(nullptr)
                                        .color_mode;
    usual_dark = usual == ColorMode::kDark;
    PrefService& prefs = *profile->GetPrefs();
    color = web_contents()->GetThemeColor();
    if (color) {
      vela::SaveStartPageColor(prefs, *color, usual == ColorMode::kDark);
    } else {
      color = vela::LoadStartPageColor(prefs, usual == ColorMode::kDark);
    }
    if (color) {
      const ColorMode own =
          color_utils::IsDark(*color) ? ColorMode::kDark : ColorMode::kLight;
      // The page itself follows the mode of the window. Without an override it
      // still notices when the system changes.
      if (own != usual) {
        mode = own;
      }
    }
  }
  widget->SetColorModeOverride(mode);
  widget->SetUserColorOverride(
      color ? std::make_optional(
                  vela::MarkStartPageTint({*color, usual_dark}))
            : std::nullopt);
}
