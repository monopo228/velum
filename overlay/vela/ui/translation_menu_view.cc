// Part of Vela.

#include "vela/ui/translation_menu_view.h"

#include <memory>
#include <utility>

#include "base/functional/bind.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "ui/base/metadata/metadata_header_macros.h"
#include "ui/base/metadata/metadata_impl_macros.h"
#include "ui/color/color_id.h"
#include "ui/gfx/font_list.h"
#include "ui/gfx/geometry/insets.h"
#include "ui/views/accessibility/view_accessibility.h"
#include "ui/views/controls/label.h"
#include "ui/views/controls/menu/menu_config.h"
#include "ui/views/controls/menu/menu_item_view.h"
#include "ui/views/layout/box_layout.h"
#include "ui/views/view.h"
#include "vela/extensions/translate_menu_observer.h"

namespace vela {
namespace {

constexpr int kTextWidth = 420;
constexpr int kMaxLines = 8;

class TranslationMenuView : public views::View {
  METADATA_HEADER(TranslationMenuView, views::View)

 public:
  TranslationMenuView() {
    const views::MenuConfig& config = views::MenuConfig::instance();
    const int side = config.item_horizontal_border_padding +
                     config.item_horizontal_padding;
    SetLayoutManager(std::make_unique<views::BoxLayout>(
                         views::BoxLayout::Orientation::kVertical,
                         gfx::Insets::VH(6, side), 4))
        ->set_cross_axis_alignment(
            views::BoxLayout::CrossAxisAlignment::kStart);
    // Clicks belong to the menu item.
    SetCanProcessEventsWithinSubtree(false);

    const gfx::FontList& font = config.font_list;
    caption_ = AddChildView(std::make_unique<views::Label>(
        std::u16string(), views::Label::CustomFont{font.Derive(
                              -1, gfx::Font::NORMAL, gfx::Font::Weight::BOLD)}));
    caption_->SetEnabledColor(ui::kColorSysPrimary);
    text_ = AddChildView(std::make_unique<views::Label>(
        std::u16string(), views::Label::CustomFont{font}));
    text_->SetEnabledColor(ui::kColorMenuItemForeground);
    text_->SetMultiLine(true);
    text_->SetMaxLines(kMaxLines);
    text_->SetMaximumWidth(kTextWidth);
    text_->SetHorizontalAlignment(gfx::ALIGN_LEFT);
    for (views::Label* label : {caption_.get(), text_.get()}) {
      label->SetAutoColorReadabilityEnabled(false);
      label->SetSubpixelRenderingEnabled(false);
    }
  }

  void Show(const MenuTranslation& translation) {
    caption_->SetText(translation.caption);
    text_->SetText(translation.text);
    auto* item = static_cast<views::MenuItemView*>(parent());
    item->GetViewAccessibility().SetName(translation.caption + u": " +
                                         translation.text);
    views::MenuItemView* menu = item->GetParentMenuItem();
    if (views::MenuItemView* copy =
            menu->GetMenuItemByID(kCopyTranslationItem)) {
      copy->SetEnabled(translation.success);
    }
    menu->ChildrenChanged();
  }

  base::WeakPtr<TranslationMenuView> GetWeakPtr() {
    return weak_factory_.GetWeakPtr();
  }

 private:
  raw_ptr<views::Label> caption_;
  raw_ptr<views::Label> text_;
  base::WeakPtrFactory<TranslationMenuView> weak_factory_{this};
};

BEGIN_METADATA(TranslationMenuView)
END_METADATA

}  // namespace

void AttachTranslationView(views::MenuItemView* menu,
                           TranslateMenuObserver* observer) {
  views::MenuItemView* item =
      observer ? menu->GetMenuItemByID(kTranslationItem) : nullptr;
  if (!item) {
    return;
  }
  auto* view = item->AddChildView(std::make_unique<TranslationMenuView>());
  observer->SetRenderer(
      base::BindRepeating(&TranslationMenuView::Show, view->GetWeakPtr()));
}

}  // namespace vela
