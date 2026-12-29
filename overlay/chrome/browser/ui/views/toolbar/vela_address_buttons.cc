// Part of Vela.

#include "chrome/browser/ui/views/toolbar/vela_address_buttons.h"

#include <memory>
#include <string>

#include "base/functional/bind.h"
#include "base/functional/callback_helpers.h"
#include "base/task/sequenced_task_runner.h"
#include "chrome/app/chrome_command_ids.h"
#include "chrome/app/vector_icons/vector_icons.h"
#include "chrome/browser/bookmarks/bookmark_model_factory.h"
#include "chrome/browser/extensions/extension_view_host.h"
#include "chrome/browser/extensions/extension_view_host_factory.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_commands.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "chrome/browser/ui/toolbar/app_menu_model.h"
#include "chrome/browser/ui/views/extensions/extension_popup.h"
#include "chrome/browser/ui/views/frame/browser_view.h"
#include "chrome/browser/ui/views/toolbar/vela_translate_button.h"
#include "components/bookmarks/browser/bookmark_model.h"
#include "components/omnibox/browser/vector_icons.h"
#include "components/vector_icons/vector_icons.h"
#include "content/public/browser/web_contents.h"
#include "extensions/browser/extension_registry.h"
#include "extensions/common/extension.h"
#include "ui/base/metadata/metadata_impl_macros.h"
#include "ui/base/models/image_model.h"
#include "ui/color/color_id.h"
#include "ui/views/accessibility/view_accessibility.h"
#include "ui/views/animation/ink_drop.h"
#include "ui/views/background.h"
#include "ui/views/border.h"
#include "ui/views/controls/menu/menu_runner.h"
#include "ui/views/style/typography.h"
#include "ui/views/vector_icons.h"
#include "ui/views/view_class_properties.h"
#include "vela/extensions/core_extension.h"
#include "vela/text/text.h"

namespace {

constexpr int kMenuIconSize = 16;
constexpr int kPillHeight = 24;
// Apart from the commands of the browser.
constexpr int kDownloadMedia = 1;

// The window for downloading what the page plays or shows: modules/core/media.
void ShowMediaWindow(BrowserWindowInterface* browser, views::View* button) {
  const extensions::Extension* const core =
      extensions::ExtensionRegistry::Get(browser->GetProfile())
          ->enabled_extensions()
          .GetByID(vela::kCoreExtensionId);
  if (!core) {
    return;
  }
  std::unique_ptr<extensions::ExtensionViewHost> host =
      extensions::ExtensionViewHostFactory::CreatePopupHost(
          *core, core->GetResourceURL("media/index.html"), browser);
  if (host) {
    ExtensionPopup::ShowPopup(browser, std::move(host),
                              views::BubbleAnchor(button),
                              views::BubbleBorder::TOP_RIGHT,
                              PopupShowAction::kShow, base::DoNothing());
  }
}

class PageMenuModel : public AppMenuModel {
 public:
  PageMenuModel(ui::AcceleratorProvider* provider,
                BrowserWindowInterface* browser,
                base::RepeatingClosure download_media)
      : AppMenuModel(provider, browser),
        download_media_(std::move(download_media)) {}

  void ExecuteCommand(int command_id, int event_flags) override {
    if (command_id == kDownloadMedia) {
      // Once the menu is gone.
      base::SequencedTaskRunner::GetCurrentDefault()->PostTask(FROM_HERE,
                                                               download_media_);
      return;
    }
    if (command_id == IDC_SHOW_TRANSLATE) {
      VelaTranslateButton::Translate(page());
      return;
    }
    AppMenuModel::ExecuteCommand(command_id, event_flags);
  }

  bool IsCommandIdEnabled(int command_id) const override {
    if (command_id == kDownloadMedia) {
      return page()->GetLastCommittedURL().SchemeIsHTTPOrHTTPS();
    }
    if (command_id == IDC_SHOW_TRANSLATE) {
      return VelaTranslateButton::CanTranslate(page());
    }
    return AppMenuModel::IsCommandIdEnabled(command_id);
  }

