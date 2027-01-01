//! Aion2DpsMeter : radar des Cubes cachés (ÉBAUCHE).
//!
//! Ce que fait ce module :
//! - garde les cubes cachés que le jeu annonce autour de toi (position,
//!   ouvert ou non, et par qui), et ta dernière position connue ;
//! - calcule pour chacun la distance au sol, l'écart de hauteur, le cap
//!   (0° = nord, 90° = est) et où il est par rapport à ton regard (devant,
//!   derrière, à gauche, à droite) ;
//! - prépare les alertes : une par palier franchi (80, 50, 25 puis 10 m), et
//!   une quand un autre joueur ouvre le cube ;
//! - un mode démo, pour voir le radar sans le jeu.
//!
//! Ce qui manque encore : **le décodage des paquets**. Le meter ne lit pas
//! encore l'apparition d'un cube, ni ta position (le jeu ne l'envoie que
//! quand tu lances une compétence ou fais un dash). Les points d'entrée sont
//! prêts : `note_cube`, `note_cube_opened`, `note_cube_gone`, `note_self`.
//! Il faudra les appeler depuis `capture::stream_processor` une fois les
//! paquets repérés dans une capture (Ménagerie › Collection › Enregistrer
//! 2 min, près d'un cube). Seul ton regard est déjà lu : l'angle de tes
//! propres lancers (`02 38`, `note_facing`).
//!
//! Convention supposée des coordonnées (à vérifier sur une capture) : x vers
//! l'est, y vers le nord, z la hauteur, en mètres.

// Les entrées des paquets ne sont pas encore branchées (voir plus haut).
#![allow(dead_code)]

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use serde::Serialize;
use serde_json::{json, Value};

/// Les paliers d'alerte, du plus loin au plus près (m).
pub const STEPS: [f32; 4] = [80.0, 50.0, 25.0, 10.0];
/// Au-delà de cet écart de hauteur (m), le cube est marqué au-dessus ou en dessous.
pub const HEIGHT_MARK: f32 = 3.0;
/// Une position plus vieille que ça n'est plus fiable pour situer un cube.
pub const FRESH_MS: i64 = 15_000;
/// Un cube ouvert reste affiché (grisé) ce temps, puis disparaît.
const OPENED_KEEP_MS: i64 = 20_000;
/// Un cube pas revu depuis ce temps est oublié (sorti de la zone de vue).
const FORGET_MS: i64 = 10 * 60_000;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Pos {
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

#[derive(Debug, Clone)]
struct Cube {
    pos: Pos,
    seen_at: i64,
    /// Ouvert : à quel moment, et si c'était toi.
    opened: Option<(i64, bool)>,
    /// Les paliers déjà annoncés (bit i : STEPS[i]).
    warned: u8,
    /// L'ouverture par un autre joueur déjà annoncée.
    told_taken: bool,
    /// Vu pour la première fois (la première alerte dit « apparu »).
    told_seen: bool,
}

#[derive(Debug, Clone, Copy)]
struct Me {
    pos: Option<(Pos, i64)>,
    /// Ton regard en degrés (0 = nord, sens horaire), et quand.
    facing: Option<(f32, i64)>,
}

struct State {
    cubes: HashMap<i32, Cube>,
    me: Me,
    demo: Option<i64>,
}

static STATE: OnceLock<Mutex<State>> = OnceLock::new();

fn state() -> &'static Mutex<State> {
    STATE.get_or_init(|| Mutex::new(State { cubes: HashMap::new(), me: Me { pos: None, facing: None }, demo: None }))
}

fn now_ms() -> i64 {
    crate::clock::now_ms()
}

// ---------- entrées (à brancher sur les paquets) ----------

/// Le jeu annonce un cube (ou le renvoie) à cette position.
pub fn note_cube(entity: i32, pos: Pos) {
    note_cube_at(entity, pos, now_ms());
}

fn note_cube_at(entity: i32, pos: Pos, at: i64) {
    let Ok(mut s) = state().lock() else { return };
    let c = s.cubes.entry(entity).or_insert(Cube { pos, seen_at: at, opened: None, warned: 0, told_taken: false, told_seen: false });
    c.pos = pos;
    c.seen_at = at;
}

/// Un cube vient d'être ouvert, par toi (`by_me`) ou par un autre joueur.
pub fn note_cube_opened(entity: i32, by_me: bool) {
    let at = now_ms();
    if let Ok(mut s) = state().lock() {
        if let Some(c) = s.cubes.get_mut(&entity) {
            c.opened.get_or_insert((at, by_me));
        }
    }
}

