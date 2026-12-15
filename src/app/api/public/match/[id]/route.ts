import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";
import { matchDetails, matchDate, loadGroup, standings } from "@/lib/stats";
import { headToHead } from "@/lib/records";

export const dynamic = "force-dynamic";

type P = { id: number; name: string; surname: string; teamId: number; dorsal: number | null; position: string; photo: string | null };
/** "Josep Lluis Coloma Martos" → "J. L. Coloma" */
const short = (p: P | undefined) => (p ? `${p.name.trim().split(/\s+/).filter(Boolean).map((w) => w[0] + ".").join(" ")} ${p.surname.trim().split(/\s+/)[0]}`.trim() : null);
const full = (p: P | undefined) => (p ? `${p.name} ${p.surname}`.trim() : null);

/** Public read-only match sheet for club sites: both teams' events and lineups, referee, head-to-head. Drafts are hidden. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = matchDetails(Number(id));
  if (!d) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { match: m, apps, events, players } = d;
  const played = (m.status === "played" || m.status === "walkover") && m.published;
  const tinfo = (t: typeof m.home) => ({ id: t.id, name: t.name, slug: t.slug, short: t.short, logo: t.logo ? `/uploads/${t.logo}` : null, town: t.town, field: t.field });
  const pinfo = (p: P) => ({ id: p.id, name: p.name, surname: p.surname, dorsal: p.dorsal, position: p.position, photo: p.photo ? `/uploads/${p.photo}` : null });
  const lineup = (teamId: number) => {
    const list = apps.map((a) => ({ a, p: players.get(a.playerId) as P | undefined })).filter((x): x is { a: typeof x.a; p: P } => !!x.p && x.p.teamId === teamId);
    const byDorsal = (x: { p: P }, y: { p: P }) => (x.p.dorsal ?? 999) - (y.p.dorsal ?? 999);
    const row = (x: { a: typeof apps[number]; p: P }) => ({ ...pinfo(x.p), entered: x.a.entered, conceded: x.a.conceded });
    return { titulars: list.filter((x) => x.a.role === "titular").sort(byDorsal).map(row), suplents: list.filter((x) => x.a.role !== "titular").sort(byDorsal).map(row) };
  };
  // recent form of both teams in this group (last 5 played, newest first) and their table position
  const group = loadGroup(m.home.groupId);
  const form = (teamId: number) => group.matches
    .filter((x) => (x.homeId === teamId || x.awayId === teamId) && (x.status === "played" || x.status === "walkover") && x.homeGoals != null && x.id !== m.id && matchDate(x) <= matchDate(m))
    .sort((a, b) => matchDate(b).localeCompare(matchDate(a)) || b.round.number - a.round.number).slice(0, 5)
    .map((x) => { const home = x.homeId === teamId; const gf = home ? x.homeGoals! : x.awayGoals!, ga = home ? x.awayGoals! : x.homeGoals!; return { id: x.id, round: x.round.number, date: matchDate(x), home: tinfo(x.home), away: tinfo(x.away), homeGoals: x.homeGoals, awayGoals: x.awayGoals, r: gf > ga ? "W" : gf < ga ? "L" : "D" }; });
  const table = standings(m.home.groupId);
  const before = played && m.round.number > 1 ? standings(m.home.groupId, m.round.number - 1) : null; // table before this round, for "moved up/down"
  const pos = (teamId: number) => { const i = table.findIndex((r) => r.team.id === teamId); const r = table[i]; const pi = before ? before.findIndex((x) => x.team.id === teamId) : -1; return r ? { pos: i + 1, pj: r.pj, pts: r.pts, gf: r.gf, gc: r.gc, prevPos: pi >= 0 ? pi + 1 : null } : null; };
  const referee = m.refereeId ? db.select().from(schema.referees).where(eq(schema.referees.id, m.refereeId)).get()?.name ?? null : null;
  const h2h = headToHead(m.home, m.away);
  return NextResponse.json({
    id: m.id, round: m.round.number, date: matchDate(m), time: m.time, field: m.field || m.home.field, status: m.status, notes: m.notes, played,
    home: tinfo(m.home), away: tinfo(m.away), homeGoals: played ? m.homeGoals : null, awayGoals: played ? m.awayGoals : null, referee,
    events: played ? events.map((e) => {
      const p = players.get(e.playerId) as P | undefined, a = e.assistId ? (players.get(e.assistId) as P | undefined) : undefined;
      return { id: e.id, type: e.type, minute: e.minute, teamId: p?.teamId ?? null, playerId: e.playerId, player: full(p), playerShort: short(p), assistId: e.assistId, assist: full(a), assistShort: short(a) };
    }) : [],
    lineups: played ? { home: lineup(m.homeId), away: lineup(m.awayId) } : null,
    form: { home: form(m.homeId), away: form(m.awayId) }, table: { home: pos(m.homeId), away: pos(m.awayId), teams: table.length },
    h2h: {
      wins: { home: h2h.meetings.length ? h2h.wa : 0, away: h2h.wb, draws: h2h.d }, goals: { home: h2h.ga, away: h2h.gb },
      meetings: h2h.meetings.filter((x) => x.id !== m.id).slice(0, 8).map((x) => ({ id: x.id, season: x.season.name, date: matchDate(x), home: tinfo(x.home), away: tinfo(x.away), homeGoals: x.homeGoals, awayGoals: x.awayGoals })),
    },
  }, { headers: { "cache-control": "public, max-age=120", "access-control-allow-origin": "*" } });
}
