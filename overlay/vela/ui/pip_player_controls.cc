// Part of Vela.

#include "vela/text/text.h"
#include "vela/ui/pip_player_controls.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <string>
#include <utility>

#include "base/functional/bind.h"
#include "base/strings/strcat.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "cc/paint/paint_flags.h"
#include "ui/base/metadata/metadata_header_macros.h"
#include "ui/base/metadata/metadata_impl_macros.h"
#include "ui/base/mojom/menu_source_type.mojom.h"
#include "ui/color/color_id.h"
#include "ui/color/color_provider.h"
#include "ui/gfx/canvas.h"
#include "ui/gfx/geometry/rect_f.h"
#include "ui/views/accessibility/view_accessibility.h"
#include "ui/views/animation/ink_drop.h"
#include "ui/views/controls/button/label_button.h"
#include "ui/views/controls/highlight_path_generator.h"
#include "ui/views/controls/menu/menu_runner.h"
#include "ui/views/view.h"
#include "ui/views/widget/widget.h"

namespace vela {
namespace {

constexpr auto kRates =
    std::to_array<double>({0.5, 0.75, 1, 1.25, 1.5, 1.75, 2});

// The usual slider is made for a plain background; this one lies on a video.
class VolumeSlider : public views::Slider {
  METADATA_HEADER(VolumeSlider, views::Slider)

 public:
  using views::Slider::Slider;

