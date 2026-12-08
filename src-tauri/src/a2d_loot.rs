//! Aion2DpsMeter : onglet Butin. Pendant un timer lancé par le joueur, le
//! meter compte ce que rapportent les monstres qu'il tue : les monstres
//! eux-mêmes (mort d'une cible qu'il a frappée), le kinah et les objets
//! ramassés sur eux, et les Points Abyssaux gagnés.
//!
//! Le jeu dit pourquoi un objet entre dans le sac. Chaque changement du sac
//! arrive en `1b 56` (ItemModificationList), une liste de :
//!
//! ```text
//! <count varint> puis count x :
//!   <type u8: 0 ajout, 1 mise à jour, 2 retrait> <flags u8>
//!   <instance u64> <item u32> <quantité u64> <conteneur u8> <case u32>
//!   <verrouillé u8> <fabricant: longueur varint + UTF-8> <expiration u64>
//!   [si flags & 1 : le détail d'un équipement]
//!   <raison d'ajout u8> <raison de retrait u8> <raison de mise à jour u8>
//! ```
//!
//! Le kinah est un objet comme les autres (930100031, la quantité est le
//! kinah en poche). Lu le 2026-10-23 (capture de Nullception) : kinah 30151
//! puis 30359 avec la raison d'ajout 11 (gain en combat), en même temps que
//! le compteur `a6 ff` passait de 7443 à 7651 ; deux objets ramassés, ajoutés
//! avec la raison 5 (butin ramassé). Raisons d'après le schéma du protocole
//! de Questlog : 5 butin ramassé, 11 et 12 gains en combat, 43 butin de
//! groupe, 77 distribution aux dés, 82 monstre tué ; une quête est 24, une
//! vente au marchand 20, le courtier 28 à 30, un échange 45.

use std::collections::VecDeque;
use std::sync::Mutex;

use serde::Serialize;

const MAX_EVENTS: usize = 20_000;

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum LootEvent {
    /// Un monstre que tu as frappé vient de mourir.
    Kill { at: i64, code: i32 },
    /// Kinah gagné sur un monstre.
    Kinah { at: i64, gain: u64 },
    /// Points Abyssaux gagnés.
    Abyss { at: i64, gain: u64 },
    /// Un objet ramassé sur un monstre (ou gagné aux dés).
    #[serde(rename_all = "camelCase")]
    Item { at: i64, item_id: u32, count: u64 },
}

impl LootEvent {
    fn at(&self) -> i64 {
        match self {
            Self::Kill { at, .. } | Self::Kinah { at, .. } | Self::Abyss { at, .. } | Self::Item { at, .. } => *at,
        }
    }
}

/// Le kinah, objet du sac : 930100031 (capture de Nullception, 2026-10-23)
/// et 930100001 (le sac de Renaud, 2026-12-04 : 26121 en 2 min de farm).
pub const KINAH_ITEM: u32 = 930_100_031;
const KINAH_ITEMS: [u32; 2] = [930_100_001, KINAH_ITEM];
/// Raisons d'ajout d'un objet qui viennent d'un monstre.
const FARM_REASONS: [u8; 6] = [5, 11, 12, 43, 77, 82];
/// En plus, dans un donjon ou un raid : les récompenses de l'instance
/// (schéma de Questlog) : coffre ouvert 31, coffre ouvert tout seul 35,
/// récompense de PNJ 55, cube de monstre 56, défi de boss 57, récompense de
/// donjon 58, donjons d'éveil 74 et de suppression 75, boîte de kinah 76.
const DUNGEON_REASONS: [u8; 9] = [31, 35, 55, 56, 57, 58, 74, 75, 76];
/// Dans une instance, tout gain compte sauf ce qui ne vient clairement pas du
/// donjon : sac et entrepôt (6, 13 à 17, 32, 53), marchand, courrier, quêtes,
/// courtier et échanges (19 à 30, 45 à 48), équipement (59), succès, guilde,
/// passe de combat, abonnement, classement, événements (2, 7, 8, 33, 66, 72, 73, 79).
/// Le coffre de fin qu'on ouvre sur place est un objet du décor (49) : il compte.
const RUN_EXCLUDED: [u8; 34] = [
    2, 6, 7, 8, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 32, 33, 45, 46, 47, 48, 53, 59,
    66, 72, 73, 79, 3,
];

struct Log {
    events: VecDeque<LootEvent>,
    abyss_total: Option<u64>,
    /// Quantité connue de chaque pile du sac (par instance).
    stacks: std::collections::BTreeMap<u64, u64>,
    /// Le sac entier a été lu (`11 56`, envoyé à l'entrée du personnage) :
    /// sans lui, le premier gain sur une pile déjà là (kinah, objets
    /// empilés) ne peut pas être calculé.
    bag_seen: bool,
}

