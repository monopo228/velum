// Part of Vela.

#ifndef VELA_BROWSER_PIP_PLAYER_H_
#define VELA_BROWSER_PIP_PLAYER_H_

#include "base/functional/callback.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "base/values.h"

namespace content {
class WebContents;
}

namespace vela {

// Volume and speed of the page's own player whose video is in the small
// window, so that the window and the page always show the same.
class PipPlayer {
 public:
  struct State {
    double volume = 1;
    bool muted = false;
    double rate = 1;
  };
  using StateCallback = base::RepeatingCallback<void(const State&)>;

  // `web_contents` must outlive this object.
  PipPlayer(content::WebContents* web_contents, StateCallback on_state);
  PipPlayer(const PipPlayer&) = delete;
  PipPlayer& operator=(const PipPlayer&) = delete;
  ~PipPlayer();

  void Refresh();
  void SetVolume(double volume);
  void SetMuted(bool muted);
  void SetRate(double rate);

 private:
  void Run(base::DictValue command);
  void OnResult(int request, base::Value result);

  const raw_ptr<content::WebContents> web_contents_;
  const StateCallback on_state_;
  // Answers to requests older than the last change are out of date.
  int last_request_ = 0;
  int last_change_ = 0;
  base::WeakPtrFactory<PipPlayer> weak_factory_{this};
};

}  // namespace vela

#endif  // VELA_BROWSER_PIP_PLAYER_H_
