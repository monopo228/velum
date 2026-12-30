// Part of Vela.

#include "vela/ui/translation_menu_view.h"

#include <memory>
#include <utility>

#include "base/functional/bind.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "components/vector_icons/vector_icons.h"
#include "ui/base/metadata/metadata_header_macros.h"
#include "ui/base/metadata/metadata_impl_macros.h"
#include "ui/base/models/image_model.h"
#include "ui/color/color_id.h"
#include "ui/color/color_provider.h"
#include "ui/compositor/layer.h"
#include "ui/gfx/color_utils.h"
#include "ui/gfx/font_list.h"
#include "ui/gfx/geometry/insets.h"
#include "ui/gfx/text_utils.h"
#include "ui/gfx/vector_icon_types.h"
#include "ui/views/accessibility/view_accessibility.h"
#include "ui/views/background.h"
#include "ui/views/border.h"
#include "ui/views/controls/image_view.h"
#include "ui/views/controls/label.h"
#include "ui/views/controls/menu/menu_config.h"
#include "ui/views/controls/menu/menu_item_view.h"
#include "ui/views/layout/box_layout.h"
#include "ui/views/layout/fill_layout.h"
#include "ui/views/view.h"
#include "vela/extensions/selection_menu_observer.h"
#include "vela/extensions/translate_menu_observer.h"

namespace vela {
namespace {

constexpr int kTextWidth = 420;
constexpr int kMaxLines = 8;
constexpr float kTint = 0.2f;

// Each kind of card has a colour of its own, to be told apart at a glance.
struct Accent {
  SkColor light;
  SkColor dark;
  SkColor pastel;  // Of the card in a light menu.
};
constexpr Accent kBlue = {SkColorSetRGB(0x00, 0x5F, 0xB8),
                          SkColorSetRGB(0xA8, 0xD0, 0xFF),
                          SkColorSetRGB(0xDF, 0xEC, 0xFD)};
constexpr Accent kGreen = {SkColorSetRGB(0x1A, 0x6E, 0x3C),
                           SkColorSetRGB(0x8F, 0xDB, 0xA9),
                           SkColorSetRGB(0xDD, 0xF4, 0xE3)};
constexpr Accent kViolet = {SkColorSetRGB(0x65, 0x4A, 0xBD),
                            SkColorSetRGB(0xC9, 0xB8, 0xFF),
                            SkColorSetRGB(0xEB, 0xE6, 0xFE)};
constexpr Accent kTeal = {SkColorSetRGB(0x00, 0x69, 0x70),
                          SkColorSetRGB(0x82, 0xD9, 0xDE),
                          SkColorSetRGB(0xD8, 0xF2, 0xF3)};
constexpr Accent kAmber = {SkColorSetRGB(0x84, 0x54, 0x00),
                           SkColorSetRGB(0xF5, 0xCB, 0x7A),
                           SkColorSetRGB(0xFF, 0xF0, 0xCF)};

Accent AccentOf(selection::Kind kind) {
  switch (kind) {
    case selection::Kind::kMoney:
      return kGreen;
    case selection::Kind::kUnit:
    case selection::Kind::kMath:
    case selection::Kind::kTime:
      return kViolet;
    case selection::Kind::kPhone:
    case selection::Kind::kEmail:
    case selection::Kind::kPlace:
    case selection::Kind::kAddress:
      return kTeal;
    case selection::Kind::kScript:
      return kBlue;
  }
}

// What an answer looks like in a menu: a tinted card with a heading and a text
// larger than the items around, so that it is seen at once.
class CardView : public views::View {
  METADATA_HEADER(CardView, views::View)

