// Part of Vela.

#include "vela/browser/pip_player.h"

#include <algorithm>
#include <cmath>
#include <optional>
#include <utility>

#include "base/functional/bind.h"
#include "base/json/json_writer.h"
#include "base/strings/strcat.h"
#include "base/strings/utf_string_conversions.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "content/public/common/isolated_world_ids.h"
#include "vela/browser/pip_player_script.h"

namespace vela {
namespace {

// The same world as in tab_click_scroller.cc.
constexpr int32_t kVelaIsolatedWorldId = content::ISOLATED_WORLD_ID_MAX - 1;

}  // namespace

PipPlayer::PipPlayer(content::WebContents* web_contents, StateCallback on_state)
    : web_contents_(web_contents), on_state_(std::move(on_state)) {}

PipPlayer::~PipPlayer() = default;

void PipPlayer::Refresh() {
  Run(base::DictValue());
}

void PipPlayer::SetVolume(double volume) {
  last_change_ = last_request_ + 1;
  Run(base::DictValue().Set("volume", std::clamp(volume, 0.0, 1.0)));
}

void PipPlayer::SetMuted(bool muted) {
  last_change_ = last_request_ + 1;
  Run(base::DictValue().Set("muted", muted));
}

void PipPlayer::SetRate(double rate) {
  last_change_ = last_request_ + 1;
  Run(base::DictValue().Set("rate", rate));
}

void PipPlayer::Run(base::DictValue command) {
  const int request = ++last_request_;
  const std::optional<std::string> json = base::WriteJson(command);
  if (!json) {
    return;
  }
  const std::u16string script =
      base::StrCat({kPipPlayerScript, u"(", base::UTF8ToUTF16(*json), u")"});
  // The video may be in any frame; the others answer null.
  web_contents_->GetPrimaryMainFrame()->ForEachRenderFrameHost(
      [&](content::RenderFrameHost* frame) {
        if (frame->IsRenderFrameLive()) {
          frame->ExecuteJavaScriptInIsolatedWorld(
              script,
              base::BindOnce(&PipPlayer::OnResult, weak_factory_.GetWeakPtr(),
                             request),
              kVelaIsolatedWorldId);
        }
      });
}

void PipPlayer::OnResult(int request, base::Value result) {
  if (request < last_change_ || !result.is_list()) {
    return;
  }
  const base::ListValue& list = result.GetList();
  if (list.size() != 3) {
    return;
  }
  // The page can influence these numbers, so nothing else is expected of them.
  const std::optional<double> volume = list[0].GetIfDouble();
  const std::optional<bool> muted = list[1].GetIfBool();
  const std::optional<double> rate = list[2].GetIfDouble();
  if (!volume || !muted || !rate || !std::isfinite(*volume) ||
      !std::isfinite(*rate)) {
    return;
  }
  on_state_.Run({.volume = std::clamp(*volume, 0.0, 1.0),
                 .muted = *muted,
                 .rate = std::clamp(*rate, 0.0, 16.0)});
}

}  // namespace vela
