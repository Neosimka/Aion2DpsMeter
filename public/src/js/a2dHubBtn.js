// Aion2DpsMeter : bouton de l'en-tête du meter qui ouvre la fenêtre principale (a2d-hub.html).
(() => {
  if (window.A2_VIEW && window.A2_VIEW !== "main") return;
  const open = () => {
    if (window._dpsApp?.isWindowDragging) return;
    window.__TAURI__?.core?.invoke?.("a2d_hub_open", { page: null })?.catch?.(() => {});
  };
  function init() {
    const btn = document.querySelector(".a2dHubBtn");
    if (!btn) return;
    btn.setAttribute("data-no-drag", "true");
    btn.addEventListener("click", open);
    btn.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