 protected:
  void Build() override {
    auto add = [this](int command, const std::u16string& text,
                      const gfx::VectorIcon& icon) {
      AddItemWithIcon(command, text,
                      ui::ImageModel::FromVectorIcon(icon, ui::kColorMenuIcon,
                                                     kMenuIconSize));
    };
    add(IDC_SHOW_TRANSLATE,
        VelaTranslateButton::IsTranslated(page()) ? vela::Text(u"Показать оригинал")
                                                  : vela::Text(u"Перевести страницу"),
        kTranslateOldIcon);
    AddSeparator(ui::NORMAL_SEPARATOR);
    CreateZoomMenu();
    AddSeparator(ui::NORMAL_SEPARATOR);
    add(IDC_FIND, vela::Text(u"Найти на странице"), kSearchMenuOldIcon);
    const auto* const bookmarks =
        BookmarkModelFactory::GetForBrowserContext(browser()->GetProfile());
    const bool saved =
        bookmarks && bookmarks->IsBookmarked(page()->GetLastCommittedURL());
    add(IDC_BOOKMARK_THIS_TAB,
        saved ? vela::Text(u"Изменить закладку") : vela::Text(u"Добавить в закладки"),
        saved ? omnibox::kStarActiveChromeRefreshOldIcon
              : omnibox::kStarChromeRefreshOldIcon);
    add(IDC_COPY_URL, vela::Text(u"Скопировать адрес"), kCopyMenuOldIcon);
    add(kDownloadMedia, vela::Text(u"Скачать видео, фото или звук"),
        kDownloadMenuOldIcon);
    add(IDC_SAVE_PAGE, vela::Text(u"Сохранить страницу"), kSavePageOldIcon);
    add(IDC_PRINT, vela::Text(u"Печать"), kPrintMenuOldIcon);
  }

 private:
  content::WebContents* page() const {
    return browser()->GetTabStripModel()->GetActiveWebContents();
  }

  const base::RepeatingClosure download_media_;
};

}  // namespace

VelaPageMenuButton::VelaPageMenuButton(BrowserWindowInterface& browser)
    : AppMenuButton(base::BindRepeating(
          [](VelaPageMenuButton* button, const ui::Event& event) {
            button->ShowMenuWithFlags(views::MenuRunner::NO_FLAGS);
          },
          base::Unretained(this))),
      browser_(browser) {
  // The main menu keeps this name for itself.
  ClearProperty(views::kElementIdentifierKey);
  SetVectorIcon(views::kMoreHorizIcon);
  SetLayoutInsets(gfx::Insets(5));
  const std::u16string name = vela::Text(u"Действия со страницей");
  SetTooltipText(name);
  GetViewAccessibility().SetName(name);
}

VelaPageMenuButton::~VelaPageMenuButton() = default;

void VelaPageMenuButton::ShowMenuWithFlags(int run_types) {
  if (IsMenuShowing()) {
    return;
  }
  RunMenu(std::make_unique<PageMenuModel>(
              BrowserView::GetBrowserViewForBrowser(&*browser_), &*browser_,
              base::BindRepeating(
                  [](base::WeakPtr<VelaPageMenuButton> button) {
                    if (button) {
                      ShowMediaWindow(&*button->browser_, button.get());
                    }
                  },
                  weak_factory_.GetWeakPtr())),
          &*browser_, run_types);
}

bool VelaPageMenuButton::ShouldPaintBorder() const {
  return false;
}

BEGIN_METADATA(VelaPageMenuButton)
END_METADATA

VelaCopyAddressButton::VelaCopyAddressButton(BrowserWindowInterface& browser)
    : views::LabelButton(
          base::BindRepeating(
              [](VelaCopyAddressButton* button) {
                if (content::WebContents* const contents =
                        button->browser_->GetTabStripModel()
                            ->GetActiveWebContents()) {
                  chrome::CopyURL(&*button->browser_, contents);
                }
              },
              base::Unretained(this)),
          vela::Text(u"Копировать")),
      browser_(browser) {
  // The address keeps the focus and stays selected.
  SetFocusBehavior(FocusBehavior::NEVER);
  SetRequestFocusOnPress(false);
  SetLabelStyle(views::style::STYLE_BODY_5);
  SetEnabledTextColors(ui::kColorSysOnSurface);
  SetBorder(views::CreateEmptyBorder(gfx::Insets::VH(0, 12)));
  StateChanged(STATE_NORMAL);
  SetTooltipText(vela::Text(u"Копировать адрес страницы"));
}

VelaCopyAddressButton::~VelaCopyAddressButton() = default;

void VelaCopyAddressButton::StateChanged(ButtonState old_state) {
  views::LabelButton::StateChanged(old_state);
  const bool hot = GetState() == STATE_HOVERED || GetState() == STATE_PRESSED;
  SetBackground(views::CreateRoundedRectBackground(
      hot ? ui::kColorSysStateHoverOnSubtle : ui::kColorSysTonalContainer,
      kPillHeight / 2));
}

BEGIN_METADATA(VelaCopyAddressButton)
END_METADATA
