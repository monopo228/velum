// Part of Vela.

#ifndef UI_VIEWS_BUBBLE_VELA_BUBBLE_GLASS_H_
#define UI_VIEWS_BUBBLE_VELA_BUBBLE_GLASS_H_

#include "base/scoped_observation.h"
#include "ui/views/views_export.h"
#include "ui/views/widget/widget.h"
#include "ui/views/widget/widget_observer.h"
#include "vela/ui/glass.h"

namespace views {

// The window of a bubble is larger than the bubble, since it draws its shadow
// itself, so the blurred background lies in a window of its own, exactly under
// the visible part. Lives as long as the bubble. The shadow is the border of the
// frame, or of the root view where there is no frame.
class VIEWS_EXPORT VelaBubbleGlass : public WidgetObserver {
 public:
  // Whether the bubble has a window of its own, not a layer in another one.
  static bool IsPossibleFor(const Widget* bubble);
  static void PutBehind(Widget* bubble);

  VelaBubbleGlass(const VelaBubbleGlass&) = delete;
  VelaBubbleGlass& operator=(const VelaBubbleGlass&) = delete;
  ~VelaBubbleGlass() override;

  // WidgetObserver:
  void OnWidgetVisibilityChanged(Widget* widget, bool visible) override;
  void OnWidgetBoundsChanged(Widget* widget, const gfx::Rect& bounds) override;
  void OnWidgetThemeChanged(Widget* widget) override;
  void OnWidgetDestroying(Widget* widget) override;

 private:
  explicit VelaBubbleGlass(Widget* bubble);

  void Update(bool visible);

  vela::GlassPane pane_;
  base::ScopedObservation<Widget, WidgetObserver> bubble_{this};
};

}  // namespace views

#endif  // UI_VIEWS_BUBBLE_VELA_BUBBLE_GLASS_H_
