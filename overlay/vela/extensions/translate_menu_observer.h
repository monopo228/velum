// Part of Vela.

#ifndef VELA_EXTENSIONS_TRANSLATE_MENU_OBSERVER_H_
#define VELA_EXTENSIONS_TRANSLATE_MENU_OBSERVER_H_

#include <memory>
#include <string>

#include "base/functional/callback.h"
#include "base/memory/raw_ptr.h"
#include "base/timer/timer.h"
#include "components/renderer_context_menu/render_view_context_menu_observer.h"
#include "ui/menus/simple_menu_model.h"

class RenderViewContextMenuProxy;

namespace vela {

// The menu item that shows the translation; the views layer fills it.
inline constexpr int kTranslationItem = 56900;
inline constexpr int kCopyTranslationItem = 56901;

// Whether the id belongs to a menu item of Vela. Chromium's usage metrics
// treat ids they do not know as a fatal error.
bool IsVelaMenuCommand(int command_id);

struct MenuTranslation {
  std::u16string caption;
  std::u16string text;
  bool success = false;
};

// Shows the translation of the selected text inside the open context menu.
// The Vela Core extension translates; this class connects it to the menu.
class TranslateMenuObserver : public RenderViewContextMenuObserver,
                              public ui::SimpleMenuModel::Delegate {
 public:
  using Renderer = base::RepeatingCallback<void(const MenuTranslation&)>;

  explicit TranslateMenuObserver(RenderViewContextMenuProxy* proxy);
  TranslateMenuObserver(const TranslateMenuObserver&) = delete;
  TranslateMenuObserver& operator=(const TranslateMenuObserver&) = delete;
  ~TranslateMenuObserver() override;

  // Delivers an answer from the extension to the menu that asked for it.
  static void OnTranslation(int request_id,
                            const std::u16string& text,
                            bool success,
                            const std::u16string& caption);

  // Adds one item to translate instead of the translation. Before InitMenu().
  void set_on_demand(bool on_demand) { on_demand_ = on_demand; }

  // Runs `renderer` now and on every change.
  void SetRenderer(Renderer renderer);

  // RenderViewContextMenuObserver:
  void InitMenu(const content::ContextMenuParams& params) override;
  bool IsCommandIdSupported(int command_id) override;
  bool IsCommandIdEnabled(int command_id) override;
  void ExecuteCommand(int command_id) override;
  void OnMenuClosed() override;

  // ui::SimpleMenuModel::Delegate, for the submenu with languages:
  void ExecuteCommand(int command_id, int event_flags) override;

 private:
  void Show(const std::u16string& text,
            bool success,
            const std::u16string& caption);

  const raw_ptr<RenderViewContextMenuProxy> proxy_;
  bool on_demand_ = false;
  int request_id_ = 0;
  std::string source_;
  MenuTranslation translation_;
  Renderer renderer_;
  std::unique_ptr<ui::SimpleMenuModel> languages_;
  base::OneShotTimer timeout_;
};

}  // namespace vela

#endif  // VELA_EXTENSIONS_TRANSLATE_MENU_OBSERVER_H_
