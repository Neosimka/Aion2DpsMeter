//! Aion2DpsMeter : le bilan d'une run de donjon.
//!
//! À la mort du boss final, les combats de boss de la run (même donjon, à la
//! suite, moins de 30 min entre deux) sont repris de l'historique et résumés :
//! le temps du premier boss au boss final, les morts, et pour chaque joueur
//! son DPS et son percentile boss par boss. Les noms des membres du groupe,
//! masqués dans l'historique, sont repris du groupe du moment (par dbid). Le
//! bilan est gardé sur le PC (`a2d_runs.json`, les 40 derniers), rien n'est
//! envoyé.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde_json::{json, Value};

use crate::entity::fight_record::{FightRecord, FightSummary};

const FILE: &str = "a2d_runs.json";
/// Les fiches d'une version plus ancienne sont refaites à la lecture.
const VERSION: u32 = 2;
const KEEP: usize = 40;
/// Plus que ça entre la fin d'un combat de boss et le début du suivant :
/// une autre run.
const GAP_MS: i64 = 30 * 60 * 1000;

fn path(dir: &Path) -> PathBuf {
    dir.join(FILE)
}

fn read_all(dir: &Path) -> Vec<Value> {
    std::fs::read(path(dir))
        .ok()
        .and_then(|b| serde_json::from_slice::<Vec<Value>>(&b).ok())
        .unwrap_or_default()
}

fn write_all(dir: &Path, runs: &[Value]) {
    if let Ok(bytes) = serde_json::to_vec(runs) {
        let tmp = dir.join(format!("{FILE}.tmp"));
        if std::fs::write(&tmp, bytes).is_ok() {
            let _ = std::fs::rename(&tmp, path(dir));
        }
    }
}

fn end_of(s: &FightSummary) -> i64 {
    s.start_time_ms + s.duration_ms.max(0)
}

/// Les combats de la run qui finit (ou passe) par `id`, dans l'ordre.
pub fn run_fights(all: &[FightSummary], id: &str) -> Vec<FightSummary> {
    let mut list: Vec<&FightSummary> = all.iter().filter(|s| !s.is_train && s.dungeon_id != 0).collect();
    list.sort_by_key(|s| s.start_time_ms);
    let Some(at) = list.iter().position(|s| s.id == id) else { return Vec::new() };
    let dungeon = list[at].dungeon_id;
    let is_end = |s: &FightSummary| s.final_boss && s.outcome == "kill";
    let kill = |s: &FightSummary| s.outcome == "kill";
    // Les boss tués dans la run : un boss déjà tué qui revient, c'est une
    // autre run (utile pour un donjon dont on ne connaît pas le boss final).
    let mut killed: Vec<i32> = if kill(list[at]) { vec![list[at].mob_code] } else { Vec::new() };
    // En arrière : même donjon, sans trou de plus de 30 min, et pas au-delà
    // du boss final d'une run précédente.
    let mut first = at;
    while first > 0 {
        let (prev, cur) = (list[first - 1], list[first]);
        if prev.dungeon_id != dungeon || cur.start_time_ms - end_of(prev) > GAP_MS || is_end(prev) {
            break;
        }
        if kill(prev) {
            if killed.contains(&prev.mob_code) {
                break;
            }
            killed.push(prev.mob_code);
        }
        first -= 1;
    }
    // En avant, jusqu'au boss final tué.
    let mut last = at;
    while !is_end(list[last]) && last + 1 < list.len() {
        let (cur, next) = (list[last], list[last + 1]);
        if next.dungeon_id != dungeon || next.start_time_ms - end_of(cur) > GAP_MS || (kill(next) && killed.contains(&next.mob_code)) {
            break;
        }
        if kill(next) {
            killed.push(next.mob_code);
        }
        last += 1;
    }
    list[first..=last].iter().map(|s| (*s).clone()).collect()
}

#[derive(Default)]
struct Player {
    name: String,
    job: String,
    job_id: i32,
    me: bool,
    deaths: u32,
    dmg: i64,
    ms: i64,
    bosses: HashMap<i32, Value>,
}