/// Le cube a disparu (le jeu l'a retiré).
pub fn note_cube_gone(entity: i32) {
    if let Ok(mut s) = state().lock() {
        s.cubes.remove(&entity);
    }
}

/// Ta position, quand le jeu la donne.
pub fn note_self(pos: Pos) {
    let at = now_ms();
    if let Ok(mut s) = state().lock() {
        s.me.pos = Some((pos, at));
    }
}

/// Ton regard, d'après l'angle de tes propres lancers (`02 38`). L'angle du
/// jeu est supposé en degrés, 0 = nord, sens horaire (à vérifier).
pub fn note_facing(angle: f32) {
    if !angle.is_finite() {
        return;
    }
    let at = now_ms();
    if let Ok(mut s) = state().lock() {
        s.me.facing = Some((angle.rem_euclid(360.0), at));
    }
}

/// Téléportation ou changement de zone : les cubes d'avant ne sont plus là.
pub fn note_zone_change() {
    if let Ok(mut s) = state().lock() {
        if s.demo.is_none() {
            s.cubes.clear();
            s.me.pos = None;
        }
    }
}

// ---------- géométrie ----------

/// Distance au sol (m), écart de hauteur (m, positif : au-dessus de toi) et
/// cap (degrés, 0 = nord, 90 = est) de `to` vu depuis `from`.
pub fn locate(from: Pos, to: Pos) -> (f32, f32, f32) {
    let (dx, dy) = (to.x - from.x, to.y - from.y);
    let dist = (dx * dx + dy * dy).sqrt();
    let bearing = dx.atan2(dy).to_degrees().rem_euclid(360.0);
    (dist, to.z - from.z, bearing)
}

/// Le cap vu depuis ton regard : -180..180, négatif à gauche.
pub fn relative(bearing: f32, facing: f32) -> f32 {
    let r = (bearing - facing).rem_euclid(360.0);
    if r > 180.0 { r - 360.0 } else { r }
}

/// « devant », « derrière », « devant, à droite »...
pub fn side(rel: f32) -> &'static str {
    let a = rel.abs();
    match (a, rel >= 0.0) {
        (a, _) if a <= 30.0 => "devant",
        (a, _) if a >= 150.0 => "derrière",
        (a, true) if a < 70.0 => "devant, à droite",
        (a, false) if a < 70.0 => "devant, à gauche",
        (a, true) if a <= 110.0 => "à droite",
        (a, false) if a <= 110.0 => "à gauche",
        (_, true) => "derrière, à droite",
        (_, false) => "derrière, à gauche",
    }
}

/// Le point cardinal d'un cap : « nord », « nord-est »...
pub fn compass(bearing: f32) -> &'static str {
    const NAMES: [&str; 8] = ["nord", "nord-est", "est", "sud-est", "sud", "sud-ouest", "ouest", "nord-ouest"];
    NAMES[(((bearing.rem_euclid(360.0) + 22.5) / 45.0) as usize) % 8]
}

/// Le palier le plus proche franchi à cette distance et pas encore annoncé.
fn step_due(dist: f32, warned: u8) -> Option<usize> {
    (0..STEPS.len()).rev().find(|&i| dist <= STEPS[i] && warned & (1 << i) == 0)
}

