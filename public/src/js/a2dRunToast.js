// Aion2DpsMeter : à la mort du boss final, un bandeau « Bilan de la run » en
// haut du meter (a2d_run.rs) ; un clic ouvre la page Bilans du hub. Il part
// tout seul au bout de 3 minutes.
(() => {
  if (window.A2_VIEW && window.A2_VIEW !== "main") return;
  const KEEP_MS = 3 * 60 * 1000;
  let box = null, timer = null, runId = null;
  const clock = (ms) => { const s = Math.max(0, Math.round((Number(ms) || 0) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  function node() {
    if (box?.isConnected) return box;
    const list = document.querySelector(".meter > .list, .meter .list:not(.barPreviewList)");
    if (!list) return null;
    box = document.createElement("div");
    box.className = "a2dRunToast";
    box.setAttribute("data-no-drag", "");
    box.hidden = true;
    list.insertAdjacentElement("beforebegin", box);
    box.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      if (e.target.closest(".a2dRunClose")) { hide(); return; }
      window.__TAURI__?.core?.invoke?.("a2d_hub_open", { page: "bilans" }).catch(() => {});
      hide();
    });
    return box;
  }
  function refresh() {
    requestAnimationFrame(() => { window.javaBridge?.updateOverlaySize?.(); window._dpsApp?._sendLockBtnRect?.(); });
  }
  function hide() { if (box) box.hidden = true; clearTimeout(timer); refresh(); }
  function show(p) {
    const b = node();
    if (!b) return;
    runId = p?.id;
    const deaths = Number(p?.deaths) || 0;
    b.innerHTML = `<span class="a2dRunIcon">✦</span><b>Bilan de la run</b><small>${clock(p?.durationMs)} · ${deaths} mort${deaths > 1 ? "s" : ""}</small><span class="a2dRunOpen">Ouvrir</span><button type="button" class="a2dRunClose" title="Fermer">×</button>`;
    b.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(hide, KEEP_MS);
    refresh();
  }
  window.A2dRunToast = { isShown: () => !!box && !box.hidden, show, hide, id: () => runId };
  window.__TAURI__?.event?.listen?.("a2d-run-ready", (e) => show(e?.payload || {}));
})();