/// Le bilan, des combats complets de la run. `names` : dbid → nom (le
/// groupe du moment), `me` : ton nom.
pub fn build(records: &[FightRecord], names: &HashMap<String, HashMap<i32, String>>, me_name: &str) -> Option<Value> {
    let last = records.last()?;
    // Les boss dans l'ordre de leur premier essai ; pour chacun, le combat
    // retenu : le dernier tué, sinon le dernier essai.
    let mut order: Vec<i32> = Vec::new();
    let mut chosen: HashMap<i32, &FightRecord> = HashMap::new();
    let mut tries: HashMap<i32, u32> = HashMap::new();
    for r in records {
        if !order.contains(&r.mob_code) {
            order.push(r.mob_code);
        }
        *tries.entry(r.mob_code).or_default() += 1;
        let killed = crate::history::summary::outcome(r) == "kill";
        let keep = match chosen.get(&r.mob_code) {
            Some(prev) => killed || crate::history::summary::outcome(prev) != "kill",
            None => true,
        };
        if keep {
            chosen.insert(r.mob_code, r);
        }
    }
    let mut players: HashMap<String, Player> = HashMap::new();
    // Le nom d'un joueur dans un combat : le vrai si on l'a retrouvé.
    let name_in = |r: &FightRecord, a: &crate::entity::details_context::DetailsActorSummary| -> String {
        if r.local_actor_id == Some(a.actor_id) && !me_name.is_empty() {
            return me_name.to_string();
        }
        names.get(&r.id).and_then(|m| m.get(&a.actor_id)).cloned().unwrap_or_else(|| a.nickname.clone())
    };
    // Un joueur, d'un combat à l'autre : toi, puis son dbid, puis son nom.
    let key_of = |r: &FightRecord, a: &crate::entity::details_context::DetailsActorSummary| {
        if r.local_actor_id == Some(a.actor_id) {
            "me".to_string()
        } else if a.dbid != 0 {
            format!("d{}", a.dbid)
        } else {
            format!("n{}", name_in(r, a))
        }
    };
    // Les morts, sur tous les combats de boss (essais compris).
    for r in records {
        for d in r.details.deaths.iter().flatten() {
            if let Some(a) = r.actors.iter().find(|a| a.actor_id == d.actor_id) {
                players.entry(key_of(r, a)).or_default().deaths += 1;
            }
        }
    }
    let mut bosses = Vec::new();
    for code in &order {
        let r = chosen[code];
        let ms = r.duration_ms.max(1);
        let mut dmg: HashMap<i32, i64> = HashMap::new();
        for s in &r.details.skills {
            *dmg.entry(s.actor_id).or_default() += i64::from(s.dmg.max(0));
        }
        for a in &r.actors {
            let d = dmg.get(&a.actor_id).copied().unwrap_or(0);
            if d <= 0 {
                continue;
            }
            let p = players.entry(key_of(r, a)).or_default();
            let mine = r.local_actor_id == Some(a.actor_id);
            let n = name_in(r, a);
            if p.name.is_empty() || (p.name.contains('*') && !n.contains('*')) {
                p.name = n;
            }
            p.me |= mine;
            if p.job_id == 0 {
                p.job_id = a.job_id;
            }
            if p.job.is_empty() {
                p.job = a.job.clone();
            }
            p.dmg += d;
            p.ms += ms;
            let pct = |x: &Option<crate::ranks::Parse>| x.as_ref().and_then(|p| p.pct);
            p.bosses.insert(
                *code,
                json!({ "dps": d as f64 * 1000.0 / ms as f64, "parse": pct(&a.parse), "parseCp": pct(&a.parse_cp) }),
            );
        }
        bosses.push(json!({
            "mob": code,
            "name": r.boss_name,
            "fightId": r.id,
            "killed": crate::history::summary::outcome(r) == "kill",
            "tries": tries[code],
            "durationMs": r.duration_ms,
            "final": crate::history::summary::of(r).final_boss,
        }));
    }
    let mut rows: Vec<Value> = players
        .into_values()
        .filter(|p| p.dmg > 0)
        .map(|p| {
            let per: serde_json::Map<String, Value> = p.bosses.into_iter().map(|(k, v)| (k.to_string(), v)).collect();
            json!({
                "name": p.name, "job": p.job, "jobId": p.job_id, "me": p.me, "deaths": p.deaths,
                "dps": p.dmg as f64 * 1000.0 / p.ms.max(1) as f64, "bosses": per,
            })
        })
        .collect();
    rows.sort_by(|a, b| b["dps"].as_f64().partial_cmp(&a["dps"].as_f64()).unwrap_or(std::cmp::Ordering::Equal));
    let first = records.first()?;
    let start = first.start_time_ms;
    let end = last.start_time_ms + last.duration_ms.max(0);
    let summary = crate::history::summary::of(last);
    Some(json!({
        "v": VERSION,
        "id": last.id,
        "dungeonId": last.dungeon_id,
        "start": start,
        "end": end,
        "durationMs": end - start,
        "complete": summary.final_boss && summary.outcome == "kill",
        "deaths": rows.iter().map(|r| r["deaths"].as_u64().unwrap_or(0)).sum::<u64>(),
        "groupDps": rows.iter().map(|r| r["dps"].as_f64().unwrap_or(0.0)).sum::<f64>(),
        "bosses": bosses,
        "players": rows,
    }))
}

