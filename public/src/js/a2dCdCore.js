// Aion2DpsMeter : le cœur des barres de recharges (a2dCd.js) et de leur page
// de réglage (a2dHubCd.js) : sorts par classe, icônes, et le suivi des
// recharges et des buffs à partir de ce que le jeu envoie (a2d_cd.rs).
(function (root) {
  "use strict";
  const DATA = root.A2D_CD || { classes: {}, variants: {}, buffs: {}, self: {} };
  const ICONS = root.A2D_CD_ICONS || {};
  const KEY = "dpsMeter.cdBars";
  // Le meter nomme les classes en coréen ; les tables, par un numéro.
  const CLASS_ID = { 검성: "11", 수호성: "12", 살성: "13", 궁성: "14", 마도성: "15", 정령성: "16", 치유성: "17", 호법성: "18", 권성: "19" };
  const CLASS_FR = { 11: "Gladiateur", 12: "Templier", 13: "Assassin", 14: "Rôdeur", 15: "Sorcier", 16: "Spiritualiste", 17: "Clerc", 18: "Aède", 19: "Pugiliste" };
  const BY_GROUP = new Map();
  const PROC = new Map(); // id d'un proc de passif -> son sort
  for (const c of Object.values(DATA.classes)) for (const s of c.skills) {
    BY_GROUP.set(s.g, s);
    for (const p of s.p || []) PROC.set(p, s.g);
  }

  const icon = (key) => ICONS[key] || "";
  const groupOf = (skill) => DATA.variants[skill] ?? skill - (skill % 10000);
  const skill = (g) => BY_GROUP.get(Number(g));
  const buff = (id) => DATA.buffs[id] && { id: Number(id), icon: DATA.buffs[id][0], n: DATA.buffs[id][1] };
  // Les buffs que les sorts d'une classe posent sur soi.
  function selfBuffs(cls) {
    const out = [];
    const seen = new Set();
    for (const [, ids] of DATA.self[cls] || []) for (const id of ids) {
      const b = buff(id);
      if (b && !seen.has(b.n)) { seen.add(b.n); out.push(b); }
    }
    return out;
  }

  // Les buffs d'objets, reconnus à leur icône : nourriture et boissons,
  // parchemins, potions.
  function itemKind(id) {
    const [ic = "", n = ""] = DATA.buffs[id] || [];
    if (/Usable_Scroll|^(Parchemin|Talisman)\b/i.test(ic) || /^(Parchemin|Talisman)\b/i.test(n)) return "scroll";
    if (/Usable_Potion/i.test(ic) || /^(Potion|Sérum|Panacée|Élixir)\b/i.test(n)) return "potion";
    if (/(Food|Drink)/i.test(ic)) return "food";
    return null;
  }
  // Ce qu'une barre cache : nourriture, parchemins et potions par défaut.
  const HIDE_DEFAULT = { food: true, scroll: true, potion: true };
  const hides = (bar, kind) => !!kind && (bar.hide?.[kind] ?? HIDE_DEFAULT[kind]);

  // Les buffs que chaque classe pose (sur soi ou sur le groupe), classe par classe.
  function classBuffs() {
    return Object.keys(DATA.self).map((cls) => ({ cls, list: selfBuffs(cls) })).filter((x) => x.list.length);
  }

  function readBars(settings) {
    try {
      const v = JSON.parse(settings?.[KEY] || "[]");
      return Array.isArray(v) ? v : [];
    } catch { return []; }
  }
  function newBar(kind, bars) {
    let n = 1;
    while (bars.some((b) => b.id === `b${n}`)) n++;
    return { id: `b${n}`, name: kind === "buffs" ? "Buffs" : n === 1 ? "Burst" : `Barre ${n}`, on: true, kind, size: kind === "buffs" ? 40 : 64, shape: "carre", dir: "h", items: [], all: kind === "buffs", from: "tous", hideReady: false, max: 12 };
  }

  // ---- le suivi, pour une barre ----
  const LEARN_KEY = "a2d.cdLearn";
  const LEARN_VER_KEY = "a2d.cdLearnVer";
  function median(a) { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }
  // Les durées apprises valent pour une version des tables : des tables
  // refaites (un patch) repartent de zéro, sinon une recharge changée par le
  // patch garde son ancienne durée plusieurs lancers.
  function tableVersion() {
    let h = 0;
    const text = JSON.stringify(DATA.classes);
    for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
    return String(h >>> 0);
  }
  // La durée retenue : la dernière vue quand les deux dernières s'accordent
  // (à 5 % près : un patch qui la change est suivi dès le 2e lancer), sinon la
  // médiane des 5 dernières (un lancer mal mesuré ne la fausse pas).
  function learnedOf(m) {
    if (!m || !m.length) return 0;
    const [a, b] = m.slice(-2);
    if (m.length >= 2 && Math.abs(a - b) <= 0.05 * b) return b;
    return median(m);
  }
  function Tracker(store) {
    let learned = {};
    try { learned = JSON.parse(store?.getItem(LEARN_KEY) || "{}") || {}; } catch { learned = {}; }
    try {
      const ver = tableVersion();
      if (store?.getItem(LEARN_VER_KEY) !== ver) { learned = {}; store?.setItem(LEARN_KEY, "{}"); store?.setItem(LEARN_VER_KEY, ver); }
    } catch {}
    const cd = new Map(); // groupe -> { start, end }
    const used = new Map(); // groupe -> dernier lancer
    const buffs = new Map(); // instance -> { a, start, end, stacks }
    let cdr = 0;
    let clock = null; // heure du serveur moins heure du PC, en ms
    const save = () => { try { store?.setItem(LEARN_KEY, JSON.stringify(learned)); } catch {} };
    // La durée : apprise, sinon celle des tables (avec la spécialisation qui
    // la change, vc), réduite par la réduction de recharge.
    function cooldownOf(g, id) {
      const m = learnedOf(learned[g]);
      if (m > 0) return m;
      const s = skill(g);
      if (!s) return 0;
      const base = id != null && s.vc && s.vc[id] != null ? s.vc[id] : s.ch && id != null && s.ch[id] ? s.ch[id][1] : s.cd;
      return s.x ? base : base * Math.max(0.3, 1 - cdr / 100);
    }
    const lastUse = new Map(); // id exact -> dernier lancer pris
    function fresh(id, at) {
      const was = lastUse.get(id);
      lastUse.set(id, at);
      return !(was !== undefined && Math.abs(at - was) < 400);
    }
    function on(e, d, at) {
      if (e === "cast") {
        // Depuis le patch du 16/12 : un lancer (02 38) qui nomme le sort avec
        // ses spécialisations (dernier chiffre 0) est son utilisation ; les
        // autres sont ses effets déclenchés. Les sorts à bascule (mantras)
        // relancent chaque seconde : pas une utilisation. Un proc de passif
        // (Drain de sang) lance sa recharge.
        const id = Number(d.skill);
        if (!(id > 0)) return;
        if (PROC.has(id)) { if (fresh(id, at)) on("used", { skill: PROC.get(id), real: id, cast: true }, at); return; }
        if (id % 10 !== 0) return;
        const s = skill(groupOf(id));
        if (!s || s.t || !fresh(id, at)) return;
        on("used", { skill: id, cast: true }, at);
        return;
      }
      if (e === "used") {
        const id = Number(d.skill);
        if (!d.cast && !fresh(id, at)) return; // 01 38 et 02 38 pour un même lancer
        const g = groupOf(id);
        if (!skill(g)) return;
        used.set(g, at);
        if (d.real != null) { const ms = cooldownOf(g); if (ms > 0) cd.set(g, { start: at, end: at + ms }); return; }
        const ms = cooldownOf(g, id);
        if (ms > 0) cd.set(g, { start: at, end: at + ms });
      } else if (e === "cooldowns") {
        const list = Array.isArray(d.skills) ? d.skills : [];
        const full = list.length > 3;
        for (const { group, ms } of list) {
          const g = Number(group);
          const left = Number(ms) || 0;
          if (left <= 0) { cd.delete(g); continue; }
          const was = cd.get(g);
          cd.set(g, { start: was?.start ?? at, end: at + left });
          // La vraie durée : le temps depuis le lancer, plus ce qu'il reste.
          const u = used.get(g);
          if (full && u != null && at - u < 600_000) {
            const real = at - u + left;
            if (real > 300) { learned[g] = [...(learned[g] || []), real].slice(-5); save(); }
          }
        }
      } else if (e === "buff-added" || e === "buff-changed") {
        const inst = Number(d.instance);
        const len = Number(d.length);
        const end = Number(d.end);
        const timed = len > 0 && len < 86_400_000;
        // La fin est à l'heure du serveur, pas du PC : l'écart se mesure sur
        // un buff qui vient d'être posé (il commence maintenant : fin - durée).
        if (e === "buff-added" && !d.listed && timed && end > 0) clock = end - len - at;
        let until = null;
        if (timed) until = end > 0 && clock != null ? end - clock : at + len;
        // Une fin hors de toute vraisemblance : la durée seule.
        if (until != null && (until > at + len + 5000 || until < at - 5000)) until = at + len;
        const was = buffs.get(inst);
        // Posé par soi, ou par un autre (le groupe, une zone, un objet).
        const mine = e === "buff-added" ? d.caster == null || Number(d.caster) === Number(d.entity) : was ? was.mine : true;
        buffs.set(inst, { a: Number(d.abnormal), start: until ? until - len : at, end: until, len: timed ? len : 0, mine });
      } else if (e === "buff-removed") {
        for (const i of Array.isArray(d.instances) ? d.instances : [d.instance]) buffs.delete(Number(i));
      } else if (e === "buff-list") {
        // Chargement d'une carte : la liste entière remplace tout.
        buffs.clear();
        for (const x of Array.isArray(d.list) ? d.list : []) on("buff-added", { ...x, listed: true }, at);
      }
    }
    return {
      on,
      setCdr(v) { cdr = Number(v) || 0; },
      cooldownOf,
      cooling(g, now) { const c = cd.get(Number(g)); return c && c.end > now ? c : null; },
      // Les buffs sur soi, un par id (le plus long gagne), avec leurs charges.
      activeBuffs(now) {
        const by = new Map();
        for (const [k, b] of buffs) {
          if ((b.end && b.end <= now) || (b.len && now > b.start + b.len + 2000)) { buffs.delete(k); continue; }
          const was = by.get(b.a);
          if (!was) by.set(b.a, { ...b, stacks: 1 });
          else { was.stacks++; if (!b.mine) was.mine = false; if ((b.end || Infinity) > (was.end || Infinity)) { was.end = b.end; was.len = b.len; } }
        }
        return [...by.values()];
      },
      learned: () => learned,
    };
  }

  root.A2D_CD_CORE = { DATA, KEY, CLASS_ID, CLASS_FR, icon, groupOf, skill, buff, selfBuffs, classBuffs, itemKind, hides, readBars, newBar, Tracker };
})(typeof window !== "undefined" ? window : globalThis);
