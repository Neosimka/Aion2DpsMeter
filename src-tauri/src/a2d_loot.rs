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
struct Log {
    events: VecDeque<LootEvent>,
    abyss_total: Option<u64>,
    /// Quantité connue de chaque pile du sac (par instance).
    stacks: std::collections::BTreeMap<u64, u64>,
}

static LOG: Mutex<Log> = Mutex::new(Log { events: VecDeque::new(), abyss_total: None, stacks: std::collections::BTreeMap::new() });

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
            if gain == 0 {
                continue;
            }
            if !FARM_REASONS.contains(&c.increase) {
                continue;
            }
            gains.push(if KINAH_ITEMS.contains(&c.item) {
                LootEvent::Kinah { at, gain }
            } else {
                LootEvent::Item { at, item_id: c.item, count: gain }
            });
        }
    }
    for g in gains {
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
    serde_json::json!({ "now": crate::clock::now_ms(), "events": events })
}

/// Les tests de ce module partagent le journal : un à la fois.
#[cfg(test)]
static TEST_LOCK: Mutex<()> = Mutex::new(());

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
