//! Aion2DpsMeter : les joueurs que tu as tués (ou aidé à tuer) et les Points
//! Abyssaux gagnés sur chacun, pour la vue PvP du meter.
//!
//! Les morts viennent du K/D/A d'A2Tools (`note_player_killed`), les points du
//! total que le jeu envoie (`ab ff`). Le jeu peut envoyer les points avant ou
//! après le record de la mort : chaque gain va à la mort la plus proche dans
//! le temps qui n'a pas encore de points, jamais à une mort déjà payée.

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;

use serde::Serialize;

/// Points arrivés juste après une mort : à elle tout de suite.
const AFTER_KILL_MS: i64 = 3_000;
/// Points arrivés sans mort juste avant : attendus jusqu'à 8 s une mort…
const WAIT_MS: i64 = 8_000;
/// … puis donnés à la dernière mort sans points de moins de 20 s, sinon hors PvP.
const BEFORE_MS: i64 = 20_000;
/// Le plus de points qu'une mise à jour peut compter comme gagnés (au-delà,
/// c'est le total d'un autre personnage à la connexion).
const MAX_GAIN: u64 = 20_000;
const MAX_KILLS: usize = 300;
/// Après ce délai, plus aucun gain ne peut aller à une mort : ses points sont
/// définitifs et elle peut partir au site de la légion.
#[allow(dead_code)]
const FINAL_MS: i64 = BEFORE_MS + WAIT_MS + 2_000;

/// Comment le joueur est mort pour toi.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum How {
    /// Le dernier coup est le tien.
    Kill,
    /// Tu l'as touché juste avant sa mort.
    Assist,
    /// Quelqu'un de ton groupe l'a tué, sans que tu le touches.
    Group,
}

/// Tes coups sur un joueur gardés au plus ce temps…
const HIT_WINDOW_MS: i64 = 60_000;
/// … et au plus ce nombre par joueur, pour ce nombre de joueurs.
const MAX_HITS: usize = 600;
const MAX_VICTIMS: usize = 300;
/// Plus de 15 s sans le toucher : le combat contre lui recommence.
const FIGHT_GAP_MS: i64 = 15_000;
/// Les derniers combats montrés dans l'onglet PvP.
const MAX_RECENT: usize = 25;

/// Une compétence dans un combat contre un joueur : dégâts, coups, critiques,
/// plus gros coup.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FightSkill {
    pub code: i32,
    pub dmg: i64,
    pub hits: u32,
    pub crit: u32,
    pub max: i64,
}

/// Ce que tu as fait à un joueur avant sa mort : du premier au dernier coup
/// sans pause de plus de 15 s.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fight {
    pub damage: i64,
    pub hits: u32,
    pub crit: u32,
    pub duration_ms: i64,
    pub skills: Vec<FightSkill>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Kill {
    pub at: i64,
    pub name: String,
    pub how: How,
    pub ap: u64,
    /// Déjà remise à l'envoi au site (`take_final`).
    pub taken: bool,
    /// Tes coups sur lui (kill ou assist) : None pour un kill du groupe.
    pub fight: Option<Fight>,
}

#[derive(Clone, Copy)]
struct Hit {
    at: i64,
    skill: i32,
    dmg: i64,
    crit: bool,
}