 public:
  CardView(Accent accent, int text_size, gfx::Font::Weight weight)
      : accent_(accent) {
    // The highlight of the item under the pointer is a frame around the card.
    SetLayoutManager(std::make_unique<views::FillLayout>());
    SetBorder(views::CreateEmptyBorder(gfx::Insets::VH(3, 6)));
    // Clicks belong to the menu item.
    SetCanProcessEventsWithinSubtree(false);

    card_ = AddChildView(std::make_unique<views::View>());
    auto* row = card_->SetLayoutManager(std::make_unique<views::BoxLayout>(
        views::BoxLayout::Orientation::kHorizontal, gfx::Insets::VH(8, 12),
        16));
    row->set_cross_axis_alignment(
        views::BoxLayout::CrossAxisAlignment::kCenter);
    auto* words = card_->AddChildView(std::make_unique<views::View>());
    words
        ->SetLayoutManager(std::make_unique<views::BoxLayout>(
            views::BoxLayout::Orientation::kVertical, gfx::Insets(), 2))
        ->set_cross_axis_alignment(
            views::BoxLayout::CrossAxisAlignment::kStart);
    row->SetFlexForView(words, 1);

    const gfx::FontList& font = views::MenuConfig::instance().font_list;
    caption_ = words->AddChildView(std::make_unique<views::Label>(
        std::u16string(), views::Label::CustomFont{font.Derive(
                              0, gfx::Font::NORMAL, gfx::Font::Weight::BOLD)}));
    text_ = words->AddChildView(std::make_unique<views::Label>(
        std::u16string(), views::Label::CustomFont{font.Derive(
                              text_size, gfx::Font::NORMAL, weight)}));
    text_->SetEnabledColor(ui::kColorMenuItemForeground);
    text_->SetHorizontalAlignment(gfx::ALIGN_LEFT);
    for (views::Label* label : {caption_.get(), text_.get()}) {
      label->SetAutoColorReadabilityEnabled(false);
      label->SetSubpixelRenderingEnabled(false);
    }
    icon_ = card_->AddChildView(std::make_unique<views::ImageView>());
    icon_->SetVisible(false);
  }

  // views::View:
  void OnThemeChanged() override {
    views::View::OnThemeChanged();
    // The menu itself with a little of the colour of the card.
    card_->SetBackground(views::CreateRoundedRectBackground(
        IsDark()
            ? color_utils::AlphaBlend(
                  accent_.dark,
                  GetColorProvider()->GetColor(ui::kColorMenuBackground), kTint)
            : accent_.pastel,
        10));
    caption_->SetEnabledColor(accent_color());
    ShowIcon();
  }

 protected:
  void SetIcon(const gfx::VectorIcon& icon) {
    vector_ = &icon;
    icon_->SetVisible(true);
    ShowIcon();
  }
  views::Label& text() { return *text_; }
  views::ImageView& icon() { return *icon_; }

  views::MenuItemView& Write(const std::u16string& caption,
                             const std::u16string& text) {
    caption_->SetText(caption);
    caption_->SetVisible(!caption.empty());
    text_->SetText(text);
    auto* item = static_cast<views::MenuItemView*>(parent());
    item->GetViewAccessibility().SetName(
        caption + (caption.empty() ? u"" : u": ") + text);
    return *item;
  }

 private:
  bool IsDark() const {
    return color_utils::IsDark(
        GetColorProvider()->GetColor(ui::kColorMenuBackground));
  }
  SkColor accent_color() const {
    return IsDark() ? accent_.dark : accent_.light;
  }
  void ShowIcon() {
    if (vector_ && GetColorProvider()) {
      icon_->SetImage(
          ui::ImageModel::FromVectorIcon(*vector_, accent_color(), 18));
    }
  }

  const Accent accent_;
  raw_ptr<const gfx::VectorIcon> vector_ = nullptr;
  raw_ptr<views::View> card_;
  raw_ptr<views::Label> caption_;
  raw_ptr<views::Label> text_;
  raw_ptr<views::ImageView> icon_;
};

BEGIN_METADATA(CardView)
END_METADATA

class TranslationMenuView : public CardView {
  METADATA_HEADER(TranslationMenuView, CardView)

 public:
  TranslationMenuView() : CardView(kBlue, 3, gfx::Font::Weight::NORMAL) {
    text().SetMultiLine(true);
    text().SetMaxLines(kMaxLines);
    text().SetMaximumWidth(kTextWidth);
  }