 protected:
  // views::Slider:
  void OnPaint(gfx::Canvas* canvas) override {
    const float left = kThumbRadius;
    const float right = width() - kThumbRadius;
    const float y = height() / 2.f;
    const float thumb = left + (right - left) * GetAnimatingValue();
    const SkColor color = GetColorProvider()->GetColor(ui::kColorSysOnSurface);
    cc::PaintFlags flags;
    flags.setAntiAlias(true);
    flags.setColor(SkColorSetA(color, 0x66));
    canvas->DrawRoundRect(gfx::RectF(left, y - 1.5f, right - left, 3), 1.5f,
                          flags);
    flags.setColor(color);
    canvas->DrawRoundRect(gfx::RectF(left, y - 1.5f, thumb - left, 3), 1.5f,
                          flags);
    canvas->DrawCircle(gfx::PointF(thumb, y), kThumbRadius + 1, flags);
  }
};

BEGIN_METADATA(VolumeSlider)
END_METADATA

std::u16string RateText(double rate) {
  std::string text =
      base::NumberToString(std::round(rate * 100) / 100);
  base::ReplaceChars(text, ".", ",", &text);
  return base::StrCat({base::UTF8ToUTF16(text), u"×"});
}

}  // namespace

PipPlayerControls::PipPlayerControls(
    views::View* parent,
    content::WebContents* web_contents,
    base::RepeatingClosure layout,
    base::RepeatingCallback<void(bool)> on_muted,
    base::RepeatingCallback<void(bool)> on_menu)
    : player_(web_contents,
              base::BindRepeating(&PipPlayerControls::OnState,
                                  base::Unretained(this))),
      layout_(std::move(layout)),
      on_muted_(std::move(on_muted)),
      on_menu_(std::move(on_menu)) {
  slider_ = parent->AddChildView(std::make_unique<VolumeSlider>(this));
  slider_->GetViewAccessibility().SetName(Text(u"Громкость"));
  slider_->SetVisible(false);

  speed_ = parent->AddChildView(std::make_unique<views::LabelButton>(
      base::BindRepeating(&PipPlayerControls::OpenMenu,
                          base::Unretained(this)),
      RateText(1)));
  speed_->SetTooltipText(Text(u"Скорость"));
  speed_->SetHorizontalAlignment(gfx::ALIGN_CENTER);
  // The controls lie on a transparent layer.
  speed_->SetTextSubpixelRenderingEnabled(false);
  speed_->SetEnabledTextColors(ui::kColorSysOnSurface);
  speed_->SetBorder(nullptr);
  views::InkDrop::Get(speed_)->SetMode(views::InkDropHost::InkDropMode::ON);
  views::InkDrop::Get(speed_)->SetBaseColor(ui::kColorSysOnSurface);
  views::InstallPillHighlightPathGenerator(speed_);
  speed_->SetHasInkDropActionOnClick(true);
  speed_->SetVisible(false);
}

PipPlayerControls::~PipPlayerControls() = default;

void PipPlayerControls::Layout(const gfx::Rect& sound, const gfx::Rect& speed) {
  sound_ = sound;
  slider_->SetBounds(sound.x() - kSliderWidth, sound.y(), kSliderWidth,
                     sound.height());
  speed_->SetBoundsRect(speed);
}

bool PipPlayerControls::Contains(const gfx::Point& point) const {
  return (open_ && slider_->GetMirroredBounds().Contains(point)) ||
         (known_ && speed_->GetMirroredBounds().Contains(point));
}

int PipPlayerControls::left() const {
  return open_ ? slider_->x() : sound_.x();
}

void PipPlayerControls::SetActive(bool active) {
  if (active == refresh_timer_.IsRunning()) {
    return;
  }
  if (!active) {
    refresh_timer_.Stop();
    hovered_ = false;
    SetOpen(false);
    return;
  }
  player_.Refresh();
  refresh_timer_.Start(FROM_HERE, base::Milliseconds(500),
                       base::BindRepeating(&PipPlayer::Refresh,
                                           base::Unretained(&player_)));
}

void PipPlayerControls::OnMouseMoved(const gfx::Point& point) {
  hovered_ = sound_.Contains(point) ||
             (open_ && slider_->GetMirroredBounds().Contains(point));
  if (hovered_) {
    close_timer_.Stop();
    SetOpen(true);
  } else if (!dragging_ && !close_timer_.IsRunning()) {
    SetOpen(false);
  }
}

void PipPlayerControls::ChangeVolume(double by) {
  if (!known_) {
    return;
  }
  const double volume = std::clamp((state_.muted ? 0 : state_.volume) + by,
                                   0.0, 1.0);
  state_.volume = volume;
  state_.muted = state_.muted && volume == 0;
  player_.SetVolume(volume);
  Show();
  SetOpen(true);
  close_timer_.Start(FROM_HERE, base::Milliseconds(1200),
                     base::BindOnce(
                         [](PipPlayerControls* self) {
                           if (!self->hovered_ && !self->dragging_) {
                             self->SetOpen(false);
                           }
                         },
                         base::Unretained(this)));
}

bool PipPlayerControls::SetMuted(bool muted) {
  if (!known_) {
    return false;
  }
  state_.muted = muted;
  player_.SetMuted(muted);
  Show();
  return true;
}

void PipPlayerControls::SliderValueChanged(views::Slider* sender,
                                           float value,
                                           float old_value,
                                           views::SliderChangeReason reason) {
  if (reason != views::SliderChangeReason::kByUser) {
    return;
  }
  state_.volume = value;
  state_.muted = state_.muted && value == 0;
  player_.SetVolume(value);
  on_muted_.Run(state_.muted || value == 0);
}

void PipPlayerControls::SliderDragStarted(views::Slider* sender) {
  dragging_ = true;
}

void PipPlayerControls::SliderDragEnded(views::Slider* sender) {
  dragging_ = false;
}

bool PipPlayerControls::IsCommandIdChecked(int command_id) const {
  return std::abs(kRates[command_id] - state_.rate) < 0.01;
}

void PipPlayerControls::ExecuteCommand(int command_id, int event_flags) {
  state_.rate = kRates[command_id];
  player_.SetRate(state_.rate);
  Show();
}

void PipPlayerControls::MenuClosed(ui::SimpleMenuModel* source) {
  on_menu_.Run(false);
}

void PipPlayerControls::OnState(const PipPlayer::State& state) {
  const bool first = !std::exchange(known_, true);
  if (!dragging_) {
    state_ = state;
  }
  Show();
  if (first) {
    layout_.Run();
    if (hovered_) {
      SetOpen(true);
    }
  }
}

void PipPlayerControls::Show() {
  speed_->SetVisible(known_);
  speed_->SetText(RateText(state_.rate));
  if (!dragging_) {
    slider_->SetValue(state_.muted ? 0 : state_.volume);
  }
  on_muted_.Run(state_.muted || state_.volume == 0);
}

void PipPlayerControls::SetOpen(bool open) {
  open = open && known_;
  if (open == open_) {
    return;
  }
  open_ = open;
  slider_->SetVisible(open);
  layout_.Run();
}

void PipPlayerControls::OpenMenu() {
  menu_runner_.reset();
  menu_model_ = std::make_unique<ui::SimpleMenuModel>(this);
  for (size_t i = 0; i < kRates.size(); ++i) {
    menu_model_->AddRadioItem(static_cast<int>(i),
                              kRates[i] == 1 ? Text(u"Обычная") : RateText(kRates[i]),
                              /*group_id=*/0);
  }
  on_menu_.Run(true);
  menu_runner_ = std::make_unique<views::MenuRunner>(
      menu_model_.get(), views::MenuRunner::HAS_MNEMONICS);
  menu_runner_->RunMenuAt(speed_->GetWidget(), nullptr,
                          speed_->GetBoundsInScreen(),
                          views::MenuAnchorPosition::kBubbleTopRight,
                          ui::mojom::MenuSourceType::kMouse);
}

}  // namespace vela