/// Tes coups sur `hits`, le combat qui finit à `at` (+1 s pour un coup arrivé
/// avec la mort), compétence par compétence, les plus lourdes d'abord.
fn fight_of(hits: &VecDeque<Hit>, at: i64) -> Option<Fight> {
    let mut fight: Vec<Hit> = Vec::new();
    for h in hits.iter().rev().filter(|h| h.at <= at + 1_000) {
        let next = fight.last().map_or(at, |n| n.at);
        if next - h.at > FIGHT_GAP_MS {
            break;
        }
        fight.push(*h);
    }
    if fight.is_empty() {
        return None;
    }
    let mut by: HashMap<i32, FightSkill> = HashMap::new();
    for h in &fight {
        let e = by.entry(h.skill).or_insert(FightSkill { code: h.skill, ..Default::default() });
        e.dmg += h.dmg;
        e.hits += 1;
        e.crit += u32::from(h.crit);
        e.max = e.max.max(h.dmg);
    }
    let mut skills: Vec<FightSkill> = by.into_values().collect();
    skills.sort_by(|a, b| b.dmg.cmp(&a.dmg).then(a.code.cmp(&b.code)));
    let first = fight.last().map_or(at, |h| h.at);
    let last = fight.first().map_or(at, |h| h.at);
    Some(Fight {
        damage: skills.iter().map(|k| k.dmg).sum(),
        hits: skills.iter().map(|k| k.hits).sum(),
        crit: skills.iter().map(|k| k.crit).sum(),
        duration_ms: (last - first).max(0),
        skills,
    })
}

impl How {
    #[allow(dead_code)]
    pub fn as_str(self) -> &'static str {
        match self {
            How::Kill => "kill",
            How::Assist => "assist",
            How::Group => "group",
        }
    }
}

#[derive(Default)]
struct State {
    kills: VecDeque<Kill>,
    last_total: Option<u64>,
    /// Gains pas encore donnés à une mort : (quand, combien).
    pending: VecDeque<(i64, u64)>,
    /// Points gagnés sans mort à côté (quêtes, monstres, artefacts…).
    other_ap: u64,
    /// Tes coups récents sur chaque joueur ennemi.
    hits: HashMap<i32, VecDeque<Hit>>,
    /// Remise à zéro de la vue : les morts d'avant ne sont plus montrées.
    reset_at: i64,
}

static STATE: Mutex<Option<State>> = Mutex::new(None);

fn with<R>(f: impl FnOnce(&mut State) -> R) -> R {
    let mut g = STATE.lock().unwrap_or_else(|e| e.into_inner());
    f(g.get_or_insert_with(State::default))
}

/// Les gains qui ont assez attendu : à la dernière mort sans points d'avant eux,
/// sinon hors PvP.
fn settle(s: &mut State, now: i64) {
    while let Some(&(at, ap)) = s.pending.front() {
        if now - at <= WAIT_MS {
            break;
        }
        s.pending.pop_front();
        match s.kills.iter_mut().rev().find(|k| k.ap == 0 && k.at <= at && at - k.at <= BEFORE_MS) {
            Some(k) => k.ap = ap,
            None => s.other_ap += ap,
        }
    }
}

/// Un de tes coups sur un joueur ennemi (`victim`), pour le détail de sa mort.
pub fn my_hit(victim: i32, at: i64, skill: i32, dmg: i64, crit: bool) {
    if dmg <= 0 {
        return;
    }
    with(|s| {
        let list = s.hits.entry(victim).or_default();
        list.push_back(Hit { at, skill, dmg, crit });
        while list.len() > MAX_HITS || list.front().is_some_and(|h| at - h.at > HIT_WINDOW_MS) {
            list.pop_front();
        }
        if s.hits.len() > MAX_VICTIMS {
            s.hits.retain(|_, l| l.back().is_some_and(|h| at - h.at <= HIT_WINDOW_MS));
        }
    });
}

/// Un joueur est mort : de ta main, avec ton aide, ou de celle de ton groupe.
pub fn kill(name: String, how: How, at: i64) {
    kill_of(0, name, how, at);
}

/// `kill`, avec l'entité du joueur mort : tes coups sur lui font le détail.
pub fn kill_of(victim: i32, name: String, how: How, at: i64) {
    with(|s| {
        settle(s, at);
        let fight = if how == How::Group { None } else { s.hits.remove(&victim).and_then(|h| fight_of(&h, at)) };
        let mut k = Kill { at, name, how, ap: 0, taken: false, fight };
        // des points arrivés juste avant ce record : les plus anciens d'abord
        if let Some(i) = s.pending.iter().position(|&(pat, _)| pat <= at && at - pat <= WAIT_MS) {
            k.ap = s.pending.remove(i).map(|(_, ap)| ap).unwrap_or(0);
        }
        s.kills.push_back(k);
        while s.kills.len() > MAX_KILLS {
            s.kills.pop_front();
        }
    });
}