  void Show(const MenuTranslation& translation) {
    views::MenuItemView* menu =
        Write(translation.caption, translation.text).GetParentMenuItem();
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
  base::WeakPtrFactory<TranslationMenuView> weak_factory_{this};
};

BEGIN_METADATA(TranslationMenuView)
END_METADATA

class ResultMenuView : public CardView {
  METADATA_HEADER(ResultMenuView, CardView)

 public:
  ResultMenuView(Accent accent, bool large)
      : CardView(
            accent,
            large ? 7 : 2,
            large ? gfx::Font::Weight::SEMIBOLD : gfx::Font::Weight::NORMAL) {
    text().SetMaximumWidthSingleLine(kTextWidth);
    // Keeps its place: the row must not jump when the rate comes.
    icon().SetPaintToLayer();
    icon().layer()->SetFillsBoundsOpaquely(false);
  }

  void Show(const MenuResult& result) {
    SetIcon(result.press == MenuResult::Press::kOpen
                ? vector_icons::kOpenInNewFlippableIcon
                : vector_icons::kContentCopyIcon);
    icon().layer()->SetOpacity(
        result.ready && result.press != MenuResult::Press::kReplace ? 1 : 0);
    views::MenuItemView& item = Write(result.caption, result.text);
    item.SetEnabled(result.ready);
    item.GetParentMenuItem()->ChildrenChanged();
  }

  base::WeakPtr<ResultMenuView> GetWeakPtr() {
    return weak_factory_.GetWeakPtr();
  }

 private:
  base::WeakPtrFactory<ResultMenuView> weak_factory_{this};
};

BEGIN_METADATA(ResultMenuView)
END_METADATA

// Chromium's own item "Search Google for …" in a colour.
class SearchMenuView : public CardView {
  METADATA_HEADER(SearchMenuView, CardView)

 public:
  SearchMenuView() : CardView(kAmber, 0, gfx::Font::Weight::NORMAL) {
    text().SetMaximumWidthSingleLine(kTextWidth + 60);
    SetIcon(vector_icons::kSearchIcon);
  }

  void Show(const std::u16string& title) { Write(std::u16string(), title); }
};

BEGIN_METADATA(SearchMenuView)
END_METADATA

// Chromium takes the content of a menu item for buttons of its own: without
// this a press on the card does nothing.
template <typename T>
T* AddCard(views::MenuItemView* item, std::unique_ptr<T> card) {
  item->SetTriggerActionWithNonIconChildViews(true);
  item->SetHighlightWhenSelectedWithChildViews(true);
  return item->AddChildView(std::move(card));
}

}  // namespace

void AttachResultViews(views::MenuItemView* menu,
                       SelectionMenuObserver* observer) {
  for (size_t row = 0; observer && row < kResultItems; ++row) {
    views::MenuItemView* item =
        menu->GetMenuItemByID(kFirstResultItem + static_cast<int>(row));
    if (item) {
      auto* view =
          AddCard(item, std::make_unique<ResultMenuView>(
                            AccentOf(observer->kind()), observer->is_large()));
      observer->SetRenderer(
          row, base::BindRepeating(&ResultMenuView::Show, view->GetWeakPtr()));
    }
  }
}

void AttachSearchView(views::MenuItemView* menu, int command_id) {
  views::MenuItemView* item = menu->GetMenuItemByID(command_id);
  if (!item || item->title().empty()) {
    return;
  }
  const std::u16string title = gfx::RemoveAccelerator(item->title());
  item->SetTitle(std::u16string());
  AddCard(item, std::make_unique<SearchMenuView>())->Show(title);
}

void AttachTranslationView(views::MenuItemView* menu,
                           TranslateMenuObserver* observer) {
  views::MenuItemView* item =
      observer ? menu->GetMenuItemByID(kTranslationItem) : nullptr;
  if (!item) {
    return;
  }
  auto* view = AddCard(item, std::make_unique<TranslationMenuView>());
  observer->SetRenderer(
      base::BindRepeating(&TranslationMenuView::Show, view->GetWeakPtr()));
}

}  // namespace vela
