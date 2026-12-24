// Aion2DpsMeter : le nom de ce que tu frappes en entier, en haut du meter.
// Quand il ne tient pas à côté des boutons, il passe sur sa propre ligne,
// sous les boutons, et va à la ligne au besoin (plus de « … »).
(() => {
  if (window.A2_VIEW && window.A2_VIEW !== "main") return;
  let header = null, name = null, raf = 0;

  function measure() {
    raf = 0;
    if (!header?.isConnected) return;
    const wasWrapped = header.classList.contains("a2dNameWrap");
    // Mesuré sur une ligne, à côté des boutons.
    header.classList.remove("a2dNameWrap");
    const overflow = name.scrollWidth > name.clientWidth + 1;
    header.classList.toggle("a2dNameWrap", overflow);
    name.title = name.textContent || "";
    if (overflow !== wasWrapped) requestAnimationFrame(() => window.javaBridge?.updateOverlaySize?.());
  }
  const later = () => { if (!raf) raf = requestAnimationFrame(measure); };

  function start() {
    header = document.querySelector(".meter .header");
    name = header?.querySelector(".bossName");
    if (!header || !name) return;
    new MutationObserver(later).observe(name, { childList: true, characterData: true, subtree: true });
    new ResizeObserver(later).observe(header);
    later();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