static LOG: Mutex<Log> = Mutex::new(Log { events: VecDeque::new(), abyss_total: None, stacks: std::collections::BTreeMap::new(), bag_seen: false });

fn push(e: LootEvent) {
    if let Ok(mut log) = LOG.lock() {
        log.events.push_back(e);
        while log.events.len() > MAX_EVENTS {
            log.events.pop_front();
        }
    }
}

pub fn kill(code: i32, at: i64) {
    push(LootEvent::Kill { at, code });
    with_run(|run| {
        run.kills += 1;
        if FINAL_BOSSES.contains(&code) && !run.bosses.contains(&code) {
            run.bosses.push(code);
        }
    });
}

/// Une pile du sac, comme le jeu l'envoie.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ItemChange {
    pub kind: u8,
    pub instance: u64,
    pub item: u32,
    pub count: u64,
    pub increase: u8,
}

struct Reader<'a> {
    b: &'a [u8],
    p: usize,
}

impl Reader<'_> {
    fn take(&mut self, n: usize) -> Option<&[u8]> {
        let s = self.b.get(self.p..self.p.checked_add(n)?)?;
        self.p += n;
        Some(s)
    }
    fn u8(&mut self) -> Option<u8> {
        self.take(1).map(|s| s[0])
    }
    fn u32(&mut self) -> Option<u32> {
        self.take(4).map(|s| u32::from_le_bytes(s.try_into().unwrap_or_default()))
    }
    fn u64(&mut self) -> Option<u64> {
        self.take(8).map(|s| u64::from_le_bytes(s.try_into().unwrap_or_default()))
    }
    fn varint(&mut self) -> Option<u32> {
        let mut v: u32 = 0;
        for shift in (0..35).step_by(7) {
            let x = self.u8()?;
            v |= u32::from(x & 0x7f) << shift;
            if x & 0x80 == 0 {
                return Some(v);
            }
        }
        None
    }
    /// Une liste de `n` éléments de `size` octets.
    fn skip_list(&mut self, size: usize) -> Option<()> {
        let n = self.varint()? as usize;
        if n > 64 {
            return None;
        }
        self.take(n * size).map(|_| ())
    }
    /// Une pile (Si de Questlog, sans le booléen d'expiration fixe absent du
    /// jeu actuel).
    fn stack(&mut self) -> Option<(u8, u64, u32, u64)> {
        let flags = self.u8()?;
        let instance = self.u64()?;
        let item = self.u32()?;
        let count = self.u64()?;
        let _container = self.u8()?;
        let _slot = self.u32()?;
        let _locked = self.u8()?;
        let maker = self.varint()? as usize;
        if maker > 64 {
            return None;
        }
        self.take(maker)?;
        let _expire = self.u64()?;
        if flags & 1 != 0 {
            // Le détail d'un équipement : enchantement, niveau, pierres, stats.
            self.take(1 + 4 + 4 + 1 + 4 + 4 + 1 + 1)?;
            self.skip_list(7)?;
            self.take(8 + 1)?;
            self.skip_list(4)?;
            for size in [6, 6, 6, 5, 5, 6, 5] {
                self.skip_list(size)?;
            }
            self.take(1)?;
        }
        Some((flags, instance, item, count))
    }
}

/// Un `1b 56` : les piles du sac qui changent, avec la raison d'ajout.
pub fn parse_item_changes(packet: &[u8]) -> Option<Vec<ItemChange>> {
    let li = crate::capture::stream_processor::read_varint(packet, 0);
    if li.length <= 0 {
        return None;
    }
    let start = li.length as usize;
    if packet.get(start..start + 2)? != [0x1b, 0x56] {
        return None;
    }
    let mut r = Reader { b: packet, p: start + 2 };
    let n = r.varint()? as usize;
    if n == 0 || n > 200 {
        return None;
    }
    let mut out = Vec::with_capacity(n);
    for _ in 0..n {
        let kind = r.u8()?;
        let (_, instance, item, count) = r.stack()?;
        let increase = r.u8()?;
        let _decrease = r.u8()?;
        let _update = r.u8()?;
        if kind > 2 || increase > 120 || count > 1_000_000_000_000 {
            return None;
        }
        out.push(ItemChange { kind, instance, item, count, increase });
    }
    (r.p == packet.len()).then_some(out)
}