/// Les vrais pseudos de chaque combat (masqués dans l'historique).
fn names_of(state: &crate::app::AppState, records: &[FightRecord]) -> HashMap<String, HashMap<i32, String>> {
    #[cfg(feature = "online")]
    {
        records.iter().map(|r| (r.id.clone(), crate::chevrerie::names_now(state, r))).collect()
    }
    #[cfg(not(feature = "online"))]
    {
        let _ = (state, records);
        HashMap::new()
    }
}

fn make(state: &crate::app::AppState, id: &str) -> Option<Value> {
    make_run(state, id, false)
}

fn make_run(state: &crate::app::AppState, id: &str, cleared: bool) -> Option<Value> {
    make_run_since(state, id, cleared, None)
}

/// `entered` : l'entrée et la fin de la run d'après le jeu ; les combats
/// d'avant l'entrée n'en sont pas, et le temps de la run est celui du jeu.
fn make_run_since(state: &crate::app::AppState, id: &str, cleared: bool, entered: Option<(i64, i64)>) -> Option<Value> {
    let all = state.fight_history.list_fights();
    let mut fights = run_fights(&all, id);
    if let Some((from, _)) = entered {
        fights.retain(|s| s.start_time_ms >= from - 5_000);
    }
    let me_name = fights.iter().rev().map(|s| s.my_name.clone()).find(|n| !n.is_empty() && !n.contains('*')).unwrap_or_default();
    let records: Vec<FightRecord> = fights.iter().filter_map(|s| state.fight_history.load_fight(&s.id).ok()).collect();
    let mut run = build(&records, &names_of(state, &records), &me_name)?;
    if let Some((from, to)) = entered {
        // Le temps de la run d'après le jeu : de l'entrée à « terminé ».
        if to > from && to - from < 4 * 3_600_000 {
            run["durationMs"] = json!(to - from);
            run["start"] = json!(from);
            run["end"] = json!(to);
            run["gameTime"] = json!(true);
        }
    }
    if cleared {
        // Le jeu a dit « donjon terminé » : la run est finie, et son dernier
        // boss est le boss final, même si nos données ne le connaissent pas.
        run["complete"] = json!(true);
        if let Some(last) = run["bosses"].as_array_mut().and_then(|b| b.last_mut()) {
            last["final"] = json!(true);
        }
    }
    Some(run)
}

