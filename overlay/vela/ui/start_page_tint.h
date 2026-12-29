// Part of Vela.

#ifndef VELA_UI_START_PAGE_TINT_H_
#define VELA_UI_START_PAGE_TINT_H_

#include <optional>

#include "third_party/skia/include/core/SkColor.h"

namespace vela {

// A window that shows the start page is painted after the colour of the page.
// The palette is chosen by a key with no room for such a mark, and the alpha of
// its colour has no other use.
struct StartPageTint {
  SkColor page;
  // What the window is without the page.
  bool usual_dark;
};

inline constexpr U8CPU kStartPageTintLight = 0xFE;
inline constexpr U8CPU kStartPageTintDark = 0xFD;

inline SkColor MarkStartPageTint(const StartPageTint& tint) {
  return SkColorSetA(tint.page, tint.usual_dark ? kStartPageTintDark
                                                : kStartPageTintLight);
}

inline std::optional<StartPageTint> GetStartPageTint(
    std::optional<SkColor> color) {
  const U8CPU mark = color ? SkColorGetA(*color) : 0;
  if (mark != kStartPageTintLight && mark != kStartPageTintDark) {
    return std::nullopt;
  }
  return StartPageTint{SkColorSetA(*color, SK_AlphaOPAQUE),
                       mark == kStartPageTintDark};
}

}  // namespace vela

#endif  // VELA_UI_START_PAGE_TINT_H_