/// Les changements du sac : le kinah et les objets venus d'un monstre.
pub fn item_changes(changes: &[ItemChange], at: i64) {
    let mut gains = Vec::new();
    let mut run_only = Vec::new();
    let in_run = RUNS.lock().is_ok_and(|r| r.current.is_some());
    if let Ok(mut log) = LOG.lock() {
        for c in changes {
            let before = log.stacks.get(&c.instance).copied();
            if c.kind == 2 {
                log.stacks.remove(&c.instance);
                continue;
            }
            log.stacks.insert(c.instance, c.count);
            let gain = match (c.kind, before) {
                (0, _) => c.count,
                (_, Some(b)) if c.count > b => c.count - b,
                _ => 0,
            };
            if in_run && before.is_none() && c.kind == 1 {
                tracing::info!("Butin d'instance : objet {} sans quantité de départ connue (raison {})", c.item, c.increase);
            }
            if gain == 0 {
                continue;
            }
            if !FARM_REASONS.contains(&c.increase) {
                if in_run {
                    tracing::info!("Butin d'instance : objet {} +{gain}, raison {}", c.item, c.increase);
                    if DUNGEON_REASONS.contains(&c.increase) || !RUN_EXCLUDED.contains(&c.increase) {
                        run_only.push((c.item, gain));
                    }
                }
                continue;
            }
            gains.push(if KINAH_ITEMS.contains(&c.item) {
                LootEvent::Kinah { at, gain }
            } else {
                LootEvent::Item { at, item_id: c.item, count: gain }
            });
        }
    }
    for (item, gain) in run_only {
        with_run(|run| {
            if KINAH_ITEMS.contains(&item) {
                run.kinah += gain;
            } else {
                *run.items.entry(item).or_default() += gain;
            }
        });
    }
    for g in gains {
        with_run(|run| match &g {
            LootEvent::Kinah { gain, .. } => run.kinah += gain,
            LootEvent::Item { item_id, count, .. } => *run.items.entry(*item_id).or_default() += count,
            _ => {}
        });
        push(g);
    }
}

/// Le sac entier (à la connexion, `11 56`) : la quantité de chaque pile, pour
/// les gains qui suivront.
pub fn parse_inventory(packet: &[u8]) -> Option<Vec<(u64, u64)>> {
    let li = crate::capture::stream_processor::read_varint(packet, 0);
    if li.length <= 0 {
        return None;
    }
    let start = li.length as usize;
    if packet.get(start..start + 2)? != [0x11, 0x56] {
        return None;
    }
    let mut r = Reader { b: packet, p: start + 2 };
    let _result = r.take(2)?;
    let n = r.varint()? as usize;
    if n > 2000 {
        return None;
    }
    let mut out = Vec::with_capacity(n);
    for _ in 0..n {
        let (_, instance, _, count) = r.stack()?;
        out.push((instance, count));
    }
    Some(out)
}

pub fn inventory(stacks: &[(u64, u64)]) {
    tracing::info!("Butin : sac lu ({} piles)", stacks.len());
    if let Ok(mut log) = LOG.lock() {
        log.bag_seen = true;
        for &(instance, count) in stacks {
            log.stacks.insert(instance, count);
        }
    }
}

/// Un nouveau total de Points Abyssaux : le gain depuis le précédent.
pub fn abyss_total(total: u64, at: i64) {
    let before = LOG.lock().ok().and_then(|mut log| log.abyss_total.replace(total));
    if let Some(before) = before {
        if total > before && total - before <= 200_000 {
            push(LootEvent::Abyss { at, gain: total - before });
        }
    }
}

/// Les gains depuis `since` (unix ms).
pub fn since(since: i64) -> Vec<LootEvent> {
    LOG.lock().map(|log| log.events.iter().filter(|e| e.at() >= since).cloned().collect()).unwrap_or_default()
}

pub fn bag_seen() -> bool {
    LOG.lock().is_ok_and(|l| l.bag_seen)
}

/// Le journal depuis `since`, avec le nom de chaque monstre.
#[cfg(feature = "desktop")]
#[tauri::command]
pub fn a2d_loot_since(app: tauri::AppHandle, since: i64) -> serde_json::Value {
    use tauri::Manager;
    let state = app.try_state::<crate::app::AppState>();
    let events: Vec<serde_json::Value> = self::since(since)
        .into_iter()
        .map(|e| {
            let mut v = serde_json::to_value(&e).unwrap_or_default();
            if let (LootEvent::Kill { code, .. }, Some(state)) = (&e, state.as_ref()) {
                v["name"] = serde_json::Value::String(state.npc_lookup.get_npc_name(*code));
            }
            v
        })
        .collect();
    serde_json::json!({ "now": crate::clock::now_ms(), "events": events, "bagSeen": bag_seen() })
}

