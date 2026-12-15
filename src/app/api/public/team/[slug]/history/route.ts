import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { eq, inArray } from "drizzle-orm";
import { loadGroup, matchDate } from "@/lib/stats";
import { seasonsAll, groupsOf } from "@/lib/records";

export const dynamic = "force-dynamic";

const nameKey = (s: string) => s.trim().toLowerCase();

/** Public all-time history of a club across seasons (teams matched by name): every played match plus career totals of its players. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const team = db.select().from(schema.teams).where(eq(schema.teams.slug, slug)).get();
  if (!team) return NextResponse.json({ error: "not found" }, { status: 404 });
  const key = nameKey(team.name);
  const seasons = seasonsAll();
  const tinfo = (t: typeof team) => ({ id: t.id, name: t.name, slug: t.slug, short: t.short, logo: t.logo ? `/uploads/${t.logo}` : null });
  const teamIds: number[] = [];
  const matches: { id: number; season: string; group: string; round: number; date: string; home: ReturnType<typeof tinfo>; away: ReturnType<typeof tinfo>; homeGoals: number; awayGoals: number; mineHome: boolean }[] = [];
  for (const s of seasons) for (const g of groupsOf(s.id)) {
    const data = loadGroup(g.id);
    const me = data.teams.find((t) => nameKey(t.name) === key);
    if (!me) continue;
    teamIds.push(me.id);
    for (const m of data.matches) {
      if (!((m.status === "played" || m.status === "walkover") && m.homeGoals != null && m.awayGoals != null)) continue;
      if (m.homeId !== me.id && m.awayId !== me.id) continue;
      matches.push({ id: m.id, season: s.name, group: g.name, round: m.round.number, date: matchDate(m), home: tinfo(m.home), away: tinfo(m.away), homeGoals: m.homeGoals, awayGoals: m.awayGoals, mineHome: m.homeId === me.id });
    }
  }
  matches.sort((a, b) => a.date.localeCompare(b.date) || a.round - b.round);
  // career totals of the club's players across seasons (same person = same surname + name + date of birth)
  const players = teamIds.length ? db.select().from(schema.players).where(inArray(schema.players.teamId, teamIds)).all() : [];
  const pids = players.map((p) => p.id);
  const mids = matches.map((m) => m.id);
  const evs = pids.length && mids.length ? db.select().from(schema.events).where(inArray(schema.events.matchId, mids)).all().filter((e) => pids.includes(e.playerId)) : [];
  const apps = pids.length && mids.length ? db.select().from(schema.appearances).where(inArray(schema.appearances.matchId, mids)).all().filter((a) => a.entered && pids.includes(a.playerId)) : [];
  const pkey = (p: typeof players[number]) => `${p.surname}|${p.name}|${p.dob ?? ""}`.toLowerCase();
  const agg = new Map<string, { id: number; name: string; surname: string; dorsal: number | null; position: string; photo: string | null; active: boolean; seasons: Set<string>; goals: number; pen: number; assists: number; pj: number; yellows: number; reds: number }>();
  const byId = new Map(players.map((p) => [p.id, p]));
  const seasonOf = new Map<number, string>();
  for (const s of seasons) for (const g of groupsOf(s.id)) for (const t of loadGroup(g.id).teams) if (teamIds.includes(t.id)) for (const p of players) if (p.teamId === t.id) seasonOf.set(p.id, s.name);
  const get = (p: typeof players[number]) => {
    const k = pkey(p);
    if (!agg.has(k)) agg.set(k, { id: p.id, name: p.name, surname: p.surname, dorsal: p.dorsal, position: p.position, photo: p.photo ? `/uploads/${p.photo}` : null, active: p.active, seasons: new Set(), goals: 0, pen: 0, assists: 0, pj: 0, yellows: 0, reds: 0 });
    const a = agg.get(k)!;
    if (p.id > a.id) { a.id = p.id; a.dorsal = p.dorsal; a.position = p.position; a.active = p.active; a.photo = p.photo ? `/uploads/${p.photo}` : null; }
    a.seasons.add(seasonOf.get(p.id) ?? "");
    return a;
  };
  for (const p of players) get(p);
  for (const e of evs) { const p = byId.get(e.playerId); if (!p) continue; const a = get(p); if (e.type === "gol" || e.type === "gol_pen") a.goals++; if (e.type === "gol_pen") a.pen++; if (e.type === "groga" || e.type === "segona_groga") a.yellows++; if (e.type === "vermella" || e.type === "segona_groga") a.reds++; if (e.assistId) { const ap = byId.get(e.assistId); if (ap) get(ap).assists++; } }
  for (const ap of apps) { const p = byId.get(ap.playerId); if (p) get(p).pj++; }
  const career = [...agg.values()].map((a) => ({ ...a, seasons: [...a.seasons].filter(Boolean).sort() })).filter((a) => a.pj + a.goals > 0).sort((a, b) => b.goals - a.goals || b.pj - a.pj);
  return NextResponse.json({ team: tinfo(team), seasons: seasons.map((s) => s.name), matches, career, generatedAt: new Date().toISOString() },
    { headers: { "cache-control": "public, max-age=300", "access-control-allow-origin": "*" } });
}
