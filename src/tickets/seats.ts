import type { Db, Tx } from '../db.js';
import type { EventRow } from '../events/service.js';

/** R05: ocupadas = pendentes + confirmados. */
export async function occupiedSeats(q: Db | Tx, eventId: string): Promise<number> {
  const { rows } = await q.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')",
    [eventId],
  );
  return rows[0]!.n;
}

/** R05: disponíveis = lotação − ocupadas; evento cancelado = 0. */
export async function availableSeats(q: Db | Tx, event: Pick<EventRow, 'id' | 'capacity' | 'status'>): Promise<number> {
  if (event.status === 'cancelled') return 0;
  return Math.max(0, event.capacity - (await occupiedSeats(q, event.id)));
}

export async function availableSeatsByEvent(
  db: Db,
  events: ReadonlyArray<Pick<EventRow, 'id' | 'capacity' | 'status'>>,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!events.length) return out;
  const { rows } = await db.query<{ eventId: string; n: number }>(
    `SELECT event_id AS "eventId", count(*)::int AS n FROM tickets
      WHERE event_id = ANY($1) AND status IN ('pending', 'confirmed') GROUP BY event_id`,
    [events.map((e) => e.id)],
  );
  const occupied = new Map(rows.map((r) => [r.eventId, r.n]));
  for (const e of events) out.set(e.id, e.status === 'cancelled' ? 0 : Math.max(0, e.capacity - (occupied.get(e.id) ?? 0)));
  return out;
}