/// Les tests de ce module partagent le journal : un à la fois.
#[cfg(test)]
static TEST_LOCK: Mutex<()> = Mutex::new(());

#[cfg(test)]
fn runs_current_kinah() -> u64 {
    RUNS.lock().unwrap().current.as_ref().map_or(0, |r| r.kinah)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(s: &str) -> Vec<u8> {
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    }

    /// Une pile `1b 56` : type, instance, objet, quantité, raisons.
    fn change(kind: u8, instance: u64, item: u32, count: u64, increase: u8, decrease: u8) -> Vec<u8> {
        let mut b = vec![kind, 0];
        b.extend(instance.to_le_bytes());
        b.extend(item.to_le_bytes());
        b.extend(count.to_le_bytes());
        b.extend([1, 0x27, 0, 0, 0, 0, 0]);
        b.extend(0u64.to_le_bytes());
        b.extend([increase, decrease, 0]);
        b
    }
    fn packet(changes: &[Vec<u8>]) -> Vec<u8> {
        let mut body = vec![0x1b, 0x56, changes.len() as u8];
        for c in changes {
            body.extend(c);
        }
        let mut p = vec![(body.len() + 1) as u8];
        p.extend(body);
        p
    }

    #[test]
    fn un_paquet_reel_du_jeu() {
        // 2026-11-22, raid : une potion utilisée en combat (raison de retrait 22).
        let p = hex("2c1b5601010016c2140000d4000021f4cb1faf5b000000000000012700000000000000000000000000001600");
        let got = parse_item_changes(&p).unwrap();
        assert_eq!(got, vec![ItemChange { kind: 1, instance: 0xd400_0014_c216, item: 533_460_001, count: 23_471, increase: 0 }]);
    }

    #[test]
    fn seul_le_butin_des_monstres_compte() {
        let _one = TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let t0 = 9_100_000_000_000;
        inventory(&[(7, 30_151), (8, 10)]);
        // Kinah sur un monstre (11), objet ramassé (5), une quête (24), une vente (20).
        item_changes(&parse_item_changes(&packet(&[change(1, 7, KINAH_ITEM, 30_359, 11, 0)])).unwrap(), t0);
        item_changes(&parse_item_changes(&packet(&[change(0, 9, 534_660_134, 2, 5, 0)])).unwrap(), t0 + 1);
        item_changes(&parse_item_changes(&packet(&[change(1, 7, KINAH_ITEM, 40_359, 24, 0)])).unwrap(), t0 + 2);
        item_changes(&parse_item_changes(&packet(&[change(1, 7, KINAH_ITEM, 45_000, 20, 0)])).unwrap(), t0 + 3);
        item_changes(&parse_item_changes(&packet(&[change(1, 8, 111, 12, 24, 0)])).unwrap(), t0 + 4);
        let got: Vec<String> = since(t0).iter().filter(|e| e.at() < t0 + 1000).map(|e| format!("{e:?}")).collect();
        assert_eq!(got, vec![
            format!("{:?}", LootEvent::Kinah { at: t0, gain: 208 }),
            format!("{:?}", LootEvent::Item { at: t0 + 1, item_id: 534_660_134, count: 2 }),
        ]);
    }

    #[test]
    fn gains_de_points_abyssaux() {
        let _one = TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let t0 = 9_000_000_000_000;
        abyss_total(1_000, t0 + 3);
        abyss_total(1_913, t0 + 4);
        abyss_total(1_913, t0 + 5);
        let got: Vec<String> = since(t0).iter().filter(|e| matches!(e, LootEvent::Abyss { .. })).map(|e| format!("{e:?}")).collect();
        assert_eq!(got, vec![format!("{:?}", LootEvent::Abyss { at: t0 + 4, gain: 913 })]);
    }
}

// ===== Noms des objets (aion2.gg, avec leur accord, 2026-12-04) =====
//
// Le jeu n'envoie que le numéro d'un objet. Son nom français vient de sa
// fiche sur aion2.gg (`/fr/database/items/<numéro>`, dont le titre est
// « <nom> — Objet d'Aion 2 | Aion2.gg »), demandée une seule fois par objet
// et gardée ensuite dans les réglages du meter.

