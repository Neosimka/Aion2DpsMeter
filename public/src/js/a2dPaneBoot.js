// Aion2DpsMeter : fenêtre d'un onglet détaché (a2d-pane.html), avant le premier rendu.
// L'onglet vient du nom de la fenêtre (a2d-pane-<onglet>), ou de ?tab= en aperçu.
(() => {
  const TABS = ["events", "bosses", "pets", "tasks", "loot"];
  const label = window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label || "";
  const fromLabel = label.startsWith("a2d-pane-") ? label.slice("a2d-pane-".length) : "";
  const fromUrl = new URLSearchParams(window.location.search).get("tab") || "";
  window.A2_VIEW = "pane";
  window.A2D_PANE_TAB = TABS.includes(fromLabel) ? fromLabel : TABS.includes(fromUrl) ? fromUrl : "events";
  if (/Linux/.test(navigator.userAgent || "")) document.documentElement.classList.add("linux");
  // Le style de l'overlay, recopié par le meter.
  const applySkin = (skin) => {
    const root = document.documentElement;
    if (!skin || skin === "standard") delete root.dataset.a2dSkin;
    else root.dataset.a2dSkin = skin;
  };
  try { applySkin(localStorage.getItem("a2d.skinMirror")); } catch {}
  window.addEventListener("storage", (e) => { if (e.key === "a2d.skinMirror") applySkin(e.newValue); });
})();
