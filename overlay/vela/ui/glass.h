// Part of Vela.

#ifndef VELA_UI_GLASS_H_
#define VELA_UI_GLASS_H_

#include <stdint.h>

#include "base/component_export.h"
#include "base/win/windows_types.h"

namespace vela {

// The see-through look: Windows blurs what is behind a window, the browser
// paints its own colours over it, not quite solid. Moving a window costs the
// browser nothing, since it is not the one who draws the background.

inline constexpr char kGlassPref[] = "vela.glass";

// Older Windows has no such background.
COMPONENT_EXPORT(VELA_GLASS) bool IsGlassPossible();

// Said once, before the first window: much of a window is decided when it is
// made, so the choice of the user works after a restart.
COMPONENT_EXPORT(VELA_GLASS) void SetGlass(bool on);
COMPONENT_EXPORT(VELA_GLASS) bool IsGlassOn();

// How much of its colour a panel of the window keeps, in percent.
inline constexpr int kGlassTintLight = 60;
inline constexpr int kGlassTintDark = 65;

// The same for menus and bubbles; 255 without glass.
COMPONENT_EXPORT(VELA_GLASS) uint8_t GetGlassMenuAlpha();

// Asks Windows to put the blurred background behind `window`.
COMPONENT_EXPORT(VELA_GLASS) void PutGlassBehind(HWND window, bool dark);

// A window with nothing but the blurred background, right below another one.
class COMPONENT_EXPORT(VELA_GLASS) GlassPane {
 public:
  explicit GlassPane(HWND above);
  GlassPane(const GlassPane&) = delete;
  GlassPane& operator=(const GlassPane&) = delete;
  ~GlassPane();

  // `bounds` are pixels of the screen.
  void Show(const RECT& bounds, bool dark);
  void Hide();

 private:
  const HWND above_;
  HWND window_ = nullptr;
};

}  // namespace vela

#endif  // VELA_UI_GLASS_H_
