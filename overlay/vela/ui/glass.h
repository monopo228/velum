// Part of Vela.

#ifndef VELA_UI_GLASS_H_
#define VELA_UI_GLASS_H_

#include <stdint.h>

#include "base/component_export.h"
#include "base/functional/callback_forward.h"
#include "base/win/windows_types.h"

namespace vela {

// The see-through look: Windows blurs what is behind a window, the browser
// paints its own colours over it, not quite solid. Moving a window costs the
// browser nothing, since it is not the one who draws the background.

// What the user chooses; the numbers are kept in the settings.
enum class GlassLevel { kOff = 0, kUsual = 1, kStrong = 2 };
inline constexpr char kGlassLevelPref[] = "vela.glass_level";

// Older Windows has no such background.
COMPONENT_EXPORT(VELA_GLASS) bool IsGlassPossible();

// Said once, before the first window: much of a window is decided when it is
// made, so the choice of the user works after a restart.
COMPONENT_EXPORT(VELA_GLASS) void SetGlass(GlassLevel level);
COMPONENT_EXPORT(VELA_GLASS) GlassLevel GetGlass();

inline bool IsGlassOn() {
  return GetGlass() != GlassLevel::kOff;
}

// Whether Windows draws see-through things at all: the user may have switched
// it off in the settings of Windows.
COMPONENT_EXPORT(VELA_GLASS) bool AreWindowsEffectsOn();

// How much of its colour a panel of the window keeps, 255 without glass.
COMPONENT_EXPORT(VELA_GLASS) uint8_t GetGlassPanelAlpha(bool dark);
// The same for menus and bubbles.
COMPONENT_EXPORT(VELA_GLASS) uint8_t GetGlassMenuAlpha(bool dark);
// The same for what the browser blurs itself, inside its own window. Windows
// also evens out the brightness of what is behind, and that is missing here.
COMPONENT_EXPORT(VELA_GLASS) uint8_t GetGlassLayerAlpha(bool dark);

// Told when the user begins to move a window and when that ends.
COMPONENT_EXPORT(VELA_GLASS)
void SetWindowMoveCallback(base::RepeatingCallback<void(bool)> callback);
COMPONENT_EXPORT(VELA_GLASS) void OnWindowMove(bool moving);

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
