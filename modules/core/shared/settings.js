// Typed access to chrome.storage.local. Every feature owns one key,
// "settings.<feature>", so features never overwrite each other's data and the
// sync engine can merge them independently.
export async function load(feature, defaults) {
  const key = `settings.${feature}`;
  const stored = (await chrome.storage.local.get(key))[key];
  return {...defaults, ...stored};
}

let queue = Promise.resolve();

export function save(feature, patch) {
  // Serialized: concurrent read-modify-write calls would lose updates.
  const task = queue.then(async () => {
    const key = `settings.${feature}`;
    const stored = (await chrome.storage.local.get(key))[key];
    await chrome.storage.local.set({[key]: {...stored, ...patch}});
  });
  queue = task.catch(() => {});
  return task;
}

export function onChange(feature, callback) {
  const key = `settings.${feature}`;
  const listener = (changes, area) => {
    if (area === 'local' && changes[key]) callback(changes[key].newValue ?? {});
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
