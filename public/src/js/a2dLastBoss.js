// Aion2DpsMeter : le dernier combat de boss, dans le meter, quand rien n'est combattu.
//
// Le meter garde déjà les lignes du dernier combat tant qu'il est ouvert. Mais
// après un redémarrage, une mise à jour, ou quand il s'est vidé en changeant de
// zone, il restait vide : cette carte montre alors le dernier combat de boss
// gardé (combats gardés, get_fight_history), avec ton DPS, celui du groupe et un
// bouton vers son détail. Elle s'efface dès que de nouvelles lignes arrivent, et
// sa croix la cache jusqu'au prochain combat.
(() => {
  if (window.A2_VIEW && window.A2_VIEW !== "main") return;
  const invoke = (cmd, args) => window.__TAURI__?.core?.invoke?.(cmd, args) ?? Promise.reject(new Error("hors Tauri"));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = new Intl.NumberFormat("fr-FR");
  const short = (n) => { n = Number(n) || 0; return n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(".", ",")}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1).replace(".", ",")}k` : num.format(Math.round(n)); };
  const dur = (ms) => { const s = Math.round((Number(ms) || 0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const ago = (t) => {
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return "à l'instant";
    if (m < 60) return `il y a ${m} min`;
    const h = Math.round(m / 60);
    return h < 24 ? `il y a ${h} h` : `il y a ${Math.round(h / 24)} j`;
  };

  // Le dernier combat de boss : pas un mannequin, au moins 20 s, boss tué ou wipe.
  function pick(list) {
    return (Array.isArray(list) ? list : [])
      .filter((f) => !f.isTrain && !f.isLive && Number(f.durationMs) >= 20_000 && (f.outcome === "kill" || f.outcome === "wipe") && f.bossName)
      .sort((a, b) => (b.startTimeMs || 0) - (a.startTimeMs || 0))[0] || null;
  }

  let box = null;
  let last = null;
  let hiddenFor = ""; // l'id du combat dont la carte a été fermée
  function node() {
    if (box?.isConnected) return box;
    const list = document.querySelector(".meter > .list, .meter .list:not(.barPreviewList)");
    if (!list) return null;
    box = document.createElement("div");
    box.className = "a2dLastBoss";
    box.setAttribute("data-no-drag", "");
    box.hidden = true;
    list.insertAdjacentElement("afterend", box);
    box.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      if (e.target.closest("[data-lb-close]")) { hiddenFor = last?.id || ""; show(false); e.preventDefault(); return; }
      if (e.target.closest("[data-lb-open]") && last) {
        invoke("request_details_view", { payload: { kind: "fight", fightId: last.id } }).catch(() => {});
        e.preventDefault();
      }
    });
    return box;
  }

  function html(f) {
    const mine = f.myDamage > 0 ? short(f.myDamage / (f.durationMs / 1000)) : "—";
    const party = short((f.totalDamage || 0) / (f.durationMs / 1000));
    const tag = f.outcome === "kill" ? `<span class="a2dLbTag">tué</span>` : `<span class="a2dLbTag isWipe">wipe</span>`;
    return `<div class="a2dLbHead"><span class="a2dLbTitle">Dernier combat de boss</span><button type="button" class="a2dLbX" data-lb-close title="Cacher jusqu'au prochain combat" aria-label="Cacher">×</button></div>
      <div class="a2dLbBoss"><b>${esc(f.bossName)}</b>${tag}<small>${esc(ago(f.startTimeMs))} · ${dur(f.durationMs)}</small></div>
      <div class="a2dLbNums"><span><b>${mine}</b><small>/s toi</small></span><span><b>${party}</b><small>/s groupe</small></span><button type="button" class="a2dLbOpen" data-lb-open>Détails</button></div>`;
  }

  function show(on) {
    const b = node();
    if (!b) return;
    if (b.hidden === !on) return;
    b.hidden = !on;
    requestAnimationFrame(() => { window.javaBridge?.updateOverlaySize?.(); window._dpsApp?._sendLockBtnRect?.(); });
  }

  // Le meter est vide (ni lignes, ni vue PvP, ni réglages ouverts) : la carte, s'il y a un combat à montrer.
  function tick() {
    const meter = document.querySelector(".meter");
    const list = document.querySelector(".meter > .list, .meter .list:not(.barPreviewList)");
    if (!meter || !list) return;
    const empty = !list.classList.contains("hasRows") && !meter.classList.contains("a2dPvpOn");
    if (!empty) { if (hiddenFor && last) hiddenFor = ""; show(false); return; }
    if (!last || last.id === hiddenFor) { show(false); return; }
    const b = node();
    const h = html(last);
    if (b && b.innerHTML !== h) b.innerHTML = h;
    show(true);
  }

  async function read() {
    try { last = pick(await invoke("get_fight_history")); } catch {}
    tick();
  }
  setInterval(tick, 2000);
  setInterval(read, 30_000);
  setTimeout(read, 1500);
  window.A2dLastBoss = { pick };
})();
