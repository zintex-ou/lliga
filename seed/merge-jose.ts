// Remove the duplicate "José Franco Rodríguez" (created by the scorers sync) — he is Franco Rodríguez Delyhonny.
import { db, schema } from "../src/db";
import { eq, and, like } from "drizzle-orm";
const fog = db.select().from(schema.teams).all().find((t) => /fogars/i.test(t.name))!;
const dup = db.select().from(schema.players).where(and(eq(schema.players.teamId, fog.id), like(schema.players.name, "%José%"), like(schema.players.surname, "Franco Rodr%"))).all().find((p) => !/Delyhonny/i.test(p.surname));
const real = db.select().from(schema.players).where(and(eq(schema.players.teamId, fog.id), like(schema.players.surname, "%Delyhonny%"))).get();
if (!dup || !real) throw new Error(`dup=${dup?.id} real=${real?.id}`);
const evs = db.select().from(schema.events).where(eq(schema.events.playerId, dup.id)).all();
const auto = evs.filter((e) => e.sort >= 100), manual = evs.filter((e) => e.sort < 100);
for (const e of auto) db.delete(schema.events).where(eq(schema.events.id, e.id)).run(); // duplicates of Franco's goals
for (const e of manual) db.update(schema.events).set({ playerId: real.id }).where(eq(schema.events.id, e.id)).run();
db.update(schema.events).set({ assistId: real.id }).where(eq(schema.events.assistId, dup.id)).run();
db.delete(schema.appearances).where(eq(schema.appearances.playerId, dup.id)).run();
db.delete(schema.players).where(eq(schema.players.id, dup.id)).run();
console.log(`✓ removed ${dup.name} ${dup.surname} (#${dup.id}): ${auto.length} auto goals dropped, ${manual.length} moved to ${real.name} ${real.surname}`);