/// Garde le bilan et prévient les fenêtres. Faux s'il était déjà fait.
fn keep(app: &tauri::AppHandle, state: &crate::app::AppState, run: Value) -> bool {
    let mut runs = read_all(&state.app_data_dir);
    if runs.iter().any(|x| x["id"] == run["id"] && x["complete"] == run["complete"]) {
        return false;
    }
    let ready = json!({ "id": run["id"], "dungeonId": run["dungeonId"], "durationMs": run["durationMs"], "deaths": run["deaths"] });
    // Une seule fiche par run : le jeu peut annoncer « terminé » plusieurs
    // fois ; la fiche la plus complète (même début, même donjon) remplace.
    runs.retain(|x| x["id"] != run["id"] && !(x["start"] == run["start"] && x["dungeonId"] == run["dungeonId"]));
    runs.insert(0, run);
    runs.truncate(KEEP);
    write_all(&state.app_data_dir, &runs);
    use tauri::Emitter;
    let _ = app.emit("a2d-run-ready", ready);
    true
}

/// Un nouveau donjon que nos données ne connaissent pas encore n'a pas de
/// « boss final » : le bilan se fait alors quand le jeu dit que le donjon
/// est terminé (`00 61`, état 3), une fois le dernier combat enregistré.
pub fn start(app: tauri::AppHandle) {
    tauri::async_runtime::spawn(async move {
        use tauri::Manager;
        let mut done: Option<(u32, i64)> = None;
        let mut since: Option<i64> = None;
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(3)).await;
            let Some(state) = app.try_state::<crate::app::AppState>() else { continue };
            let Some(run) = state.data_storage.dungeon_run() else { continue };
            let key = (run.content, run.time);
            if run.state != 3 || done == Some(key) {
                since = None;
                continue;
            }
            let now = crate::clock::now_ms();
            let first = *since.get_or_insert(now);
            // Le dernier combat s'enregistre quelques secondes après le kill.
            if now - first < 8_000 {
                continue;
            }
            let dungeon = run.content as i32;
            let all = state.fight_history.list_fights();
            let last = all
                .iter()
                .filter(|s| !s.is_train && s.dungeon_id == dungeon && now - end_of(s) < GAP_MS)
                .max_by_key(|s| s.start_time_ms)
                .map(|s| s.id.clone());
            match last {
                Some(id) => {
                    let entered = state
                        .data_storage
                        .dungeon_entered()
                        .filter(|(c, t)| *c == run.content && *t < run.time)
                        .map(|(_, t)| (t, run.time));
                    if let Some(r) = make_run_since(&state, &id, true, entered) {
                        if keep(&app, &state, r) {
                            tracing::info!("bilan de run : donjon {dungeon} terminé ({id})");
                        }
                    }
                    done = Some(key);
                }
                // Rien d'enregistré une minute après : pas de bilan.
                None if now - first > 60_000 => done = Some(key),
                None => {}
            }
        }
    });
}

/// Après l'enregistrement des combats : un boss final tué fait le bilan.
pub fn on_fights_saved(app: &tauri::AppHandle, state: &crate::app::AppState, records: &[FightRecord]) {
    for r in records {
        let s = crate::history::summary::of(r);
        if r.is_train || r.dungeon_id == 0 || !s.final_boss || s.outcome != "kill" {
            continue;
        }
        let Some(run) = make(state, &r.id) else { continue };
        if keep(app, state, run) {
            tracing::info!("bilan de run : donjon {} ({})", r.dungeon_id, r.id);
        }
    }
}

/// Les bilans gardés, le plus récent d'abord.
#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn a2d_runs(app: tauri::AppHandle) -> Result<Vec<Value>, String> {
    use tauri::Manager;
    crate::blocking::HISTORY
        .run(move || {
            let state = app.state::<crate::app::AppState>();
            let mut runs = read_all(&state.app_data_dir);
            // Les fiches faites avant la 2.1.84 (noms masqués, toi en double,
            // deux runs collées) sont refaites une fois.
            let mut changed = false;
            for r in runs.iter_mut() {
                if r["v"] == json!(VERSION) || r["redone"] == json!(VERSION) {
                    continue;
                }
                let id = r["id"].as_str().unwrap_or_default().to_string();
                let complete = r["complete"] == json!(true);
                if let Some(mut fresh) = make_run(&state, &id, complete) {
                    if complete {
                        fresh["complete"] = json!(true);
                    }
                    *r = fresh;
                }
                r["redone"] = json!(VERSION);
                changed = true;
            }
            if changed {
                // Une fiche par run, la plus longue gardée.
                let mut seen: Vec<(Value, Value)> = Vec::new();
                runs.sort_by_key(|r| -r["durationMs"].as_i64().unwrap_or(0));
                runs.retain(|r| {
                    let k = (r["start"].clone(), r["dungeonId"].clone());
                    if seen.contains(&k) { false } else { seen.push(k); true }
                });
                runs.sort_by_key(|r| -r["end"].as_i64().unwrap_or(0));
                write_all(&state.app_data_dir, &runs);
            }
            runs
        })
        .await
}

