// Only http and https may be opened; anything else is shown as plain text.
export function safeLink(text) {
  const value = String(text).trim();
  if (!/^https?:\/\//i.test(value) || /[\s\u0000-\u001f]/.test(value)) return null;
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && url.hostname ? url.href : null;
  } catch {
    return null;
  }
}
