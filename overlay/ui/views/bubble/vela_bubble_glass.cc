// Part of Vela.

#include "ui/views/bubble/vela_bubble_glass.h"

#include "ui/aura/window.h"
#include "ui/aura/window_tree_host.h"
#include "ui/color/color_provider_key.h"
#include "ui/display/win/screen_win.h"
#include "ui/views/border.h"
#include "ui/views/bubble/bubble_border.h"
#include "ui/views/bubble/bubble_frame_view.h"
#include "ui/views/widget/root_view.h"

namespace views {

namespace {

HWND WindowOf(const Widget* widget) {
  const aura::Window* const window =
      widget ? widget->GetNativeWindow() : nullptr;
  aura::WindowTreeHost* const host =
      window ? const_cast<aura::Window*>(window)->GetHost() : nullptr;
  return host ? host->GetAcceleratedWidget() : nullptr;
}

}  // namespace

// static
bool VelaBubbleGlass::IsPossibleFor(const Widget* bubble) {
  const HWND window = WindowOf(bubble);
  return vela::IsGlassOn() && window && window != WindowOf(bubble->parent());
}

// static
void VelaBubbleGlass::PutBehind(Widget* bubble) {
  if (IsPossibleFor(bubble)) {
    new VelaBubbleGlass(bubble);  // Deletes itself with the bubble.
  }
}

VelaBubbleGlass::VelaBubbleGlass(Widget* bubble) : pane_(WindowOf(bubble)) {
  bubble_.Observe(bubble);
  Update(bubble->IsVisible());
}

VelaBubbleGlass::~VelaBubbleGlass() = default;

void VelaBubbleGlass::OnWidgetVisibilityChanged(Widget* widget, bool visible) {
  Update(visible);
}

void VelaBubbleGlass::OnWidgetBoundsChanged(Widget* widget,
                                            const gfx::Rect& bounds) {
  Update(widget->IsVisible());
}

void VelaBubbleGlass::OnWidgetThemeChanged(Widget* widget) {
  Update(widget->IsVisible());
}

void VelaBubbleGlass::OnWidgetDestroying(Widget* widget) {
  delete this;
}

void VelaBubbleGlass::Update(bool visible) {
  Widget* const bubble = bubble_.GetSource();
  NonClientView* const non_client_view = bubble->non_client_view();
  auto* const frame =
      non_client_view
          ? static_cast<BubbleFrameView*>(non_client_view->frame_view())
          : nullptr;
  const Border* const border =
      frame ? frame->bubble_border() : bubble->GetRootView()->GetBorder();
  if (!visible || !border) {
    pane_.Hide();
    return;
  }
  gfx::Rect bounds = bubble->GetWindowBoundsInScreen();
  bounds.Inset(border->GetInsets());
  pane_.Show(display::win::GetScreenWin()
                 ->DIPToScreenRect(WindowOf(bubble), bounds)
                 .ToRECT(),
             bubble->GetColorMode() == ui::ColorProviderKey::ColorMode::kDark);
}

}  // namespace views
