// Part of Vela.

#ifndef VELA_UI_FONT_SIZE_H_
#define VELA_UI_FONT_SIZE_H_

#include "ui/views/controls/label.h"

namespace vela {

// The usual styles of dialogs end at 13 px; larger lists need their own size.
inline void SetFontSize(views::Label& label, int pixels) {
  const gfx::FontList& fonts = label.font_list();
  label.SetFontList(fonts.DeriveWithSizeDelta(pixels - fonts.GetFontSize()));
  label.SetLineHeight(pixels + 5);
}

}  // namespace vela

#endif  // VELA_UI_FONT_SIZE_H_
