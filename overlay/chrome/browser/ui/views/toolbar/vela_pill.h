// Part of Vela.

#ifndef CHROME_BROWSER_UI_VIEWS_TOOLBAR_VELA_PILL_H_
#define CHROME_BROWSER_UI_VIEWS_TOOLBAR_VELA_PILL_H_

#include "chrome/browser/ui/color/chrome_color_id.h"
#include "chrome/browser/ui/views/toolbar/toolbar_button.h"
#include "ui/views/background.h"
#include "ui/views/border.h"
#include "ui/views/controls/label.h"

// A toolbar button with an icon and a word, in the look of the address bar.
class VelaPill : public ToolbarButton {
 public:
  explicit VelaPill(PressedCallback callback)
      : ToolbarButton(std::move(callback)) {
    SetHorizontalAlignment(gfx::ALIGN_LEFT);
    SetImageLabelSpacing(6);
    label()->SetFontList(label()->font_list().DeriveWithSizeDelta(1));
  }

 protected:
  // ToolbarButton:
  bool ShouldPaintBorder() const override { return false; }
  int GetIconSize() const override { return 18; }
  void UpdateColorsAndInsets() override {
    ToolbarButton::UpdateColorsAndInsets();
    SetBackground(views::CreateRoundedRectBackground(
        kColorToolbarBackgroundSubtleEmphasis, GetRoundedCornerRadius()));
    label()->SetBorder(views::CreateEmptyBorder(gfx::Insets::TLBR(0, 0, 0, 5)));
  }
};

#endif  // CHROME_BROWSER_UI_VIEWS_TOOLBAR_VELA_PILL_H_
