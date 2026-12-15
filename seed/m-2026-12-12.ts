// Match of 12 Dec 2026: CF Fogars Veterans drew 1-1. Goal Franco (assist Stoiachenko), 57th minute. Lineup included. Re-runnable.
import { db, schema } from "../src/db";
import { eq, and, inArray } from "drizzle-orm";

const DATE = "2026-12-12", OURS = 1, THEIRS = 1;
// [scorer, type, minute, assist]
const GOALS: [string, "gol" | "gol_pen", number | null, string | null][] = [
  ["Franco Rodriguez", "gol", 57, "Stoiachenko"],
];
// [player, type, minute]
const CARDS: [string, "groga" | "vermella" | "segona_groga", number | null][] = [["Zinchenko", "groga", null], ["Stoiachenko", "groga", null], ["Hlot", "groga", null], ["Hlot", "segona_groga", null], ["Delgado", "groga", null], ["Clarke", "groga", null], ["Jhoan", "groga", null]];
const TITULARS = ["Zinchenko", "Jhoan", "Farafontov", "Delgado", "Stoiachenko", "Coloma", "Zamora", "Miquel Balleste", "Oscar Balleste", "Hlot", "Franco Rodriguez"];
const SUPLENTS = ["Cuerva", "Clarke"]; // entered
const BENCH = ["Lopez Fernandez", "Ezequiel", "Segui", "Errouchani", "Reutsa"]; // did not play
const CONCEDED: Record<string, number> = { Zinchenko: THEIRS };

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const fog = db.select().from(schema.teams).all().find((t) => /fogars/i.test(t.name))!;
const rounds = db.select().from(schema.rounds).where(eq(schema.rounds.groupId, fog.groupId)).all();
const rid = new Map(rounds.map((r) => [r.id, r]));
const ours = db.select().from(schema.matches).where(inArray(schema.matches.roundId, rounds.map((r) => r.id))).all().filter((x) => x.homeId === fog.id || x.awayId === fog.id);
const m = ours.find((x) => (x.date ?? rid.get(x.roundId)!.date) === DATE);
if (!m) throw new Error(`no Fogars match on ${DATE}; dates: ${ours.map((x) => `J${rid.get(x.roundId)!.number}=${x.date ?? rid.get(x.roundId)!.date}`).join(", ")}`);
const home = m.homeId === fog.id;
const opp = db.select().from(schema.teams).where(eq(schema.teams.id, home ? m.awayId : m.homeId)).get()!;
console.log(`J${rid.get(m.roundId)!.number} match ${m.id}: ${home ? fog.name : opp.name} vs ${home ? opp.name : fog.name} (${m.status}, ${m.homeGoals ?? "-"}-${m.awayGoals ?? "-"})`);
db.update(schema.matches).set({ status: "played", homeGoals: home ? OURS : THEIRS, awayGoals: home ? THEIRS : OURS, updatedAt: new Date().toISOString() }).where(eq(schema.matches.id, m.id)).run();

const squad = db.select().from(schema.players).where(eq(schema.players.teamId, fog.id)).all();
const find = (frag: string) => { const h = squad.filter((x) => norm(`${x.name} ${x.surname}`).includes(norm(frag))); if (h.length !== 1) { console.log(`✗ ${frag}: ${h.length} matches (${h.map((p) => `${p.name} ${p.surname}`).join(", ")})`); return null; } return h[0]; };
const del = db.delete(schema.events).where(and(eq(schema.events.matchId, m.id), inArray(schema.events.type, ["gol", "gol_pen"]))).run();
console.log("removed goal events:", del.changes);
GOALS.forEach(([who, type, minute, asst], i) => {
  const p = find(who), a = asst ? find(asst) : null;
  if (!p) return;
  db.insert(schema.events).values({ matchId: m.id, playerId: p.id, type, minute, assistId: a?.id ?? null, sort: i }).run();
  console.log("✓ goal", i + 1, `${p.name} ${p.surname}`, type, a ? `(${a.name} ${a.surname})` : "");
});
const squadIds = squad.map((p) => p.id);
db.delete(schema.events).where(and(eq(schema.events.matchId, m.id), inArray(schema.events.type, ["groga", "vermella", "segona_groga"]), inArray(schema.events.playerId, squadIds))).run();
CARDS.forEach(([who, type, minute], i) => { const p = find(who); if (!p) return; db.insert(schema.events).values({ matchId: m.id, playerId: p.id, type, minute, sort: 50 + i }).run(); console.log("✓ card", `${p.name} ${p.surname}`, type); });
const rows = [...TITULARS.map((f) => ({ f, role: "titular", entered: true })), ...SUPLENTS.map((f) => ({ f, role: "suplent", entered: true })), ...BENCH.map((f) => ({ f, role: "suplent", entered: false }))].map((x) => ({ ...x, p: find(x.f) })).filter((x) => x.p);
db.delete(schema.appearances).where(and(eq(schema.appearances.matchId, m.id), inArray(schema.appearances.playerId, squad.map((p) => p.id)))).run();
for (const r of rows) { db.insert(schema.appearances).values({ matchId: m.id, playerId: r.p!.id, role: r.role, entered: r.entered, conceded: CONCEDED[r.f] ?? null }).run(); console.log(`✓ ${r.role === "titular" ? "T" : r.entered ? "S" : "-"} ${r.p!.name} ${r.p!.surname}`); }
console.log(`done: ${home ? OURS : THEIRS}-${home ? THEIRS : OURS}, ${rows.length} players`);
