// Part of Vela.

#ifndef VELA_EXTENSIONS_SELECTION_MENU_OBSERVER_H_
#define VELA_EXTENSIONS_SELECTION_MENU_OBSERVER_H_

#include <array>
#include <optional>
#include <string>
#include <vector>

#include "base/callback_list.h"
#include "base/functional/callback.h"
#include "base/memory/raw_ptr.h"
#include "components/renderer_context_menu/render_view_context_menu_observer.h"
#include "vela/selection/recognizer.h"

class RenderViewContextMenuProxy;

namespace vela {

// Rows with a result, filled by the views layer. In the range of
// IsVelaMenuCommand().
inline constexpr int kFirstResultItem = 56930;
inline constexpr size_t kResultItems = 2;
inline constexpr int kLastResultItem = kFirstResultItem + 1;

struct MenuResult {
  enum class Press { kCopy, kOpen, kReplace };

  std::u16string caption;  // Empty in the second row.
  std::u16string text;
  bool ready = false;
  // A number is shown large, an address is not.
  bool large = true;
  Press press = Press::kCopy;
};

// Says in the context menu what the selected text is worth: money in the
// currency of the user, other units, the result of a calculation and so on.
// The text is looked at here, on this computer. Adds nothing if it is an
// ordinary text.
class SelectionMenuObserver : public RenderViewContextMenuObserver {
 public:
  using Renderer = base::RepeatingCallback<void(const MenuResult&)>;

  explicit SelectionMenuObserver(RenderViewContextMenuProxy* proxy);
  SelectionMenuObserver(const SelectionMenuObserver&) = delete;
  SelectionMenuObserver& operator=(const SelectionMenuObserver&) = delete;
  ~SelectionMenuObserver() override;

  void set_page_language(const std::string& language) {
    page_language_ = language;
  }

  // The selection is a number, a phone or a place and not a text: nobody
  // needs a translation of it before asking.
  bool is_value() const { return found_ && found_->whole; }

  selection::Kind kind() const { return found_->kind; }
  bool is_large() const { return !results_.empty() && results_[0].large; }

  // Runs `renderer` now and on every change of the row.
  void SetRenderer(size_t row, Renderer renderer);

  // RenderViewContextMenuObserver:
  void InitMenu(const content::ContextMenuParams& params) override;
  bool IsCommandIdSupported(int command_id) override;
  bool IsCommandIdEnabled(int command_id) override;
  void ExecuteCommand(int command_id) override;
  void OnMenuClosed() override;

 private:
  void Add(const std::u16string& caption,
           MenuResult::Press press = MenuResult::Press::kCopy);
  void ShowMoney();
  void Open(const GURL& url);

  const raw_ptr<RenderViewContextMenuProxy> proxy_;
  std::string page_language_;
  std::optional<selection::Found> found_;
  std::string map_;
  std::vector<std::string> currencies_;  // One for each row.
  std::vector<MenuResult> results_;
  std::array<Renderer, kResultItems> renderers_;
  base::CallbackListSubscription rates_;
};

}  // namespace vela

#endif  // VELA_EXTENSIONS_SELECTION_MENU_OBSERVER_H_
