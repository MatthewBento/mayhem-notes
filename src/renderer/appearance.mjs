const key = "mayhem.appearance";

export function parseAppearance(value) {
  const [theme, mode] = (value || "").split("/");
  return {
    theme: theme === "rift" ? "rift" : "classic",
    mode: ["dark", "light"].includes(mode) ? mode : "system",
  };
}

export function initializeAppearance(view) {
  function apply(value) {
    Object.assign(view.document.documentElement.dataset, parseAppearance(value));
  }
  let saved;
  try { saved = view.localStorage.getItem(key); } catch { /* Session only. */ }
  apply(saved);
  view.addEventListener("storage", event => {
    if (event.key === key || event.key === null) apply(event.newValue);
  });
}

export function setAppearance({ theme, mode }, view = window) {
  const value = theme + "/" + mode;
  Object.assign(view.document.documentElement.dataset, parseAppearance(value));
  try { view.localStorage.setItem(key, value); } catch { /* Keep the session choice. */ }
}

if (typeof window !== "undefined" && window.document) initializeAppearance(window);