/// Le total de Points Abyssaux de la semaine que le jeu vient d'envoyer.
pub fn abyss_total(total: u64, at: i64) {
    with(|s| {
        settle(s, at);
        let before = s.last_total.replace(total);
        let Some(gain) = before.filter(|b| total > *b && total - b <= MAX_GAIN).map(|b| total - b) else { return };
        tracing::info!("PvP: +{gain} Abyss Points at {at}");
        // juste après une mort qui n'a pas encore ses points : à elle
        if let Some(k) = s.kills.iter_mut().rev().find(|k| k.ap == 0 && k.at <= at && at - k.at <= AFTER_KILL_MS) {
            k.ap = gain;
        } else {
            s.pending.push_back((at, gain));
        }
    });
}

/// Les morts dont les points sont définitifs et pas encore remises à l'envoi :
/// chacune n'est rendue qu'une fois. Un kill du groupe sans points est ignoré.
#[allow(dead_code)]
pub fn take_final(now: i64) -> Vec<Kill> {
    with(|s| {
        settle(s, now);
        let mut out = Vec::new();
        for k in s.kills.iter_mut().filter(|k| !k.taken && now - k.at > FINAL_MS) {
            k.taken = true;
            if k.how != How::Group || k.ap > 0 {
                out.push(k.clone());
            }
        }
        out
    })
}

#[cfg(test)]
pub fn reset() {
    reset_at(0);
}

fn reset_at(now: i64) {
    with(|s| {
        s.kills.clear();
        s.pending.clear();
        s.other_ap = 0;
        s.hits.clear();
        s.reset_at = now;
    });
}

/// Les derniers combats, du plus récent : tes kills et assists (avec tes coups),
/// les kills payants de ton groupe, et tes morts face à un joueur (`deaths`,
/// le récap d'A2Tools : qui, son profil, ses compétences, qui l'a aidé).
pub fn recent(now: i64, deaths: &[crate::combat::death_recap::DeathRecap]) -> serde_json::Value {
    with(|s| {
        settle(s, now);
        let mut out: Vec<(i64, serde_json::Value)> = s
            .kills
            .iter()
            .filter(|k| k.how != How::Group || k.ap > 0)
            .map(|k| (k.at, serde_json::json!({ "type": k.how.as_str(), "at": k.at, "name": k.name, "ap": k.ap, "fight": k.fight })))
            .collect();
        for d in deaths.iter().filter(|d| d.at >= s.reset_at) {
            out.push((d.at, serde_json::json!({ "type": "death", "at": d.at, "name": d.killer.name, "recap": d })));
        }
        out.sort_by(|a, b| b.0.cmp(&a.0));
        out.truncate(MAX_RECENT);
        serde_json::Value::Array(out.into_iter().map(|(_, v)| v).collect())
    })
}

