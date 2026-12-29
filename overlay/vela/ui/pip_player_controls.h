// Part of Vela.

#ifndef VELA_UI_PIP_PLAYER_CONTROLS_H_
#define VELA_UI_PIP_PLAYER_CONTROLS_H_

#include <memory>

#include "base/functional/callback.h"
#include "base/memory/raw_ptr.h"
#include "base/timer/timer.h"
#include "ui/gfx/geometry/rect.h"
#include "ui/menus/simple_menu_model.h"
#include "ui/views/controls/slider.h"
#include "vela/browser/pip_player.h"

namespace content {
class WebContents;
}

namespace ui {
class LocatedEvent;
}

namespace views {
class LabelButton;
class MenuRunner;
class View;
}  // namespace views

namespace vela {

// Volume slider and speed button of the small window with a video. The slider
// opens to the left of the sound button when the mouse is over it.
class PipPlayerControls : public views::SliderListener,
                          public ui::SimpleMenuModel::Delegate {
 public:
  static constexpr int kSpeedWidth = 44;
  static constexpr int kSliderWidth = 76;

  // `layout` asks the window to place the controls again, `on_muted` tells the
  // sound button what the page's player has, `on_menu` reports the speed menu
  // opening and closing.
  PipPlayerControls(views::View* parent,
                    content::WebContents* web_contents,
                    base::RepeatingClosure layout,
                    base::RepeatingCallback<void(bool)> on_muted,
                    base::RepeatingCallback<void(bool)> on_menu);
  PipPlayerControls(const PipPlayerControls&) = delete;
  PipPlayerControls& operator=(const PipPlayerControls&) = delete;
  ~PipPlayerControls() override;

  // `sound` and `speed` are the places of the sound and the speed buttons.
  void Layout(const gfx::Rect& sound, const gfx::Rect& speed);
  bool Contains(const gfx::Point& point) const;
  // Left edge of the open slider, or of the sound button.
  int left() const;

  // Whether the window shows its controls: only then the page is asked.
  void SetActive(bool active);
  void OnMouseMoved(const gfx::Point& point);
  void ChangeVolume(double by);
  // False if the page has not told anything about its player.
  bool SetMuted(bool muted);

  // views::SliderListener:
  void SliderValueChanged(views::Slider* sender,
                          float value,
                          float old_value,
                          views::SliderChangeReason reason) override;
  void SliderDragStarted(views::Slider* sender) override;
  void SliderDragEnded(views::Slider* sender) override;

  // ui::SimpleMenuModel::Delegate:
  bool IsCommandIdChecked(int command_id) const override;
  void ExecuteCommand(int command_id, int event_flags) override;
  void MenuClosed(ui::SimpleMenuModel* source) override;

 private:
  void OnState(const PipPlayer::State& state);
  void Show();
  void SetOpen(bool open);
  void OpenMenu();

  PipPlayer player_;
  const base::RepeatingClosure layout_;
  const base::RepeatingCallback<void(bool)> on_muted_;
  const base::RepeatingCallback<void(bool)> on_menu_;
  raw_ptr<views::Slider> slider_;
  raw_ptr<views::LabelButton> speed_;

  PipPlayer::State state_;
  bool known_ = false;
  bool open_ = false;
  bool hovered_ = false;
  bool dragging_ = false;
  gfx::Rect sound_;

  base::RepeatingTimer refresh_timer_;
  base::OneShotTimer close_timer_;
  std::unique_ptr<ui::SimpleMenuModel> menu_model_;
  std::unique_ptr<views::MenuRunner> menu_runner_;
};

}  // namespace vela

#endif  // VELA_UI_PIP_PLAYER_CONTROLS_H_