/// Le bilan de la run d'un combat de l'historique (fait à la demande).
#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn a2d_run_of(app: tauri::AppHandle, id: String) -> Result<Option<Value>, String> {
    use tauri::Manager;
    crate::blocking::HISTORY.run(move || make(&app.state::<crate::app::AppState>(), &id)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(id: &str, dungeon: i32, start: i64, dur: i64, final_boss: bool, outcome: &str) -> FightSummary {
        let mut v: FightSummary = serde_json::from_value(json!({
            "id": id, "bossName": id, "targetId": 1, "startTimeMs": start, "durationMs": dur, "totalDamage": 1, "jobs": []
        }))
        .unwrap();
        v.dungeon_id = dungeon;
        // Un boss par nom (« b2-wipe » est le même boss que « b2 »).
        v.mob_code = id.trim_end_matches("-wipe").bytes().map(i32::from).sum();
        v.final_boss = final_boss;
        v.outcome = outcome.to_string();
        v
    }

    #[test]
    fn a_run_is_the_same_dungeon_in_a_row_up_to_its_final_boss() {
        let min = 60_000;
        let all = vec![
            s("old-final", 600_011, 0, min, true, "kill"),
            s("b1", 600_011, 10 * min, min, false, "kill"),
            s("b2-wipe", 600_011, 15 * min, min, false, "wipe"),
            s("b2", 600_011, 18 * min, min, false, "kill"),
            s("final", 600_011, 25 * min, 2 * min, true, "kill"),
            s("next-run", 600_011, 40 * min, min, false, "kill"),
        ];
        let ids = |v: Vec<FightSummary>| v.into_iter().map(|s| s.id).collect::<Vec<_>>();
        assert_eq!(ids(run_fights(&all, "final")), ["b1", "b2-wipe", "b2", "final"]);
        // Ouvert depuis un boss du milieu : la même run.
        assert_eq!(ids(run_fights(&all, "b2")), ["b1", "b2-wipe", "b2", "final"]);
    }

    fn rec(id: &str, mob: i32, start: i64, dur: i64, killed: bool, hits: &[(i32, i32)], deaths: &[i32]) -> FightRecord {
        let skills: Vec<Value> = hits.iter().map(|(a, d)| json!({"actorId": a, "code": 1, "name": "x", "time": 1, "dmg": d, "multiHitCount": 0, "multiHitDamage": 0, "crit": 0, "parry": 0, "back": 0, "perfect": 0, "double": 0, "smite": 0, "powershard": 0, "regen": 0})).collect();
        let deaths: Vec<Value> = deaths.iter().map(|a| json!({"actorId": a, "tsMs": 1})).collect();
        let mut r: FightRecord = serde_json::from_value(json!({
            "id": id, "bossName": format!("Boss {mob}"), "targetId": 1, "startTimeMs": start, "durationMs": dur, "totalDamage": 1, "jobs": [],
            "details": {"targetId": 1, "maxHp": 0, "totalTargetDamage": 1, "battleTime": dur, "startTime": 0, "skills": skills,
                        "pingHistory": [], "healSkills": [], "deaths": deaths},
            "actors": [
                {"actorId": 1, "nickname": "NeoSimka", "job": "GLADIATOR", "jobId": 11, "dbid": 11,
                 "parse": {"pct": 84, "n": 50, "builtMs": 0}, "parseCp": {"pct": 90, "n": 50, "builtMs": 0}},
                {"actorId": 2, "nickname": "S****", "job": "CLERIC", "jobId": 17, "dbid": 22,
                 "parse": {"pct": 41, "n": 50, "builtMs": 0}}
            ]
        }))
        .unwrap();
        r.mob_code = mob;
        r.dungeon_id = 600_011;
        r.local_actor_id = Some(1);
        r.killed = Some(killed);
        r
    }

    #[test]
    fn the_report_keeps_each_boss_kill_the_deaths_and_the_real_names() {
        let s = 1000;
        let records = vec![
            rec("a", 100, 0, 10 * s, true, &[(1, 1_000_000), (2, 500_000)], &[]),
            rec("b-wipe", 200, 60 * s, 5 * s, false, &[(1, 100_000)], &[2]),
            rec("b", 200, 120 * s, 20 * s, true, &[(1, 3_000_000), (2, 1_000_000)], &[2]),
        ];
        let names: HashMap<String, HashMap<i32, String>> =
            ["a", "b-wipe", "b"].iter().map(|id| (id.to_string(), HashMap::from([(2, "Sailor".to_string())]))).collect();
        let run = build(&records, &names, "NeoSimka").unwrap();
        assert_eq!(run["durationMs"], 140 * s);
        assert_eq!(run["bosses"].as_array().unwrap().len(), 2);
        assert_eq!(run["bosses"][1]["tries"], 2);
        assert_eq!(run["bosses"][1]["fightId"], "b");
        let me = &run["players"][0];
        assert_eq!((me["name"].as_str(), me["me"].as_bool()), (Some("NeoSimka"), Some(true)));
        // (1M + 3M) sur 30 s de boss tués.
        assert_eq!(me["dps"].as_f64().unwrap().round(), 133_333.0);
        assert_eq!(me["bosses"]["200"]["parseCp"], 90);
        let other = &run["players"][1];
        assert_eq!(other["name"], "Sailor");
        assert_eq!(other["deaths"], 2);
        assert_eq!(run["deaths"], 2);
    }

    #[test]
    fn you_stay_one_row_even_when_your_dbid_is_missing_in_a_fight() {
        let s = 1000;
        let mut b = rec("b", 200, 60 * s, 10 * s, true, &[(1, 1_000_000)], &[]);
        b.actors[0].dbid = 0;
        let records = vec![rec("a", 100, 0, 10 * s, true, &[(1, 1_000_000)], &[]), b];
        let run = build(&records, &HashMap::new(), "NeoSimka").unwrap();
        let mine: Vec<_> = run["players"].as_array().unwrap().iter().filter(|p| p["name"] == "NeoSimka").collect();
        assert_eq!(mine.len(), 1);
        assert_eq!(mine[0]["jobId"], 11);
    }

    #[test]
    fn a_boss_killed_again_starts_a_new_run_when_the_final_boss_is_unknown() {
        let min = 60_000;
        let mut v = vec![
            s("r1-a", 610_120, 0, min, false, "kill"),
            s("r1-b", 610_120, 10 * min, min, false, "kill"),
            s("r2-a", 610_120, 15 * min, min, false, "kill"),
            s("r2-b", 610_120, 25 * min, min, false, "kill"),
        ];
        v[0].mob_code = 1;
        v[1].mob_code = 2;
        v[2].mob_code = 1;
        v[3].mob_code = 2;
        let ids = |v: Vec<FightSummary>| v.into_iter().map(|s| s.id).collect::<Vec<_>>();
        assert_eq!(ids(run_fights(&v, "r2-b")), ["r2-a", "r2-b"]);
        assert_eq!(ids(run_fights(&v, "r1-a")), ["r1-a", "r1-b"]);
    }

    #[test]
    fn another_dungeon_or_a_long_break_starts_a_new_run() {
        let min = 60_000;
        let all = vec![
            s("other", 600_001, 0, min, false, "kill"),
            s("b1", 600_011, 5 * min, min, false, "kill"),
            s("late", 600_011, 80 * min, min, true, "kill"),
        ];
        let ids = |v: Vec<FightSummary>| v.into_iter().map(|s| s.id).collect::<Vec<_>>();
        assert_eq!(ids(run_fights(&all, "late")), ["late"]);
        assert_eq!(ids(run_fights(&all, "b1")), ["b1"]);
    }
}
