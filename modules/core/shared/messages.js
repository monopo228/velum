// Request/response between pages, content scripts and the service worker.
// Message shape: {target: 'speech', type: 'play', ...payload}.
export function handle(target, handlers) {
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    const handler = message?.target === target && handlers[message.type];
    if (!handler) return false;
    Promise.resolve()
        .then(() => handler(message, sender))
        .then(result => reply({ok: true, result}),
              error => reply({ok: false, error: String(error?.message ?? error)}));
    return true;
  });
}

export async function call(target, type, payload = {}) {
  const response = await chrome.runtime.sendMessage({...payload, target, type});
  if (!response) throw new Error(`no handler for ${target}.${type}`);
  if (!response.ok) throw new Error(response.error);
  return response.result;
}