// ---------- état pour l'interface ----------

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CubeView {
    id: i32,
    /// Null tant que ta position n'est pas connue (ou trop vieille).
    dist: Option<f32>,
    dz: Option<f32>,
    bearing: Option<f32>,
    rel: Option<f32>,
    side: Option<&'static str>,
    compass: Option<&'static str>,
    opened: bool,
    taken: bool,
    age_ms: i64,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Alert {
    id: i32,
    kind: &'static str,
    text: String,
}

/// Pour la vue « Cubes » : ta position, les cubes du plus proche au plus loin,
/// et les alertes nouvelles depuis la dernière lecture (`take_alerts`).
#[tauri::command]
pub fn a2d_cubes_state(take_alerts: bool) -> Value {
    snapshot(now_ms(), take_alerts)
}

fn snapshot(now: i64, take_alerts: bool) -> Value {
    let Ok(mut s) = state().lock() else { return Value::Null };
    if let Some(start) = s.demo {
        demo_tick(&mut s, now - start, now);
    }
    s.cubes.retain(|_, c| now - c.seen_at < FORGET_MS && c.opened.is_none_or(|(at, _)| now - at < OPENED_KEEP_MS));
    let me = s.me;
    let pos = me.pos.filter(|&(_, at)| now - at < FRESH_MS).map(|(p, _)| p);
    let facing = me.facing.map(|(f, _)| f);
    let mut alerts = Vec::new();
    let mut views: Vec<CubeView> = Vec::new();
    for (&id, c) in s.cubes.iter_mut() {
        let loc = pos.map(|p| locate(p, c.pos));
        let rel = match (loc, facing) {
            (Some((_, _, b)), Some(f)) => Some(relative(b, f)),
            _ => None,
        };
        let taken = matches!(c.opened, Some((_, false)));
        if take_alerts {
            if !c.told_seen && c.opened.is_none() {
                c.told_seen = true;
                let text = match loc {
                    Some((d, _, b)) => format!("Cube caché à {} m, {}", d.round(), rel.map(side).unwrap_or(compass(b))),
                    None => "Cube caché détecté : lance une compétence pour le situer".to_string(),
                };
                alerts.push(Alert { id, kind: "seen", text });
                // Vu déjà tout près : les paliers plus loin ne seront pas annoncés.
                if let Some((d, _, _)) = loc {
                    for (i, &step) in STEPS.iter().enumerate() {
                        if d <= step {
                            c.warned |= 1 << i;
                        }
                    }
                }
            } else if let (Some((d, dz, b)), None) = (loc, c.opened) {
                if let Some(i) = step_due(d, c.warned) {
                    for j in 0..=i {
                        c.warned |= 1 << j;
                    }
                    let up = if dz.abs() >= HEIGHT_MARK { format!(", {} m {}", dz.abs().round(), if dz > 0.0 { "au-dessus" } else { "en dessous" }) } else { String::new() };
                    alerts.push(Alert { id, kind: "step", text: format!("Cube à moins de {} m, {}{up}", STEPS[i], rel.map(side).unwrap_or(compass(b))) });
                }
            }
            if taken && !c.told_taken {
                c.told_taken = true;
                alerts.push(Alert { id, kind: "taken", text: "Un autre joueur a ouvert le cube".to_string() });
            }
        }
        views.push(CubeView {
            id,
            dist: loc.map(|l| l.0),
            dz: loc.map(|l| l.1),
            bearing: loc.map(|l| l.2),
            rel,
            side: rel.map(side),
            compass: loc.map(|l| compass(l.2)),
            opened: c.opened.is_some(),
            taken,
            age_ms: now - c.seen_at,
        });
    }
    views.sort_by(|a, b| {
        (a.opened, a.dist.unwrap_or(f32::MAX)).partial_cmp(&(b.opened, b.dist.unwrap_or(f32::MAX))).unwrap_or(std::cmp::Ordering::Equal)
    });
    json!({
        "now": now,
        "hasPosition": pos.is_some(),
        "facing": facing,
        "steps": STEPS,
        "heightMark": HEIGHT_MARK,
        "demo": s.demo.is_some(),
        "cubes": views,
        "alerts": alerts,
    })
}

// ---------- démo ----------

/// Le mode démo : trois cubes autour de toi, et tu marches vers le plus
/// proche ; au bout d'un moment, un autre joueur ouvre l'un d'eux.
#[tauri::command]
pub fn a2d_cubes_demo(on: bool) {
    let Ok(mut s) = state().lock() else { return };
    s.cubes.clear();
    s.me = Me { pos: None, facing: None };
    s.demo = on.then(now_ms);
}

fn demo_tick(s: &mut State, t: i64, now: i64) {
    let t = (t % 60_000) as f32 / 1000.0; // un tour de 60 s
    if t < 0.5 {
        s.cubes.clear();
    }
    for (id, pos) in [(-1, Pos { x: 60.0, y: 60.0, z: 4.0 }), (-2, Pos { x: -70.0, y: 30.0, z: 0.0 }), (-3, Pos { x: 20.0, y: -90.0, z: -6.0 })] {
        let c = s.cubes.entry(id).or_insert(Cube { pos, seen_at: now, opened: None, warned: 0, told_taken: false, told_seen: false });
        c.seen_at = now;
    }
    // Tu pars du centre vers le cube du nord-est, à 2,5 m/s.
    let k = (t * 2.5 / 85.0).min(0.95);
    s.me.pos = Some((Pos { x: 60.0 * k, y: 60.0 * k, z: 0.0 }, now));
    s.me.facing = Some((40.0, now));
    if t > 25.0 {
        if let Some(c) = s.cubes.get_mut(&-2) {
            c.opened.get_or_insert((now, false));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    static SERIAL: Mutex<()> = Mutex::new(());

    fn p(x: f32, y: f32, z: f32) -> Pos {
        Pos { x, y, z }
    }

    #[test]
    fn distance_height_and_bearing() {
        let (d, dz, b) = locate(p(0.0, 0.0, 0.0), p(30.0, 40.0, 5.0));
        assert!((d - 50.0).abs() < 1e-3);
        assert!((dz - 5.0).abs() < 1e-3);
        assert!((b - 36.87).abs() < 0.01, "a little east of north: {b}");
        assert_eq!(compass(b), "nord-est");
        assert_eq!(compass(locate(p(0.0, 0.0, 0.0), p(0.0, -10.0, 0.0)).2), "sud");
        assert_eq!(compass(locate(p(0.0, 0.0, 0.0), p(-10.0, 0.0, 0.0)).2), "ouest");
    }

    #[test]
    fn where_it_is_from_your_facing() {
        assert_eq!(side(relative(10.0, 0.0)), "devant");
        assert_eq!(side(relative(90.0, 0.0)), "à droite");
        assert_eq!(side(relative(270.0, 0.0)), "à gauche");
        assert_eq!(side(relative(180.0, 0.0)), "derrière");
        assert_eq!(side(relative(50.0, 0.0)), "devant, à droite");
        // Tu regardes à l'ouest, le cube est au nord : à ta droite.
        assert_eq!(side(relative(0.0, 270.0)), "à droite");
        assert!((relative(350.0, 10.0) + 20.0).abs() < 1e-3);
    }

    #[test]
    fn each_step_is_told_once_and_a_near_first_sight_skips_the_far_ones() {
        let _g = SERIAL.lock().unwrap();
        a2d_cubes_demo(false);
        let now = now_ms();
        note_self(p(0.0, 0.0, 0.0));
        note_facing(0.0);
        note_cube_at(7, p(0.0, 100.0, 0.0), now);
        let kinds = |v: &Value| v["alerts"].as_array().unwrap().iter().map(|a| a["kind"].as_str().unwrap().to_string()).collect::<Vec<_>>();
        let v = snapshot(now, true);
        assert_eq!(kinds(&v), ["seen"]);
        assert_eq!(v["cubes"][0]["side"], "devant");
        assert!(kinds(&snapshot(now, true)).is_empty(), "nothing new");
        // Tu avances à 45 m : les paliers 80 et 50 en une seule alerte.
        note_self(p(0.0, 55.0, 0.0));
        let v = snapshot(now, true);
        assert_eq!(kinds(&v), ["step"]);
        assert!(v["alerts"][0]["text"].as_str().unwrap().contains("50 m"));
        note_self(p(0.0, 60.0, 0.0));
        assert!(kinds(&snapshot(now, true)).is_empty(), "still between 50 and 25");
        // Ouvert par un autre joueur.
        note_cube_opened(7, false);
        assert_eq!(kinds(&snapshot(now, true)), ["taken"]);

        // Un cube vu pour la première fois à 20 m : ni 80, ni 50, ni 25 ensuite.
        note_cube_at(8, p(0.0, 80.0, 0.0), now);
        assert_eq!(kinds(&snapshot(now, true)), ["seen"]);
        note_self(p(0.0, 75.0, 0.0));
        assert_eq!(kinds(&snapshot(now, true)), ["step"], "only the 10 m step");
        note_zone_change();
        assert!(snapshot(now, false)["cubes"].as_array().unwrap().is_empty());
    }

    #[test]
    fn without_a_fresh_position_the_cube_is_only_detected() {
        let _g = SERIAL.lock().unwrap();
        a2d_cubes_demo(false);
        let now = now_ms();
        note_cube_at(9, p(5.0, 5.0, 0.0), now);
        let v = snapshot(now, true);
        assert_eq!(v["hasPosition"], false);
        assert!(v["cubes"][0]["dist"].is_null());
        assert!(v["alerts"][0]["text"].as_str().unwrap().contains("détecté"));
        note_zone_change();
    }

    #[test]
    fn the_demo_walks_towards_a_cube() {
        let _g = SERIAL.lock().unwrap();
        a2d_cubes_demo(true);
        let v = snapshot(now_ms(), false);
        assert_eq!(v["demo"], true);
        assert_eq!(v["cubes"].as_array().unwrap().len(), 3);
        assert_eq!(v["hasPosition"], true);
        a2d_cubes_demo(false);
        assert!(snapshot(now_ms(), false)["cubes"].as_array().unwrap().is_empty());
    }
}
