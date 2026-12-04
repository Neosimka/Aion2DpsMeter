// Aion2DpsMeter : barre de la fenêtre d'un onglet détaché (a2d-pane.html).
// ⋮⋮ (toute la barre) : déplacer ; ↩ : remettre l'onglet dans le meter.
(() => {
  if (window.A2_VIEW !== "pane") return;
  const invoke = (cmd, args) => window.__TAURI__?.core?.invoke?.(cmd, args);
  const tab = window.A2D_PANE_TAB;
  const NAMES = { events: "Événements", bosses: "Boss", pets: "Familiers", tasks: "Tâches", loot: "Butin" };
  const bar = document.querySelector(".a2dPaneBar");
  document.querySelector(".a2dPaneTitle").textContent = NAMES[tab] || "";
  document.title = `${NAMES[tab] || ""} · Aion2DpsMeter`;

  bar.addEventListener("mousedown", (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    invoke("a2d_pane_drag")?.catch?.(() => {});
  });
  document.querySelector(".a2dPaneBack").addEventListener("click", () => {
    window.A2dEvents?.attach?.(tab);
  });
  // L'heure du serveur, recopiée dans la barre.
  const server = document.querySelector(".a2dEvServer");
  const mirror = document.querySelector(".a2dPaneServer");
  const copy = () => { mirror.textContent = (server?.textContent || "").replace(/^.*· /, ""); };
  if (server) new MutationObserver(copy).observe(server, { childList: true, characterData: true, subtree: true });
  copy();
})();
