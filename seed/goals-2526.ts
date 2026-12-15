// Season 2025-26 goals of CF Fogars Veterans from the old league site's scorer table (Wayback snapshot of 2026-06-08; Zinchenko and Andreev corrected to 7 from the club's own count).
// Players are linked to this season's identities (same name/surname/dob) so career totals merge; goals are spread over the
// season's matches as automatic events (sort >= 100, no minute) exactly like the live scorer sync does. Re-runnable.
import { db, schema } from "../src/db";
import { eq, and, inArray, gte } from "drizzle-orm";

const SEASON = "2025-26";
// [goals, fragment of the current-season player to link to (null = not in the current squad), name, surname]
const ROWS: [number, string | null, string, string][] = [
  [24, null, "Didac", "Filigrana Berruezo"],
  [11, "Balleste Da Silva", "Miquel", "Balleste Da Silva"],
  [7, "Zinchenko", "Ievgen", "Zinchenko"],
  [6, "Chaara", "Younes", "Chaara"],
  [4, null, "Miroslav", "Tynkaliuk"],
  [5, "Reutsa", "Denys", "Reutsa"],
  [4, "Tiurin", "Mykhailo", "Tiurin"],
  [3, "Stoiachenko", "Dmytro", "Stoiachenko"],
  [3, null, "Nikita", "Kuno"],
  [3, "Hlot", "Viacheslav", "Hlot"],
  [3, null, "Santiago Leonnel", "Aguirre"],
  [7, "Andreev", "Alexander", "Andreev"],
  [2, "Padaliuk", "Oleksandr", "Padaliuk"],
  [2, "Ignatov", "Krasimir", "Ignatov"],
  [2, "Ait Belqass", "Abdelkarim", "Ait Belqass"],
  [1, null, "Maxim", "Solomatin"],
  [1, "Farafontov", "Vitalii", "Farafontov"],
  [1, "Ezequiel", "Cristian Ezequiel", "Martínez"],
  [1, "Segui", "Francisco", "Segui Martin"],
  [3, "Clarke", "Jake", "Clarke Pulido"],
];

// goals known match by match (last round, from the club): [match date, scorer fragments in order]; an own goal by the opponent is left without scorer
const FIXED: [string, string[]][] = [["2026-06-06", ["Balleste Da Silva", "Chaara", "Clarke", "Andreev", "Andreev"]], ["2026-06-13", ["Reutsa", "Clarke", "Andreev", "Zinchenko"]]];

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const season = db.select().from(schema.seasons).where(eq(schema.seasons.name, SEASON)).get();
if (!season) throw new Error(`season ${SEASON} not found`);
const groups = db.select().from(schema.groups).where(eq(schema.groups.seasonId, season.id)).all();
const teams = db.select().from(schema.teams).where(inArray(schema.teams.groupId, groups.map((g) => g.id))).all();
const fog = teams.find((t) => /fogars/i.test(t.name));
if (!fog) throw new Error("Fogars team not found in season");
const active = db.select().from(schema.seasons).where(eq(schema.seasons.active, true)).get()!;
const curGroups = db.select().from(schema.groups).where(eq(schema.groups.seasonId, active.id)).all();
const curFog = db.select().from(schema.teams).where(inArray(schema.teams.groupId, curGroups.map((g) => g.id))).all().find((t) => /fogars/i.test(t.name))!;
const curSquad = db.select().from(schema.players).where(eq(schema.players.teamId, curFog.id)).all();
const squad = () => db.select().from(schema.players).where(eq(schema.players.teamId, fog.id)).all();

// 1. players of the 2025-26 team
const playerFor = (row: (typeof ROWS)[number]) => {
  const [, frag, name, surname] = row;
  const cur = frag ? curSquad.filter((p) => norm(`${p.name} ${p.surname}`).includes(norm(frag))) : [];
  if (frag && cur.length !== 1) throw new Error(`${frag}: ${cur.length} matches in current squad`);
  const src = cur[0] ?? { name, surname, dob: null as string | null, position: "MIG" };
  const key = (p: { name: string; surname: string; dob: string | null }) => norm(`${p.surname}|${p.name}|${p.dob ?? ""}`);
  const existing = squad().find((p) => key(p) === key(src) || norm(`${p.name} ${p.surname}`) === norm(`${src.name} ${src.surname}`));
  if (existing) {
    if (key(existing) !== key(src)) db.update(schema.players).set({ name: src.name, surname: src.surname, dob: src.dob }).where(eq(schema.players.id, existing.id)).run();
    return existing.id;
  }
  const r = db.insert(schema.players).values({ teamId: fog.id, name: src.name, surname: src.surname, dob: src.dob, position: src.position, active: false }).run();
  console.log("+ player", src.name, src.surname);
  return Number(r.lastInsertRowid);
};
const ids = ROWS.map((r) => ({ goals: r[0], pid: playerFor(r), label: `${r[2]} ${r[3]}` }));

