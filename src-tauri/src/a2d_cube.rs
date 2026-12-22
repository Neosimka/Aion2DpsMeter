//! Aion2DpsMeter : cube caché à proximité.
//!
//! Le serveur n'envoie un objet du décor (cube caché, plume, point de récolte)
//! que lorsqu'il entre dans ta zone de visibilité, environ 40 à 60 m pour un
//! cube : son apparition dit donc qu'il est tout près. Rien n'est lu dans le
//! jeu, seulement le réseau.
//!
//! Lu dans nos captures du 23/10 :
//!
//! ```text
//! 34 36  <entité varint> <u16> <modèle u32> <x f32> <y f32> <z f32> <f32> <f32> 01 01 01 <ms u64> …
//! 35 36  <entité varint> …                   l'objet a disparu (ramassé, ouvert, hors de vue)
//! ```
//!
//! Modèles vus : 12xxxxx (points de récolte), 15000xx (dont 1500020, ramassé
//! au contact, sans doute une plume). Le modèle du cube caché reste à lire
//! dans une capture faite près d'un cube : il va dans `CUBE_MODELS`. En
//! attendant, chaque modèle vu est noté dans le journal du meter (« objet du
//! décor »), ce qui suffit aussi à le trouver.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use serde_json::{json, Value};

/// Les modèles du cube caché (vérifiés en jeu).
const CUBE_MODELS: &[u32] = &[];
/// Un cube que le serveur n'a pas retiré est oublié au bout de 10 min.
const FORGET_MS: i64 = 10 * 60 * 1000;
/// Les derniers objets vus, pour la page de la Ménagerie.
const MAX_RECENT: usize = 30;

#[derive(Clone, Copy)]
struct Obj {
    model: u32,
    at: i64,
    pos: [f32; 3],
}

#[derive(Default)]
struct State {
    live: HashMap<u32, Obj>,
    recent: Vec<(u32, Obj)>,
    /// Modèles déjà notés dans le journal.
    logged: Vec<u32>,
}

fn state() -> &'static Mutex<State> {
    static S: OnceLock<Mutex<State>> = OnceLock::new();
    S.get_or_init(Mutex::default)
}

fn varint(b: &[u8], mut i: usize) -> Option<(u32, usize)> {
    let mut v: u32 = 0;
    let mut shift = 0;
    while let Some(&c) = b.get(i) {
        if shift > 28 {
            return None;
        }
        v |= u32::from(c & 0x7f) << shift;
        i += 1;
        if c < 0x80 {
            return Some((v, i));
        }
        shift += 7;
    }
    None
}

fn f32_at(b: &[u8], i: usize) -> Option<f32> {
    Some(f32::from_le_bytes(b.get(i..i + 4)?.try_into().ok()?))
}

/// Une apparition (`34 36`) : l'entité, le modèle et la position.
fn parse_spawn(body: &[u8]) -> Option<(u32, u32, [f32; 3])> {
    let (entity, i) = varint(body, 0)?;
    let model = u32::from_le_bytes(body.get(i + 2..i + 6)?.try_into().ok()?);
    let pos = [f32_at(body, i + 6)?, f32_at(body, i + 10)?, f32_at(body, i + 14)?];
    let ok = (1_000_000..10_000_000).contains(&model) && pos.iter().all(|v| v.is_finite() && v.abs() < 2_000_000.0);
    ok.then_some((entity, model, pos))
}

pub fn is_cube(model: u32) -> bool {
    CUBE_MODELS.contains(&model)
}

fn now_ms() -> i64 {
    crate::clock::now_ms()
}

/// Chaque paquet du jeu (stream_processor).
pub fn frame(packet: &[u8]) {
    let len = crate::capture::stream_processor::read_varint(packet, 0).length;
    if len <= 0 {
        return;
    }
    let at = len as usize;
    let Some(op) = packet.get(at..at + 2) else { return };
    if op[1] != 0x36 || !matches!(op[0], 0x34 | 0x35) {
        return;
    }
    let body = &packet[at + 2..];
    if op[0] == 0x34 {
        if let Some((entity, model, pos)) = parse_spawn(body) {
            spawned(entity, model, pos, now_ms());
        }
    } else if let Some((entity, _)) = varint(body, 0) {
        gone(entity);
    }
}

fn spawned(entity: u32, model: u32, pos: [f32; 3], at: i64) {
    let Ok(mut s) = state().lock() else { return };
    if !s.logged.contains(&model) {
        s.logged.push(model);
        tracing::info!("objet du décor {model} à ({:.0}, {:.0}, {:.0}){}", pos[0], pos[1], pos[2], if is_cube(model) { " : cube caché" } else { "" });
    }
    let obj = Obj { model, at, pos };
    s.live.insert(entity, obj);
    s.recent.push((entity, obj));
    if s.recent.len() > MAX_RECENT {
        s.recent.remove(0);
    }
}

fn gone(entity: u32) {
    if let Ok(mut s) = state().lock() {
        s.live.remove(&entity);
    }
}

/// Changement de carte : les identifiants sont redistribués.
pub fn note_zone_change() {
    if let Ok(mut s) = state().lock() {
        s.live.clear();
    }
}

/// Les cubes autour de toi, et les derniers objets vus.
pub fn snapshot(now: i64) -> Value {
    let Ok(mut s) = state().lock() else { return json!({ "cubes": [] }) };
    s.live.retain(|_, o| now - o.at < FORGET_MS);
    let mut cubes: Vec<Value> = s
        .live
        .iter()
        .filter(|(_, o)| is_cube(o.model))
        .map(|(e, o)| json!({ "entity": e, "model": o.model, "at": o.at, "pos": o.pos }))
        .collect();
    cubes.sort_by_key(|c| -c["at"].as_i64().unwrap_or(0));
    let recent: Vec<Value> = s
        .recent
        .iter()
        .rev()
        .map(|(e, o)| json!({ "entity": e, "model": o.model, "at": o.at, "live": s.live.contains_key(e), "cube": is_cube(o.model) }))
        .collect();
    json!({ "now": now, "cubes": cubes, "recent": recent, "known": !CUBE_MODELS.is_empty() })
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub fn a2d_cube_state() -> Value {
    snapshot(now_ms())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(s: &str) -> Vec<u8> {
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    }

    #[test]
    fn reads_an_env_object_spawn_from_the_capture() {
        // 23/10, 17:44 : 1500040 près des Hautes Terres d'Altamia.
        let body = hex("ece201040088e31600002c274700fc7947009ce1460000000000a00c42010101c2235469a10100000000000000");
        let (entity, model, pos) = parse_spawn(&body).unwrap();
        assert_eq!((entity, model), (29036, 1_500_040));
        assert_eq!(pos.map(|v| v.round() as i32), [42796, 63996, 28878]);
    }

    #[test]
    fn a_spawn_then_its_despawn_leaves_nothing_live() {
        spawned(777_001, 1_200_860, [1.0, 2.0, 3.0], 1000);
        assert!(state().lock().unwrap().live.contains_key(&777_001));
        gone(777_001);
        assert!(!state().lock().unwrap().live.contains_key(&777_001));
    }
}
