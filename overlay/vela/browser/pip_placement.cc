// Part of Vela.

#include "vela/browser/pip_placement.h"

#include <algorithm>
#include <cmath>

#include "base/values.h"
#include "components/prefs/pref_registry_simple.h"
#include "components/prefs/pref_service.h"

namespace vela {
namespace {

constexpr char kPref[] = "vela.pip";
constexpr int kDefaultWidth = 432;
constexpr double kShape = 16.0 / 9.0;

}  // namespace

gfx::Size PipPlacement::SizeFor(const gfx::Size& video,
                                const gfx::Size& min,
                                const gfx::Size& max) const {
  const double ratio =
      video.IsEmpty() ? kShape
                      : static_cast<double>(video.width()) / video.height();
  const double base = width > 0 ? width : kDefaultWidth;
  double w = std::sqrt(base * base / kShape * ratio);
  // First up to the minimum, then down to the maximum; the shape stays.
  w = std::max({w, static_cast<double>(min.width()), min.height() * ratio});
  w = std::min({w, static_cast<double>(max.width()), max.height() * ratio});
  gfx::Size size(std::lround(w), std::lround(w / ratio));
  size.SetToMax(min);
  return size;
}

gfx::Rect PipPlacement::BoundsFor(const gfx::Size& size,
                                  const gfx::Rect& work_area) const {
  gfx::Rect bounds(
      right ? work_area.right() - dx - size.width() : work_area.x() + dx,
      bottom ? work_area.bottom() - dy - size.height() : work_area.y() + dy,
      size.width(), size.height());
  bounds.AdjustToFit(work_area);
  return bounds;
}

void PipPlacement::AnchorTo(const gfx::Rect& bounds,
                            const gfx::Rect& work_area) {
  right = bounds.CenterPoint().x() >= work_area.CenterPoint().x();
  bottom = bounds.CenterPoint().y() >= work_area.CenterPoint().y();
  dx = right ? work_area.right() - bounds.right() : bounds.x() - work_area.x();
  dy = bottom ? work_area.bottom() - bounds.bottom()
              : bounds.y() - work_area.y();
}

void PipPlacement::WidthFrom(const gfx::Size& size) {
  width = std::lround(std::sqrt(size.Area64() * kShape));
}

void RegisterPipPrefs(PrefRegistrySimple* registry) {
  registry->RegisterDictionaryPref(kPref);
}

PipPlacement LoadPipPlacement(const PrefService& prefs) {
  const base::DictValue& stored = prefs.GetDict(kPref);
  PipPlacement place;
  place.width = std::clamp(stored.FindInt("width").value_or(0), 0, 10000);
  place.right = stored.FindBool("right").value_or(place.right);
  place.bottom = stored.FindBool("bottom").value_or(place.bottom);
  place.dx = stored.FindInt("dx").value_or(place.dx);
  place.dy = stored.FindInt("dy").value_or(place.dy);
  return place;
}

void SavePipPlacement(PrefService& prefs, const PipPlacement& place) {
  prefs.SetDict(kPref, base::DictValue()
                           .Set("width", place.width)
                           .Set("right", place.right)
                           .Set("bottom", place.bottom)
                           .Set("dx", place.dx)
                           .Set("dy", place.dy));
}

}  // namespace vela
