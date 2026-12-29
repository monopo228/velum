// Part of Vela. Reads and changes the player shown in the small window.

#ifndef VELA_BROWSER_PIP_PLAYER_SCRIPT_H_
#define VELA_BROWSER_PIP_PLAYER_SCRIPT_H_

namespace vela {

// A function of one command, {volume?, muted?, rate?}. Runs in an isolated
// world. Returns [volume, muted, rate], or null if the video is not here.
inline constexpr char16_t kPipPlayerScript[] = uR"js(
(command => {
  let video = document.pictureInPictureElement;
  while (video?.shadowRoot?.pictureInPictureElement) {
    video = video.shadowRoot.pictureInPictureElement;
  }
  if (!(video instanceof HTMLVideoElement)) return null;
  // YouTube keeps its own volume and speed and does not notice changes of the
  // element. modules/core/media/youtube.js answers from the page's side.
  if (/(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname)) {
    let state;
    const answer = event => { state = event.detail; };
    video.addEventListener('vela-player-state', answer);
    video.dispatchEvent(new CustomEvent(
        'vela-player', {bubbles: true, detail: JSON.stringify(command)}));
    video.removeEventListener('vela-player-state', answer);
    if (typeof state === 'string') {
      const {volume, muted, rate} = JSON.parse(state);
      return [Number(volume), Boolean(muted), Number(rate)];
    }
  }
  if ('volume' in command) {
    video.volume = command.volume;
    if (command.volume > 0) video.muted = false;
  }
  if ('muted' in command) video.muted = command.muted;
  if ('rate' in command) video.playbackRate = command.rate;
  return [video.volume, video.muted, video.playbackRate];
}))js";

}  // namespace vela

#endif  // VELA_BROWSER_PIP_PLAYER_SCRIPT_H_
