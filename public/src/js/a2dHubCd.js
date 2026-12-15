// Aion2DpsMeter : la page Recharges de la fenêtre principale. On y fait ses
// barres de sorts et de buffs (a2d-cd.html), une par fenêtre par-dessus le jeu :
// quels sorts, quelle taille, quelle forme, et le mode « placer ».
(function () {
  "use strict";
  const C = window.A2D_CD_CORE;
  const invoke = (cmd, args) => window.__TAURI__?.core?.invoke?.(cmd, args) ?? Promise.reject(new Error("hors Tauri"));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const st = { bars: [], loaded: false, editing: false, cls: null, open: null, q: "" };
  const hub = () => window.A2D_HUB || {};
  const rerender = () => hub().render?.();

  function load() {
    return invoke("get_settings").then((s) => {
      st.bars = C.readBars(s);
      st.cls = st.cls || s?.["dpsMeter.cdClass"] || null;
      st.loaded = true;
      if (!st.open && st.bars[0]) st.open = st.bars[0].id;
    }).catch(() => { st.loaded = true; });
  }
  let saving = Promise.resolve();
  function persist() {
    const value = JSON.stringify(st.bars);
    saving = saving.then(() => invoke("update_settings", { key: C.KEY, value })).then(() => invoke("a2d_cd_sync")).catch(() => {});
  }
  function save() { persist(); rerender(); }
  const bar = (id) => st.bars.find((b) => b.id === id);
  function myClass() {
    const c = hub().char?.();
    return st.cls || C.CLASS_ID[c?.class] || "11";
  }

  const iconImg = (src, size, extra = "") => `<span class="cdI ${extra}" style="width:${size}px;height:${size}px;background-image:url('${src}')"></span>`;

  function preview(b) {
    const s = Math.min(Number(b.size) || 56, 72);
    const list = b.kind === "buffs" && b.all
      ? C.selfBuffs(myClass()).slice(0, Math.min(6, b.max || 12)).map((x) => C.icon(x.icon))
      : (b.items || []).map((k) => C.icon(b.kind === "buffs" ? C.buff(k)?.icon : C.skill(k)?.i));
    if (!list.length) return `<div class="cdEmpty">Choisis ${b.kind === "buffs" ? "des buffs" : "des sorts"} ci-dessous.</div>`;
    return `<div class="cdPrev ${b.dir === "v" ? "v" : ""} ${b.shape === "rond" ? "round" : ""}">${list.map((src, i) => `<span class="cdI" style="width:${s}px;height:${s}px;background-image:url('${src}')">${b.kind !== "buffs" && i === 0 ? `<i class="cdSw"></i><em>12</em>` : ""}</span>`).join("")}</div>`;
  }

  function picker(b) {
    const cls = myClass();
    const q = st.q.trim().toLowerCase();
    if (b.kind === "buffs") {
      const from = b.from || "tous";
      const src = `<div class="cdFrom">${[["tous", "Tous", "les miens et ceux du groupe"], ["moi", "Les miens", "posés par mes sorts"], ["groupe", "Du groupe", "donnés par les autres"]].map(([k, n, s]) => `<button type="button" class="${from === k ? "isOn" : ""}" data-cd-from="${k}" data-cd-bar="${b.id}"><b>${n}</b><small>${s}</small></button>`).join("")}</div>`;
      const all = `${src}<label class="cdChk"><input type="checkbox" data-cd-all="${b.id}" ${b.all ? "checked" : ""}> Tous les buffs sur moi (jusqu'à <input type="number" min="1" max="24" value="${b.max || 12}" data-cd-max="${b.id}">), les plus courts d'abord. <span class="cdLegend"><i></i> anneau vert : donné par un autre</span></label>`;
      const hideRow = `<div class="cdHideRow"><span>Masquer :</span>${[["food", "Nourriture et boissons"], ["scroll", "Parchemins"], ["potion", "Potions"]].map(([k, n]) => `<label class="cdChk"><input type="checkbox" data-cd-hidek="${k}" data-cd-bar="${b.id}" ${C.hides(b, k) ? "checked" : ""}> ${n}</label>`).join("")}</div>`;
      if (b.all) return all + hideRow;
      // Ma classe d'abord, puis les autres : ce que le groupe peut me donner.
      const groups = C.classBuffs().sort((x, y) => (x.cls === cls ? -1 : y.cls === cls ? 1 : 0));
      const pick = (x) => `<button type="button" class="cdPick ${(b.items || []).includes(x.id) ? "isOn" : ""}" data-cd-item="${x.id}" data-cd-bar="${b.id}" title="${esc(x.n)}">${iconImg(C.icon(x.icon), 38)}<small>${esc(x.n)}</small></button>`;
      const html = groups.map((g) => {
        const list = g.list.filter((x) => !q || x.n.toLowerCase().includes(q));
        return list.length ? `<div class="cdClsHead">${g.cls === cls ? "Ma classe · " : ""}${esc(C.CLASS_FR[g.cls] || g.cls)}</div><div class="cdGrid">${list.map(pick).join("")}</div>` : "";
      }).join("");
      return `${all}${html || `<div class="cdEmpty">Aucun buff ne correspond.</div>`}`;
    }
    const skills = (C.DATA.classes[cls]?.skills || []).filter((s) => s.cd >= 1000 && (!q || s.n.toLowerCase().includes(q)));
    skills.sort((x, y) => y.cd - x.cd);
    return `<div class="cdGrid">${skills.map((s) => `<button type="button" class="cdPick ${(b.items || []).includes(s.g) ? "isOn" : ""}" data-cd-item="${s.g}" data-cd-bar="${b.id}" title="${esc(s.n)}">${iconImg(C.icon(s.i), 38)}<small>${esc(s.n)}<br><span>${Math.round(s.cd / 1000)} s</span></small></button>`).join("")}</div>`;
  }

  function barCard(b) {
    const open = st.open === b.id;
    const kind = b.kind === "buffs" ? `<span class="pill teal">buffs</span>` : `<span class="pill gold">sorts</span>`;
    const head = `<div class="cdHead" data-cd-open="${b.id}"><span class="cdName">${esc(b.name)}</span>${kind}<span class="cdMeta">${b.kind === "buffs" && b.all ? ({ moi: "mes buffs", groupe: "buffs du groupe" }[b.from] || "tous les buffs sur moi") : `${(b.items || []).length} icône${(b.items || []).length > 1 ? "s" : ""}`} · ${b.size}px</span><label class="cdSwitch" title="Afficher par-dessus le jeu"><input type="checkbox" data-cd-on="${b.id}" ${b.on ? "checked" : ""}><span></span></label></div>`;
    if (!open) return `<div class="card cdCard">${head}</div>`;
    const ctl = `<div class="cdCtl">
      <label>Nom <input type="text" maxlength="24" value="${esc(b.name)}" data-cd-name="${b.id}"></label>
      <label>Taille <input type="range" min="24" max="128" step="2" value="${b.size}" data-cd-size="${b.id}"><b>${b.size}px</b></label>
      <label>Forme <select data-cd-shape="${b.id}"><option value="carre" ${b.shape !== "rond" ? "selected" : ""}>Carrée</option><option value="rond" ${b.shape === "rond" ? "selected" : ""}>Ronde</option></select></label>
      <label>Sens <select data-cd-dir="${b.id}"><option value="h" ${b.dir !== "v" ? "selected" : ""}>En ligne</option><option value="v" ${b.dir === "v" ? "selected" : ""}>En colonne</option></select></label>
      ${b.kind !== "buffs" ? `<label class="cdChk"><input type="checkbox" data-cd-hide="${b.id}" ${b.hideReady ? "checked" : ""}> Seulement pendant la recharge</label>` : ""}
      <button type="button" class="btn sm" data-cd-del="${b.id}">Supprimer</button>
    </div>`;
    return `<div class="card cdCard isOpen">${head}<div class="body">${ctl}<div class="cdPrevBox">${preview(b)}</div>
      <div class="cdPickHead"><b>${b.kind === "buffs" ? "Buffs à suivre" : `Sorts du ${esc(C.CLASS_FR[myClass()] || "")}`}</b><small>${b.kind === "buffs" && b.all ? "décoche pour choisir les tiens" : "clique pour ajouter ou retirer"}</small>${b.kind === "buffs" && b.all ? "" : `<input type="search" placeholder="Chercher…" value="${esc(st.q)}" id="cdSearch">`}</div>${picker(b)}</div></div>`;
  }

  function page() {
    if (!st.loaded) { load().then(rerender); return hub().page?.("", "Recharges", "Chargement…", "") || ""; }
    const cls = myClass();
    const tools = `<div class="cdTools">
      <button type="button" class="btn gold" data-cd-add="skills">+ Barre de sorts</button>
      <button type="button" class="btn" data-cd-add="buffs">+ Barre de buffs</button>
      <button type="button" class="btn ${st.editing ? "gold" : ""}" data-cd-edit>${st.editing ? "✓ Terminer le placement" : "✥ Placer les barres sur l'écran"}</button>
      <label class="cdClass">Classe <select data-cd-class>${Object.entries(C.CLASS_FR).map(([k, n]) => `<option value="${k}" ${k === cls ? "selected" : ""}>${n}</option>`).join("")}</select></label>
    </div>`;
    const help = st.editing
      ? `<div class="cdHint gold">Mode placement : fais glisser chaque barre (contour doré) où tu veux par-dessus le jeu, puis clique « Terminer ». Ensuite les clics passent à travers.</div>`
      : `<div class="cdHint">Chaque barre est une petite fenêtre transparente au-dessus du jeu. Mets ton burst seul dans une barre en grandes icônes, et tes buffs dans une autre. Les durées partent des tables du jeu avec ta réduction de recharge, puis s'ajustent aux vraies durées au fil des combats.</div>`;
    const list = st.bars.length ? st.bars.map(barCard).join("") : `<div class="card"><div class="body cdEmpty">Pas encore de barre. Commence par « + Barre de sorts » et ajoute ton sort de burst.</div></div>`;
    return hub().page("", "Recharges", "Tes sorts et tes buffs, où tu veux et à la taille que tu veux.", `${tools}${help}<div class="cdList">${list}</div>`);
  }

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-cd-add],[data-cd-edit],[data-cd-item],[data-cd-from],[data-cd-del],[data-cd-open]");
    if (!t || e.target.closest(".cdSwitch")) return;
    const d = t.dataset;
    if (d.cdAdd) {
      if (st.bars.length >= 8) return;
      const b = C.newBar(d.cdAdd, st.bars);
      st.bars.push(b); st.open = b.id; save(); return;
    }
    if ("cdEdit" in d) {
      invoke("a2d_cd_edit", { on: !st.editing }).then((on) => { st.editing = !!on; rerender(); }).catch(() => { st.editing = !st.editing; rerender(); });
      return;
    }
    if (d.cdItem) {
      const b = bar(d.cdBar); if (!b) return;
      const v = Number(d.cdItem);
      b.items = (b.items || []).includes(v) ? b.items.filter((x) => x !== v) : [...(b.items || []), v];
      save(); return;
    }
    if (d.cdFrom) { const b = bar(d.cdBar); if (b) { b.from = d.cdFrom; save(); } return; }
    if (d.cdDel) { st.bars = st.bars.filter((b) => b.id !== d.cdDel); st.open = st.bars[0]?.id || null; save(); return; }
    if (d.cdOpen) { st.open = st.open === d.cdOpen ? null : d.cdOpen; st.q = ""; rerender(); }
  });
  document.addEventListener("change", (e) => {
    const t = e.target, d = t.dataset;
    if (d.cdOn) { const b = bar(d.cdOn); if (b) { b.on = t.checked; save(); } return; }
    if (d.cdSize) { rerender(); return; }
    if (d.cdShape) { const b = bar(d.cdShape); if (b) { b.shape = t.value; save(); } return; }
    if (d.cdDir) { const b = bar(d.cdDir); if (b) { b.dir = t.value; save(); } return; }
    if (d.cdHide) { const b = bar(d.cdHide); if (b) { b.hideReady = t.checked; save(); } return; }
    if (d.cdHidek) { const b = bar(d.cdBar); if (b) { b.hide = { ...(b.hide || {}), [d.cdHidek]: t.checked }; save(); } return; }
    if (d.cdAll) { const b = bar(d.cdAll); if (b) { b.all = t.checked; save(); } return; }
    if (d.cdMax) { const b = bar(d.cdMax); if (b) { b.max = Math.max(1, Math.min(24, Number(t.value) || 12)); save(); } return; }
    if (d.cdName) { const b = bar(d.cdName); if (b) { b.name = t.value.trim().slice(0, 24) || "Barre"; save(); } return; }
    if ("cdClass" in d) { st.cls = t.value; invoke("update_settings", { key: "dpsMeter.cdClass", value: t.value }).catch(() => {}); rerender(); }
  });
  document.addEventListener("input", (e) => {
    const t = e.target, d = t.dataset;
    if (d.cdSize) {
      const b = bar(d.cdSize); if (!b) return;
      b.size = Number(t.value);
      if (t.nextElementSibling) t.nextElementSibling.textContent = `${b.size}px`;
      clearTimeout(st.sizeT); st.sizeT = setTimeout(persist, 120);
    } else if (t.id === "cdSearch") {
      st.q = t.value; rerender();
      const s = document.getElementById("cdSearch"); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
    }
  });

  window.A2D_HUB_CD = { page, state: st };
})();