// 2. matches of the season with free goal capacity (our goals minus already attributed goals)
const rounds = db.select().from(schema.rounds).where(inArray(schema.rounds.groupId, groups.map((g) => g.id))).all();
const rid = new Map(rounds.map((r) => [r.id, r]));
const matches = db.select().from(schema.matches).where(inArray(schema.matches.roundId, rounds.map((r) => r.id))).all()
  .filter((m) => (m.homeId === fog.id || m.awayId === fog.id) && (m.status === "played" || m.status === "walkover") && m.homeGoals != null)
  .sort((a, b) => (a.date ?? rid.get(a.roundId)!.date).localeCompare(b.date ?? rid.get(b.roundId)!.date));
const ourIds = squad().map((p) => p.id);
// drop previous automatic goals of ours in this season (sort >= 100) so the script can be re-run
const del = db.delete(schema.events).where(and(inArray(schema.events.matchId, matches.map((m) => m.id)), inArray(schema.events.playerId, ourIds), gte(schema.events.sort, 100))).run();
console.log(`removed ${del.changes} previous automatic goals`);
const cap = new Map<number, number>();
for (const m of matches) {
  const ours = m.homeId === fog.id ? m.homeGoals! : m.awayGoals!;
  const have = db.select().from(schema.events).where(and(eq(schema.events.matchId, m.id), inArray(schema.events.playerId, ourIds), inArray(schema.events.type, ["gol", "gol_pen"]))).all().length;
  cap.set(m.id, Math.max(0, ours - have));
}
const total = [...cap.values()].reduce((a, b) => a + b, 0), want = ids.reduce((a, x) => a + x.goals, 0);
console.log(`season ${SEASON}: ${matches.length} matches, ${total} goals without scorer, ${want} goals in the table`);

// 3a. goals with a known match first
let sort = 100, placed = 0, pending = 0;
for (const [date, who] of FIXED) {
  const m = matches.find((x) => (x.date ?? rid.get(x.roundId)!.date) === date);
  if (!m) { console.log(`? no match on ${date}`); continue; }
  for (const frag of who) {
    const row = ids.find((x) => norm(x.label).includes(norm(frag)));
    if (!row || row.goals <= 0 || (cap.get(m.id) ?? 0) <= 0) { console.log(`? ${frag} on ${date}: no goal left to place`); continue; }
    db.insert(schema.events).values({ matchId: m.id, playerId: row.pid, type: "gol", minute: null, assistId: null, sort: sort++ }).run();
    row.goals--; cap.set(m.id, cap.get(m.id)! - 1); placed++;
  }
}
// 3b. spread the rest: each scorer's goals go to successive matches with capacity (round-robin over the season)
const order = matches.map((m) => m.id);
let cursor = 0;
for (const { goals, pid, label } of ids) {
  let left = goals;
  for (let tries = 0; left > 0 && tries < order.length; tries++) {
    const mid = order[cursor % order.length]; cursor++;
    const c = cap.get(mid) ?? 0;
    if (c <= 0) continue;
    db.insert(schema.events).values({ matchId: mid, playerId: pid, type: "gol", minute: null, assistId: null, sort: sort++ }).run();
    cap.set(mid, c - 1); left--; placed++;
    tries = -1; // keep going while there is capacity somewhere
    if (left === 0) break;
  }
  if (left > 0) { pending += left; console.log(`? ${label}: ${left} goal(s) without a match to put them in`); }
}
console.log(`done: ${placed} goals placed, ${pending} pending, ${[...cap.values()].reduce((a, b) => a + b, 0)} still without scorer`);
