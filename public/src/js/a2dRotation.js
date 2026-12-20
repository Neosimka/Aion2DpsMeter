// Aion2DpsMeter : la rotation d'un joueur dans les détails d'un combat. Ses
// sorts dans l'ordre où il les a lancés, et les buffs qu'il gagne entre deux,
// sur la même frise que le reste (details.js : section « Rotation »).
//
// Un lancer : les coups d'un même sort à moins de CAST_GAP ms l'un de l'autre
// sont un seul lancer (multi-coups, canalisés). Les dégâts sur la durée ne sont
// pas des lancers. Une pause de plus de PAUSE_MS ouvre une nouvelle ligne.
(function () {
  "use strict";
  const CAST_GAP = 900;
  const PAUSE_MS = 5000;
  const MAX_CASTS = 400;

  // ---- calcul (testé dans tests/rotation.test.mjs) ----
  function castsOf(skills, playerId) {
    const out = [];
    for (const s of Array.isArray(skills) ? skills : []) {
      if (!s || s.isDot) continue;
      if (playerId != null && Number(s.actorId) !== Number(playerId)) continue;
      const ts = (Array.isArray(s.hitTimestamps) ? s.hitTimestamps : []).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
      let last = -Infinity;
      for (const t of ts) {
        if (t - last > CAST_GAP) out.push({ ts: t, code: s.code, name: String(s.name ?? ""), job: s.job || "", hits: 1, skill: s });
        else if (out.length) out[out.length - 1].hits++;
        last = t;
      }
    }
    return out.sort((a, b) => a.ts - b.ts);
  }

  const parseSegs = (segs) => {
    if (typeof segs !== "string" || !segs) return [];
    return segs.split(";").map((p) => p.split(",").map(Number)).filter((f) => f.length === 4 && f.every(Number.isFinite)).map(([start, end, stacks]) => ({ start, end, stacks }));
  };

  // Les buffs gagnés par le joueur : le début de chaque application (une
  // application qui continue sur la suivante, par un changement de charges,
  // n'est comptée qu'une fois). Les passifs et ceux d'avant le combat, non.
  function buffGainsOf(tracks, playerId, { mineOnly = false } = {}) {
    const out = [];
    for (const t of Array.isArray(tracks) ? tracks : []) {
      if (!t || t.passive || t.summon || Number(t.on) !== Number(playerId)) continue;
      if (mineOnly && Number(t.by) !== Number(playerId)) continue;
      let prevEnd = -Infinity;
      for (const seg of parseSegs(t.segs)) {
        if (seg.start > prevEnd + 50 && seg.start >= 0) out.push({ ts: seg.start, id: t.id, skill: t.skill || 0, by: t.by, end: seg.end, mine: Number(t.by) === Number(playerId) });
        prevEnd = seg.end;
      }
    }
    return out.sort((a, b) => a.ts - b.ts);
  }

  // v2 : les buffs suivis. Les plus présents sur le joueur pendant le combat
  // (au moins 3 s, pas les passifs), au plus `max`, avec leurs fenêtres.
  function trackedBuffs(tracks, playerId, { mineOnly = false, max = 4 } = {}) {
    const by = new Map();
    for (const t of Array.isArray(tracks) ? tracks : []) {
      if (!t || t.passive || t.summon || Number(t.on) !== Number(playerId)) continue;
      const mine = Number(t.by) === Number(playerId);
      if (mineOnly && !mine) continue;
      const segs = parseSegs(t.segs).map((x) => ({ start: Math.max(0, x.start), end: x.end })).filter((x) => x.end > x.start);
      const up = segs.reduce((n, x) => n + (x.end - x.start), 0);
      if (up < 3000) continue;
      const k = String(t.id);
      const cur = by.get(k) || { id: t.id, skill: t.skill || 0, by: t.by, mine, up: 0, segs: [] };
      cur.up += up; cur.segs.push(...segs);
      by.set(k, cur);
    }
    return [...by.values()].sort((a, b) => b.up - a.up).slice(0, max);
  }
  const activeAt = (buff, ts) => buff.segs.some((x) => x.start <= ts && ts < x.end);

  // La suite à afficher : lancers et buffs mêlés, coupée en lignes aux pauses.
  function sequence(casts, gains) {
    const all = [...casts.slice(0, MAX_CASTS).map((c) => ({ ...c, kind: "cast" })), ...gains.map((g) => ({ ...g, kind: "buff" }))].sort((a, b) => a.ts - b.ts || (a.kind === "buff" ? -1 : 1));
    const rows = [];
    let row = null;
    let lastCast = null;
    for (const e of all) {
      if (!row || (e.kind === "cast" && lastCast != null && e.ts - lastCast > PAUSE_MS)) {
        row = { from: e.ts, pause: row && lastCast != null ? e.ts - lastCast : 0, items: [] };
        rows.push(row);
      }
      row.items.push(e);
      if (e.kind === "cast") lastCast = e.ts;
    }
    return rows;
  }

  function summary(casts, durationMs) {
    const by = new Map();
    for (const c of casts) {
      const k = c.name || String(c.code);
      const v = by.get(k) || { name: k, code: c.code, job: c.job, skill: c.skill, n: 0 };
      v.n++;
      by.set(k, v);
    }
    const min = Math.max(1 / 60, (Number(durationMs) || 0) / 60000);
    return { total: casts.length, cpm: Math.round((casts.length / min) * 10) / 10, top: [...by.values()].sort((a, b) => b.n - a.n).slice(0, 6) };
  }

  const fmt = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };

  const api = { castsOf, buffGainsOf, trackedBuffs, activeAt, sequence, summary, fmt, CAST_GAP, PAUSE_MS };
  if (typeof module !== "undefined") module.exports = api;
  if (typeof window === "undefined") return;

  // ---- affichage ----
  function createRotation({ root, describeActor = () => null }) {
    const body = root?.querySelector?.(".rotationBody");
    if (!body) return null;
    const i18n = window.i18n;
    const t = (k, f) => i18n?.t?.(k, f) ?? f;
    const opts = { buffs: "mine" };
    try { const v = localStorage.getItem("dpsMeter.rotationBuffs"); if (["all", "mine", "none"].includes(v)) opts.buffs = v; } catch {}
    let data = { skills: [], tracks: [], playerId: null, durationMs: 0 };
    let names = null, icons = null, pending = false;

    const loadBuffData = () => {
      if (pending || (names && icons)) return;
      pending = true;
      const n = i18n?.loadAbnormalNames ? i18n.loadAbnormalNames().catch(() => null) : Promise.resolve(null);
      const ic = fetch(new URL("./data/abnormals.json", document.baseURI).toString()).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      Promise.all([n, ic]).then(([nn, table]) => {
        names = nn?.names || {};
        icons = {};
        for (const [id, v] of Object.entries(table?.abnormals || {})) if (v?.icon) icons[id] = v.icon;
      }).finally(() => { pending = false; render(); });
    };
    const buffName = (g) => (names && names[String(g.id)]) || (g.skill ? i18n?.getSkillName?.(g.skill, "") : "") || `#${g.id}`;

    const skillImg = (c, size) => {
      const img = document.createElement("img");
      img.className = "rotIcon";
      img.width = size; img.height = size; img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.addEventListener("error", () => window.skillIcons?.handleImgError?.(img));
      window.skillIcons?.applyIconToImage?.(img, { ...(c.skill || {}), code: c.code, job: c.job });
      return img;
    };
    const buffImg = (g) => {
      const cands = window.skillIcons?.getAbnormalIconCandidates?.(icons?.[String(g.id)] || "", g.skill) || [];
      const img = document.createElement("img");
      img.className = "rotBuffIcon"; img.alt = ""; img.referrerPolicy = "no-referrer";
      if (cands.length) { img.addEventListener("error", () => window.skillIcons?.handleImgError?.(img)); window.skillIcons.applyIconToImage(img, { candidates: cands }); }
      return img;
    };

    // v2 (plus lisible) : une rangée d'icônes par phase, sans texte ; les
    // buffs suivis en fins traits de couleur sous chaque lancer fait pendant
    // qu'ils étaient actifs, avec leur légende en haut. Le détail au survol.
    const COLORS = ["#e3bd62", "#46c29b", "#d36b8f", "#6fa8ff"];
    function render() {
      body.textContent = "";
      const pid = data.playerId;
      const casts = castsOf(data.skills, pid);
      const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
      const head = el("div", "rotHead");
      const who = pid != null ? describeActor(pid) : null;
      const name = el("span", "rotWho", who ? who.name : t("details.rotation.pick", "Choisis un joueur dans la liste pour voir sa rotation."));
      if (who?.color) name.style.color = who.color;
      head.append(name);
      if (casts.length) {
        const sm = summary(casts, data.durationMs);
        head.append(el("span", "rotSum", `${sm.total} ${t("details.rotation.casts", "lancers")} · ${sm.cpm}/min`));
      }
      body.append(head);
      if (pid == null || !casts.length) {
        if (pid != null) body.append(el("p", "rotEmpty", t("details.rotation.none", "Aucun lancer relevé pour ce joueur sur cette cible.")));
        return;
      }
      const buffs = opts.buffs === "none" ? [] : trackedBuffs(data.tracks, pid, { mineOnly: opts.buffs === "mine" });
      if (buffs.length) loadBuffData();
      // Légende des buffs suivis, et le choix (les miens / tous / aucun).
      const legend = el("div", "rotLegend");
      buffs.forEach((b, i) => {
        const chip = el("span", "rotKey");
        chip.style.setProperty("--k", COLORS[i]);
        chip.append(el("i"), buffImg(b), el("span", null, buffName(b)));
        const by = !b.mine && b.by ? describeActor(b.by) : null;
        chip.title = `${buffName(b)} · ${Math.round(b.up / 1000)} s${by ? ` · ${by.name}` : ""}`;
        legend.append(chip);
      });
      const seg = el("span", "rotSeg");
      for (const [k, label] of [["mine", t("details.rotation.buffsMine", "Mes buffs")], ["all", t("details.rotation.buffsAll", "Tous")], ["none", t("details.rotation.buffsNone", "Aucun")]]) {
        const b = el("button", opts.buffs === k ? "isOn" : "", label);
        b.type = "button";
        b.addEventListener("click", () => { opts.buffs = k; try { localStorage.setItem("dpsMeter.rotationBuffs", k); } catch {} render(); });
        seg.append(b);
      }
      legend.append(seg);
      body.append(legend);
      // Les phases.
      for (const row of sequence(casts, [])) {
        if (row.pause) body.append(el("div", "rotPause", `${t("details.rotation.pause", "pause")} ${Math.round(row.pause / 1000)} s`));
        const line = el("div", "rotRow");
        line.append(el("span", "rotWhen", fmt(row.from)));
        const seq = el("div", "rotSeq");
        for (const c of row.items) {
          const cell = el("span", "rotCast");
          const on = buffs.map((b, i) => (activeAt(b, c.ts) ? i : -1)).filter((i) => i >= 0);
          cell.title = `${c.name} · ${fmt(c.ts)}${c.hits > 1 ? ` · ${c.hits} ${t("details.rotation.hits", "coups")}` : ""}${on.length ? "\n" + on.map((i) => "▸ " + buffName(buffs[i])).join("\n") : ""}`;
          cell.append(skillImg(c, 30));
          if (buffs.length) {
            const bars = el("span", "rotBars");
            buffs.forEach((b, i) => { const x = el("i"); if (on.includes(i)) x.style.background = COLORS[i]; bars.append(x); });
            cell.append(bars);
          }
          seq.append(cell);
        }
        line.append(seq);
        body.append(line);
      }
    }

    return {
      setSkills(skills, durationMs) { data.skills = Array.isArray(skills) ? skills : []; if (durationMs) data.durationMs = durationMs; render(); },
      setBuffs({ tracks, playerId, durationMs }) { data.tracks = Array.isArray(tracks) ? tracks : []; data.playerId = playerId ?? null; if (durationMs) data.durationMs = durationMs; render(); },
      render,
    };
  }
  window.createRotation = createRotation;
  window.a2dRotation = api;
})();
