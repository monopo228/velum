// Runs in YouTube's own world. The small window with the video changes volume and speed through
// YouTube's player, otherwise YouTube's slider and menu would show something else.
// Counterpart: overlay/vela/browser/pip_player_script.h.
document.addEventListener('vela-player', event => {
  const video = event.target;
  const player = video.closest?.('.html5-video-player');
  if (typeof player?.setVolume !== 'function' || typeof player.getVolume !== 'function') return;
  const {volume, muted, rate} = JSON.parse(event.detail);
  if (volume !== undefined) {
    player.setVolume(Math.round(volume * 100));
    if (volume > 0 && player.isMuted()) player.unMute();
  }
  if (muted !== undefined) player[muted ? 'mute' : 'unMute']();
  if (rate !== undefined) player.setPlaybackRate(rate);
  video.dispatchEvent(new CustomEvent('vela-player-state', {detail: JSON.stringify({
    volume: volume ?? player.getVolume() / 100,
    muted: player.isMuted(),
    rate: rate ?? video.playbackRate,
  })}));
}, true);