/// Le nom tiré du titre d'une fiche d'aion2.gg.
pub fn item_name_from_page(html: &str) -> Option<String> {
    let start = html.find("<title>")? + "<title>".len();
    let end = start + html[start..].find("</title>")?;
    let title = html[start..end].trim();
    let name = title.split(" — ").next()?.trim();
    let name = name
        .replace("&#x27;", "'")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&quot;", "\"")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&");
    (!name.is_empty() && name.len() <= 120 && !name.contains("Aion2.gg")).then_some(name)
}

#[cfg(feature = "desktop")]
fn name_key(id: u32) -> String {
    format!("dpsMeter.itemName.{id}")
}

/// L'icône de la fiche : l'image dont le texte alternatif est le nom de
/// l'objet, hébergée chez aion2.gg (ufs.sh).
pub fn item_icon_from_page(html: &str, name: &str) -> Option<String> {
    let mut rest = html;
    while let Some(i) = rest.find("<img") {
        rest = &rest[i + 4..];
        let tag = &rest[..rest.find('>')?];
        let attr = |key: &str| -> Option<String> {
            let k = format!("{key}=\"");
            let at = tag.find(&k)? + k.len();
            Some(tag[at..at + tag[at..].find('"')?].replace("&amp;", "&").replace("&#x27;", "'").replace("&#39;", "'"))
        };
        let (Some(src), Some(alt)) = (attr("src"), attr("alt")) else { continue };
        let host_ok = src.strip_prefix("https://").and_then(|r| r.split('/').next()).is_some_and(|h| h.ends_with(".ufs.sh"));
        if alt.trim() == name && host_ok {
            return Some(src);
        }
    }
    None
}

static ICON_DIR: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();

pub fn init(app_data_dir: &std::path::Path) {
    let _ = ICON_DIR.set(app_data_dir.join("item-icons"));
}