/// Les morts (par joueur) et les totaux de la session. Une mort du groupe sans
/// points n'est pas montrée : elle ne t'a rien rapporté.
pub fn snapshot(now: i64) -> serde_json::Value {
    with(|s| {
        settle(s, now);
        // nom, AP, kills, assists, groupe, dernière mort
        let mut by: Vec<(String, u64, u32, u32, u32, i64)> = Vec::new();
        for k in s.kills.iter().filter(|k| k.how != How::Group || k.ap > 0) {
            let e = match by.iter_mut().position(|e| e.0 == k.name) {
                Some(i) => &mut by[i],
                None => {
                    by.push((k.name.clone(), 0, 0, 0, 0, k.at));
                    by.last_mut().expect("just pushed")
                }
            };
            e.1 += k.ap;
            match k.how {
                How::Kill => e.2 += 1,
                How::Assist => e.3 += 1,
                How::Group => e.4 += 1,
            }
            e.5 = e.5.max(k.at);
        }
        by.sort_by(|a, b| b.1.cmp(&a.1).then(b.5.cmp(&a.5)));
        let players: Vec<_> = by
            .iter()
            .map(|(name, ap, kills, assists, group, last)| {
                serde_json::json!({ "name": name, "ap": ap, "kills": kills, "assists": assists, "group": group, "last": last })
            })
            .collect();
        let shown = |h: How| s.kills.iter().filter(|k| k.how == h && (h != How::Group || k.ap > 0)).count();
        serde_json::json!({
            "players": players,
            "kills": shown(How::Kill),
            "assists": shown(How::Assist),
            "group": shown(How::Group),
            "pvpAp": s.kills.iter().map(|k| k.ap).sum::<u64>(),
            "otherAp": s.other_ap,
        })
    })
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub fn a2d_pvp_state(app: tauri::AppHandle) -> serde_json::Value {
    use tauri::Manager;
    let now = crate::clock::now_ms();
    let mut v = snapshot(now);
    let deaths = app
        .try_state::<crate::app::AppState>()
        .and_then(|st| st.data_storage.death_recaps_since(0))
        .map(|(_, d)| d)
        .unwrap_or_default();
    v["recent"] = recent(now, &deaths);
    v
}

/// Aion2DpsMeter : de quoi passer la vue en PvP toute seule (a2dPvp.js) :
/// la carte (Abysse ou non) et le dernier coup échangé avec un joueur.
#[cfg(feature = "desktop")]
#[tauri::command]
pub fn a2d_pvp_auto(state: tauri::State<'_, crate::app::AppState>) -> serde_json::Value {
    let map = state.data_storage.current_map_id();
    serde_json::json!({
        "now": crate::clock::now_ms(),
        "mapId": map,
        "abyss": map.is_some_and(crate::combat::kda::is_abyss_map),
        // Un donjon connu, ou un nouveau que le jeu annonce comme une run de
        // donjon (`00 61`) sur la carte où l'on est.
        "dungeon": map.is_some_and(|m| {
            crate::combat::data_storage::is_dungeon_map(m)
                || state.data_storage.dungeon_run().is_some_and(|r| {
                    r.content as i32 == m && (1..=3).contains(&r.state) && (600_000..700_000).contains(&m)
                })
        }),
        "lastPvp": state.data_storage.last_pvp_at(),
    })
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub fn a2d_pvp_reset() {
    reset_at(crate::clock::now_ms());
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Les tests partagent l'état global : un à la fois.
    static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());

    fn fresh() -> std::sync::MutexGuard<'static, ()> {
        let guard = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
        reset();
        with(|s| s.last_total = None);
        guard
    }

    #[test]
    fn points_after_each_kill() {
        let _serial = fresh();
        abyss_total(100_000, 0);
        kill("Lyrael".into(), How::Kill, 10_000);
        abyss_total(101_240, 11_000);
        kill("Kael".into(), How::Assist, 30_000);
        kill("Morw".into(), How::Kill, 32_000);
        abyss_total(101_740, 33_000);
        abyss_total(102_000, 120_000); // hors PvP
        let v = snapshot(200_000);
        let p = v["players"].as_array().unwrap();
        assert_eq!((p[0]["name"].as_str(), p[0]["ap"].as_u64()), (Some("Lyrael"), Some(1240)));
        assert_eq!((p[1]["name"].as_str(), p[1]["ap"].as_u64()), (Some("Morw"), Some(500)));
        assert_eq!(v["otherAp"], 260);
    }

    #[test]
    fn points_before_each_kill_in_a_fast_fight() {
        // le jeu envoie les points avant le record de la mort, et les kills
        // s'enchaînent : chacun garde les siens, rien ne s'empile sur le premier
        let _serial = fresh();
        abyss_total(100_000, 0);
        abyss_total(101_000, 1_000);
        kill("A".into(), How::Kill, 2_000);
        abyss_total(103_000, 6_000);
        kill("B".into(), How::Kill, 7_500);
        abyss_total(103_500, 9_000);
        kill("C".into(), How::Kill, 10_000);
        let v = snapshot(60_000);
        let ap = |n: &str| v["players"].as_array().unwrap().iter().find(|p| p["name"] == n).unwrap()["ap"].as_u64().unwrap();
        assert_eq!((ap("A"), ap("B"), ap("C")), (1000, 2000, 500));
        assert_eq!(v["otherAp"], 0);
    }

    #[test]
    fn group_kills_count_only_when_they_pay() {
        let _serial = fresh();
        abyss_total(100_000, 0);
        // un allié de groupe tue sans que tu touches : points quand même
        kill("Groupé".into(), How::Group, 5_000);
        abyss_total(100_600, 5_500);
        // une mort du groupe sans points n'apparaît pas
        kill("Rien".into(), How::Group, 40_000);
        let v = snapshot(80_000);
        let p = v["players"].as_array().unwrap();
        assert_eq!(p.len(), 1);
        assert_eq!((p[0]["name"].as_str(), p[0]["ap"].as_u64(), p[0]["group"].as_u64()), (Some("Groupé"), Some(600), Some(1)));
        assert_eq!((v["kills"].as_u64(), v["group"].as_u64(), v["pvpAp"].as_u64()), (Some(0), Some(1), Some(600)));
    }

    #[test]
    fn final_kills_are_taken_once() {
        let _serial = fresh();
        abyss_total(100_000, 0);
        kill("A".into(), How::Kill, 1_000);
        abyss_total(100_900, 2_000);
        kill("G".into(), How::Group, 3_000); // sans points : jamais envoyé
        assert!(take_final(10_000).is_empty()); // trop tôt
        let got = take_final(60_000);
        assert_eq!(got.len(), 1);
        assert_eq!((got[0].name.as_str(), got[0].ap, got[0].how.as_str()), ("A", 900, "kill"));
        assert!(take_final(90_000).is_empty());
    }

    #[test]
    fn a_kill_keeps_your_hits_of_that_fight_skill_by_skill() {
        let _serial = fresh();
        my_hit(77, 1_000, 11_010_000, 500, false); // un combat d'avant, 20 s plus tôt
        my_hit(77, 21_000, 11_010_000, 1_000, true);
        my_hit(77, 22_000, 11_020_000, 3_500, false);
        my_hit(77, 25_000, 11_010_000, 2_000, false);
        my_hit(88, 24_000, 11_010_000, 9_999, false); // un autre joueur
        kill_of(77, "Lyrael".into(), How::Kill, 25_500);
        let f = with(|s| s.kills.back().unwrap().fight.clone()).expect("ses coups");
        assert_eq!((f.damage, f.hits, f.crit, f.duration_ms), (6_500, 3, 1, 4_000));
        assert_eq!(f.skills.iter().map(|k| (k.code, k.dmg, k.hits)).collect::<Vec<_>>(), [(11_020_000, 3_500, 1), (11_010_000, 3_000, 2)]);
        let r = recent(30_000, &[]);
        assert_eq!(r[0]["name"], "Lyrael");
        assert_eq!(r[0]["fight"]["damage"], 6_500);
        kill_of(88, "Groupé".into(), How::Group, 26_000);
        assert!(with(|s| s.kills.back().unwrap().fight.is_none()), "un kill du groupe n'a pas tes coups");
    }

    #[test]
    fn late_points_go_to_the_last_unpaid_kill() {
        let _serial = fresh();
        abyss_total(100_000, 0);
        kill("A".into(), How::Kill, 1_000);
        abyss_total(100_800, 9_000); // 8 s après, pas d'autre mort
        let v = snapshot(30_000);
        assert_eq!(v["players"][0]["ap"], 800);
    }
}
