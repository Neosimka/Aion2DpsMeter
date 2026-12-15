// Aion2DpsMeter : une barre de recharges ou de buffs, dans sa petite fenêtre
// transparente par-dessus le jeu (a2d-cd.html, a2d_cd.rs). Ses réglages sont
// faits dans la fenêtre principale, page Recharges (a2dHubCd.js).
(function () {
  "use strict";
  const C = window.A2D_CD_CORE;
  const T = window.__TAURI__;
  const invoke = (cmd, args) => T?.core?.invoke?.(cmd, args) ?? Promise.reject(new Error("hors Tauri"));
  const label = T?.window?.getCurrentWindow?.().label || new URLSearchParams(location.search).get("bar") || "a2d-cd-b1";
  const id = label.replace(/^a2d-cd-/, "");
  const $bar = document.getElementById("cdBar");
  const $icons = document.getElementById("cdIcons");
  const $tag = document.getElementById("cdTag");
  const track = C.Tracker(window.localStorage);
  let bar = null;
  let editing = false;
  let shape = "";
  const flashUntil = new Map();
  const wasCooling = new Set();

  function apply(settings) {
    bar = C.readBars(settings).find((b) => b.id === id) || null;
    shape = "";
    draw();
  }

  // Les icônes à montrer, dans l'ordre : [clé, image, type].
  function slots(now) {
    if (!bar) return [];
    if (bar.kind === "buffs") {
      const max = Math.max(1, Math.min(24, Number(bar.max) || 12));
      const want = new Set((bar.items || []).map(Number));
      const from = bar.from || "tous";
      let list = track.activeBuffs(now)
        .filter((b) => from === "tous" || (from === "moi" ? b.mine : !b.mine))
        .filter((b) => (bar.all ? C.buff(b.a) && !C.hides(bar, C.itemKind(b.a)) : want.has(b.a)));
      list.sort((x, y) => (x.end || Infinity) - (y.end || Infinity));
      const shown = list.slice(0, max).map((b) => ({ key: `a${b.a}`, img: C.icon(C.buff(b.a)?.icon), b }));
      // Les buffs choisis absents : grisés, à leur place (ou en mode placer).
      if (!bar.all) {
        return (bar.items || []).map((a) => shown.find((s) => s.key === `a${a}`) || { key: `a${a}`, img: C.icon(C.buff(a)?.icon), off: true });
      }
      if (editing) while (shown.length < max) shown.push({ key: `p${shown.length}`, img: "", off: true });
      return shown;
    }
    return (bar.items || []).map((g) => ({ key: `g${g}`, img: C.icon(C.skill(g)?.i), g: Number(g) }));
  }

  function draw() {
    const now = Date.now();
    if (!bar) { $icons.innerHTML = ""; return; }
    const s = Math.max(20, Math.min(160, Number(bar.size) || 56));
    $bar.style.setProperty("--s", `${s}px`);
    $bar.style.setProperty("--gap", `${Math.round(s / 9)}px`);
    $bar.classList.toggle("v", bar.dir === "v");
    $bar.classList.toggle("round", bar.shape === "rond");
    $tag.textContent = `♈ ${bar.name || "Barre"} · glisse pour placer`;
    const list = slots(now);
    const sig = list.map((x) => x.key).join(",") + `|${s}|${bar.dir}|${bar.shape}|${editing}`;
    if (sig !== shape) {
      shape = sig;
      $icons.innerHTML = list.map((x) => `<div class="cdIcon" data-k="${x.key}" style="background-image:url('${x.img}')"><div class="sweep"></div><div class="sec"></div><div class="stk"></div></div>`).join("");
      requestAnimationFrame(fit);
    }
    for (const x of list) {
      const el = $icons.querySelector(`[data-k="${x.key}"]`);
      if (!el) continue;
      const sweep = el.firstChild, sec = sweep.nextSibling, stk = sec.nextSibling;
      if (x.g != null) {
        const c = track.cooling(x.g, now);
        if (c) {
          wasCooling.add(x.g);
          const p = Math.max(0, Math.min(1, (c.end - now) / Math.max(1, c.end - c.start)));
          sweep.style.background = `conic-gradient(rgba(10,8,6,.72) ${p * 360}deg, transparent 0)`;
          const left = (c.end - now) / 1000;
          sec.textContent = left >= 10 ? Math.ceil(left) : left.toFixed(1);
        } else {
          if (wasCooling.delete(x.g)) flashUntil.set(x.g, now + 1200);
          sweep.style.background = "";
          sec.textContent = "";
        }
        el.classList.toggle("cool", !!c);
        el.classList.toggle("ready", !c);
        el.classList.toggle("flash", (flashUntil.get(x.g) || 0) > now);
        el.classList.toggle("hide", !c && !!bar.hideReady && !editing);
      } else {
        el.classList.add("buff");
        el.classList.toggle("ghost", !!x.off);
        const b = x.b;
        if (b && b.end) {
          const left = (b.end - now) / 1000;
          sec.textContent = left >= 60 ? `${Math.ceil(left / 60)}m` : left >= 10 ? Math.ceil(left) : left.toFixed(1);
        } else sec.textContent = "";
        stk.textContent = b && b.stacks > 1 ? b.stacks : "";
        el.classList.toggle("given", !!b && !b.mine);
      }
    }
  }

  function fit() {
    const r = $bar.getBoundingClientRect();
    invoke("a2d_cd_fit", { w: Math.ceil(r.width) + 2, h: Math.ceil(r.height) + (editing ? 20 : 2) }).catch(() => {});
  }

  function setEditing(on) {
    editing = !!on;
    document.body.classList.toggle("editing", editing);
    shape = "";
    draw();
  }

  $bar.addEventListener("mousedown", (e) => { if (editing && e.button === 0) invoke("a2d_cd_drag").catch(() => {}); });

  const listen = T?.event?.listen;
  listen?.("a2d-cd", (e) => { const p = e.payload || {}; track.on(p.e, p.d || {}, Number(p.at) || Date.now()); });
  listen?.("a2d-cd-edit", (e) => setEditing(e.payload));
  listen?.("setting-changed", (e) => { if (e.payload?.key === C.KEY) apply({ [C.KEY]: e.payload.value }); });
  invoke("get_settings").then(apply).catch(() => apply({}));
  invoke("a2d_cd_editing").then(setEditing).catch(() => {});
  const readChar = () => invoke("a2d_character").then((c) => track.setCdr(c?.cooldownReduction)).catch(() => {});
  readChar();
  setInterval(readChar, 15_000);
  setInterval(draw, 100);

  // Pour les tests et l'aperçu.
  window._a2dCd = { track, apply, setEditing, draw };
})();