fn base64(bytes: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = (u32::from(c[0]) << 16) | (u32::from(*c.get(1).unwrap_or(&0)) << 8) | u32::from(*c.get(2).unwrap_or(&0));
        for i in 0..4 {
            if i <= c.len() {
                out.push(T[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

/// L'icône gardée sur le PC, en `data:` (le meter n'affiche pas d'images
/// d'autres sites).
fn cached_icon(id: u32) -> Option<String> {
    let dir = ICON_DIR.get()?;
    for (ext, mime) in [("webp", "image/webp"), ("png", "image/png"), ("jpg", "image/jpeg")] {
        if let Ok(bytes) = std::fs::read(dir.join(format!("{id}.{ext}"))) {
            return Some(format!("data:{mime};base64,{}", base64(&bytes)));
        }
    }
    None
}

/// Le nom français d'un objet et son icône : gardés, sinon demandés à aion2.gg.
#[cfg(all(feature = "desktop", feature = "online"))]
#[tauri::command]
pub async fn a2d_item_name(app: tauri::AppHandle, id: u32) -> Result<Option<serde_json::Value>, String> {
    use tauri::Manager;
    if !(100_000_000..1_000_000_000).contains(&id) {
        return Ok(None);
    }
    let state = app.try_state::<crate::app::AppState>().ok_or("no app state")?;
    let icon_key = format!("dpsMeter.itemIcon.{id}");
    let known = |state: &crate::app::AppState| {
        let name = state.settings.get(&name_key(id)).filter(|n| !n.is_empty())?;
        let icon = cached_icon(id);
        // Sans icône gardée, la fiche est relue une fois (pour les noms déjà
        // connus avant les icônes), puis plus jamais.
        (icon.is_some() || state.settings.get(&icon_key).is_some()).then(|| serde_json::json!({ "name": name, "icon": icon }))
    };
    if let Some(v) = known(&state) {
        return Ok(Some(v));
    }
    // Une demande à la fois, espacées, pour ménager le site.
    static GATE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _turn = GATE.lock().await;
    if let Some(v) = known(&state) {
        return Ok(Some(v));
    }
    let res = state
        .http
        .get(format!("https://aion2.gg/fr/database/items/{id}"))
        .timeout(std::time::Duration::from_secs(10))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let ok = res.status().is_success();
    let html = res.text().await.map_err(|e| e.to_string())?;
    let Some(name) = ok.then(|| item_name_from_page(&html)).flatten() else {
        return Ok(None);
    };
    state.settings.set(&name_key(id), &name);
    let mut icon = None;
    if let (Some(src), Some(dir)) = (item_icon_from_page(&html, &name), ICON_DIR.get()) {
        if let Ok(res) = state.http.get(&src).timeout(std::time::Duration::from_secs(10)).send().await {
            let mime = res.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
            let ext = match mime.as_str() {
                "image/webp" => Some("webp"),
                "image/png" => Some("png"),
                "image/jpeg" => Some("jpg"),
                _ => None,
            };
            if let (true, Some(ext), Ok(bytes)) = (res.status().is_success(), ext, res.bytes().await) {
                if !bytes.is_empty() && bytes.len() <= 300_000 {
                    let _ = std::fs::create_dir_all(dir);
                    if std::fs::write(dir.join(format!("{id}.{ext}")), &bytes).is_ok() {
                        icon = Some(format!("data:{mime};base64,{}", base64(&bytes)));
                    }
                }
            }
        }
    }
    state.settings.set(&icon_key, if icon.is_some() { "1" } else { "" });
    tokio::time::sleep(std::time::Duration::from_millis(400)).await;
    Ok(Some(serde_json::json!({ "name": name, "icon": icon })))
}

#[cfg(all(feature = "desktop", not(feature = "online")))]
#[tauri::command]
pub async fn a2d_item_name(id: u32) -> Result<Option<serde_json::Value>, String> {
    let _ = id;
    Ok(None)
}

#[cfg(test)]
mod name_tests {
    use super::*;

    #[test]
    fn nom_tire_du_titre() {
        let html = "<html><head><title>Âme : Herboriste Dracuni (lié) — Objet d&#x27;Aion 2 | Aion2.gg</title></head>";
        assert_eq!(item_name_from_page(html).as_deref(), Some("Âme : Herboriste Dracuni (lié)"));
        let html = "<title>Pierre d&#x27;enchantement — Objet d&#x27;Aion 2 | Aion2.gg</title>";
        assert_eq!(item_name_from_page(html).as_deref(), Some("Pierre d'enchantement"));
        assert_eq!(item_name_from_page("<title>Base de données | Aion2.gg</title>"), None);
    }

    #[test]
    fn icone_de_la_fiche() {
        let html = r#"<img src="https://26z9clbm06.ufs.sh/f/logo" alt="Aion2.gg"><img alt="Âme : Herboriste Dracuni (lié)" src="https://26z9clbm06.ufs.sh/f/M3Kt"><img src="https://evil.example/x" alt="Âme : Herboriste Dracuni (lié)">"#;
        assert_eq!(item_icon_from_page(html, "Âme : Herboriste Dracuni (lié)").as_deref(), Some("https://26z9clbm06.ufs.sh/f/M3Kt"));
        let html = r#"<img src="https://evil.example/x" alt="Kina">"#;
        assert_eq!(item_icon_from_page(html, "Kina"), None);
        assert_eq!(base64(b"Man"), "TWFu");
        assert_eq!(base64(b"Ma"), "TWE=");
        assert_eq!(base64(b"M"), "TQ==");
    }
}

// ===== Butin des instances (2.1.46) =====
//
// Sans timer : dès que le joueur entre dans un donjon ou un raid (chargement
// d'une carte d'instance, voir `data_storage::dungeon_of_map`), une « run »
// s'ouvre ; elle se ferme quand il en ressort (ou entre ailleurs). Pendant la
// run : son kinah et ses objets venus des monstres (mêmes raisons que
// l'onglet Butin), les monstres tués, les boss finaux tués, et tous les
// objets distribués aux dés dans le groupe, avec le gagnant.

#[derive(Debug, Clone, Serialize, serde::Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DiceWin {
    pub item_id: u32,
    pub winner: String,
    pub me: bool,
    pub at: i64,
}

#[derive(Debug, Clone, Serialize, serde::Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    pub id: String,
    pub dungeon_id: i32,
    pub start: i64,
    pub end: Option<i64>,
    pub kills: u32,
    pub kinah: u64,
    /// Objet → quantité (les tiens).
    pub items: std::collections::BTreeMap<u32, u64>,
    pub dice: Vec<DiceWin>,
    /// Les codes des boss finaux tués.
    pub bosses: Vec<i32>,
    /// Envoyée au site.
    #[serde(default)]
    pub sent: bool,
    /// Le sac était lu à l'entrée : kinah et objets empilés complets.
    #[serde(default = "yes")]
    pub bag_known: bool,
}

fn yes() -> bool {
    true
}

impl Run {
    fn worth_keeping(&self) -> bool {
        self.kills > 0 || self.kinah > 0 || !self.items.is_empty() || !self.dice.is_empty()
    }
}

struct Runs {
    current: Option<Run>,
    done: VecDeque<Run>,
}

const MAX_RUNS: usize = 150;
static RUNS: Mutex<Runs> = Mutex::new(Runs { current: None, done: VecDeque::new() });
static RUNS_FILE: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();

static FINAL_BOSSES: std::sync::LazyLock<std::collections::BTreeSet<i32>> = std::sync::LazyLock::new(|| {
    let data: serde_json::Value = serde_json::from_str(include_str!("../../src/data/dungeon_bosses.json")).unwrap_or_default();
    data["finalBosses"].as_array().into_iter().flatten().filter_map(|v| v.as_i64()).map(|v| v as i32).collect()
});

fn save_runs(r: &Runs) {
    if let Some(path) = RUNS_FILE.get() {
        if let Ok(text) = serde_json::to_string(&r.done) {
            let _ = std::fs::write(path, text);
        }
    }
}

pub fn init_runs(app_data_dir: &std::path::Path) {
    let path = app_data_dir.join("instance-loot.json");
    if let Ok(text) = std::fs::read_to_string(&path) {
        if let Ok(list) = serde_json::from_str::<VecDeque<Run>>(&text) {
            if let Ok(mut r) = RUNS.lock() {
                r.done = list;
            }
        }
    }
    let _ = RUNS_FILE.set(path);
}

fn close_current(r: &mut Runs, at: i64) {
    if let Some(mut run) = r.current.take() {
        run.end = Some(at);
        if run.worth_keeping() {
            r.done.push_front(run);
            r.done.truncate(MAX_RUNS);
            save_runs(r);
        }
    }
}

/// Une carte vient d'être chargée : `dungeon` est le donjon où l'on est
/// (0 : monde ouvert ou autre instance).
pub fn zone(dungeon: i32, at: i64) {
    let Ok(mut r) = RUNS.lock() else { return };
    // Une téléportation dans la même instance, une mort, un retour : même run.
    if dungeon > 0 && r.current.as_ref().is_some_and(|c| c.dungeon_id == dungeon) {
        return;
    }
    if let Some(c) = &r.current {
        tracing::info!("Butin d'instance : sortie de {} ({} monstres, {} kinah, {} objets)", c.dungeon_id, c.kills, c.kinah, c.items.len());
    }
    close_current(&mut r, at);
    if dungeon > 0 {
        tracing::info!("Butin d'instance : entrée dans {dungeon}");
        r.current = Some(Run { id: format!("{dungeon}-{at}"), dungeon_id: dungeon, start: at, bag_known: bag_seen(), ..Default::default() });
    }
}

fn with_run(f: impl FnOnce(&mut Run)) {
    if let Ok(mut r) = RUNS.lock() {
        if let Some(run) = r.current.as_mut() {
            f(run);
        }
    }
}

/// Un objet gagné aux dés dans le groupe (par toi ou un autre).
pub fn dice_won(item_id: u32, winner: &str, me: bool, at: i64) {
    with_run(|run| {
        if run.dice.len() < 200 {
            run.dice.push(DiceWin { item_id, winner: winner.chars().take(32).collect(), me, at });
        }
    });
}

/// Les runs terminées (les plus récentes d'abord) et celle en cours.
pub fn runs() -> (Option<Run>, Vec<Run>) {
    RUNS.lock().map(|r| (r.current.clone(), r.done.iter().cloned().collect())).unwrap_or_default()
}

/// Les runs terminées pas encore envoyées au site.
pub fn unsent_runs() -> Vec<Run> {
    RUNS.lock().map(|r| r.done.iter().filter(|x| !x.sent).take(10).cloned().collect()).unwrap_or_default()
}

pub fn mark_sent(id: &str) {
    if let Ok(mut r) = RUNS.lock() {
        if let Some(run) = r.done.iter_mut().find(|x| x.id == id) {
            run.sent = true;
        }
        save_runs(&r);
    }
}

#[cfg(test)]
mod run_tests {
    use super::*;

    #[test]
    fn une_run_de_donjon() {
        let _one = TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let t0 = 9_200_000_000_000;
        zone(600_083, t0); // Ludra Difficile
        kill(2_300_000, t0 + 1);
        item_changes(&[ItemChange { kind: 0, instance: 77, item: 610_530_014, count: 2, increase: 5 }], t0 + 2);
        item_changes(&[ItemChange { kind: 0, instance: 78, item: 930_100_001, count: 500, increase: 11 }], t0 + 3);
        dice_won(110_120_003, "Lyrael", false, t0 + 4);
        // Coffre de fin de donjon (récompense de donjon, 58) : compté dans la run.
        item_changes(&[ItemChange { kind: 0, instance: 79, item: 620_000_001, count: 1, increase: 58 }], t0 + 4);
        // Kinah du coffre de fin ouvert sur place (objet du décor, 49) : compté.
        // Une vente au marchand (20) dans l'instance : pas comptée.
        let k0 = runs_current_kinah();
        item_changes(&[ItemChange { kind: 0, instance: 80, item: 930_100_001, count: 5_000, increase: 49 }], t0 + 4);
        item_changes(&[ItemChange { kind: 0, instance: 81, item: 930_100_001, count: 9_999, increase: 20 }], t0 + 4);
        assert_eq!(runs_current_kinah(), k0 + 5_000);
        zone(600_083, t0 + 5); // téléportation dans l'instance : même run
        kill(2_300_000, t0 + 6);
        zone(0, t0 + 7); // retour au monde ouvert : run fermée
        let (cur, done) = runs();
        assert!(cur.is_none());
        let run = done.iter().find(|r| r.start == t0).unwrap();
        assert_eq!((run.kills, run.kinah, run.end), (2, 5_500, Some(t0 + 7)));
        assert_eq!(run.items.get(&610_530_014), Some(&2));
        assert_eq!(run.items.get(&620_000_001), Some(&1));
        assert_eq!(run.dice[0].winner, "Lyrael");
        // Une instance sans rien (cinématique, passage) n'est pas gardée.
        zone(600_011, t0 + 8);
        zone(0, t0 + 9);
        assert!(!runs().1.iter().any(|r| r.start == t0 + 8));
    }
}

static DUNGEON_NAMES: std::sync::LazyLock<serde_json::Value> =
    std::sync::LazyLock::new(|| serde_json::from_str(include_str!("../../src/data/dungeon_names_fr.json")).unwrap_or_default());

/// « Forge abyssale : Ludra · Difficile », ou le numéro si inconnu.
pub fn dungeon_label(id: i32) -> String {
    let d = &DUNGEON_NAMES[id.to_string()];
    match (d["name"].as_str(), d["difficulty"].as_str()) {
        (Some(n), Some(diff)) if !diff.is_empty() => format!("{n} · {diff}"),
        (Some(n), _) => n.to_string(),
        _ => format!("Instance {id}"),
    }
}

/// Le butin des instances, pour l'onglet Butin : la run en cours et les
/// dernières, avec les noms (donjon, boss, objets déjà connus).
#[cfg(feature = "desktop")]
#[tauri::command]
pub fn a2d_instance_runs(app: tauri::AppHandle) -> serde_json::Value {
    use tauri::Manager;
    let state = app.try_state::<crate::app::AppState>();
    let view = |r: &Run| {
        let item_name = |id: u32| state.as_ref().and_then(|s| s.settings.get(&name_key(id))).filter(|n| !n.is_empty());
        serde_json::json!({
            "id": r.id, "dungeonId": r.dungeon_id, "dungeon": dungeon_label(r.dungeon_id),
            "start": r.start, "end": r.end, "kills": r.kills, "kinah": r.kinah, "bagKnown": r.bag_known,
            "bosses": r.bosses.iter().map(|c| state.as_ref().map(|s| s.npc_lookup.get_npc_name(*c)).unwrap_or_default()).collect::<Vec<_>>(),
            "items": r.items.iter().map(|(id, n)| serde_json::json!({ "id": id, "n": n, "name": item_name(*id) })).collect::<Vec<_>>(),
            "dice": r.dice.iter().map(|d| serde_json::json!({ "id": d.item_id, "winner": d.winner, "me": d.me, "name": item_name(d.item_id) })).collect::<Vec<_>>(),
        })
    };
    let (current, done) = runs();
    serde_json::json!({ "bagSeen": bag_seen(), "current": current.as_ref().map(view), "runs": done.iter().take(30).map(view).collect::<Vec<_>>() })
}

/// Une run, telle qu'elle part au site (`POST /api/meter/runs`).
#[cfg(feature = "desktop")]
pub fn run_payload(r: &Run, uploader: &str, item_name: impl Fn(u32) -> Option<String>) -> serde_json::Value {
    serde_json::json!({
        "v": 1, "uploader": uploader, "dungeonId": r.dungeon_id, "start": r.start, "end": r.end.unwrap_or(r.start),
        "kills": r.kills, "kinah": r.kinah, "bosses": r.bosses,
        "items": r.items.iter().map(|(id, n)| serde_json::json!({ "id": id, "n": n, "name": item_name(*id).unwrap_or_default() })).collect::<Vec<_>>(),
        "dice": r.dice.iter().map(|d| serde_json::json!({ "id": d.item_id, "winner": d.winner, "at": d.at, "name": item_name(d.item_id).unwrap_or_default() })).collect::<Vec<_>>(),
    })
}
