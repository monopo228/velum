// execCommand works in a hidden document; navigator.clipboard requires focus.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.target !== 'paste-offscreen') return false;
  const area = document.createElement('textarea');
  document.body.append(area);
  area.focus();
  document.execCommand('paste');
  reply({text: area.value});
  area.remove();
  return false;
});
