// Part of Vela.

#ifndef VELA_BROWSER_PIP_PLACEMENT_H_
#define VELA_BROWSER_PIP_PLACEMENT_H_

#include "ui/gfx/geometry/rect.h"
#include "ui/gfx/geometry/size.h"

class PrefRegistrySimple;
class PrefService;

namespace vela {

// Size and place of the floating video window. The size is kept as the width a
// 16:9 video would have, so videos of any shape cover the same area and the
// window does not grow when one of another shape starts (an advertisement).
struct PipPlacement {
  int width = 0;  // 0: the default.
  // Distance to the nearest corner of the work area.
  bool right = true;
  bool bottom = true;
  int dx = 16;
  int dy = 16;

  gfx::Size SizeFor(const gfx::Size& video,
                    const gfx::Size& min,
                    const gfx::Size& max) const;
  gfx::Rect BoundsFor(const gfx::Size& size, const gfx::Rect& work_area) const;

  // Takes the corner from a window's position; the width stays.
  void AnchorTo(const gfx::Rect& bounds, const gfx::Rect& work_area);
  // Takes the width from a size chosen by the user.
  void WidthFrom(const gfx::Size& size);
};

void RegisterPipPrefs(PrefRegistrySimple* registry);
PipPlacement LoadPipPlacement(const PrefService& prefs);
void SavePipPlacement(PrefService& prefs, const PipPlacement& placement);

}  // namespace vela

#endif  // VELA_BROWSER_PIP_PLACEMENT_H_
