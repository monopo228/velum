// Part of Vela.

#ifndef VELA_UI_TRANSLATION_MENU_VIEW_H_
#define VELA_UI_TRANSLATION_MENU_VIEW_H_

namespace views {
class MenuItemView;
}

namespace vela {

class TranslateMenuObserver;

// Fills the translation item of a context menu with a heading and the text on
// several lines. Does nothing if `menu` has no such item. Must be called again
// after the menu was rebuilt.
void AttachTranslationView(views::MenuItemView* menu,
                           TranslateMenuObserver* observer);

}  // namespace vela

#endif  // VELA_UI_TRANSLATION_MENU_VIEW_H_
