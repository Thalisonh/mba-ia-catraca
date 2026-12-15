import type { Db } from '../db.js';
import { addEditCheck } from '../events/service.js';
import { TICKET_COLUMNS, type Ticket } from './model.js';
import { occupiedSeats } from './seats.js';

export * from './model.js';
export * from './purchase.js';
export * from './seats.js';
export { resolveDueTickets, startGatewayWorker, gatewayPlan } from './gateway.js';

let registered = false;

/** Registra em F2 a regra de lotação (R03). Idempotente. */
export function registerPurchaseEngine(): void {
  if (registered) return;
  registered = true;
  addEditCheck(async (tx, current, next) => {
    const occupied = await occupiedSeats(tx, current.id);
    return next.capacity < occupied
      ? `A lotação não pode ser menor que as vagas ocupadas (${occupied}).`
      : null;
  });
}

export async function getTicket(db: Db, ticketId: string): Promise<Ticket | null> {
  const { rows } = await db.query<Ticket>(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE id = $1`, [ticketId]);
  return rows[0] ?? null;
}

export interface UserTicket extends Ticket {
  eventName: string;
  eventStartsAt: Date;
}

export async function listUserTickets(db: Db, userId: string): Promise<UserTicket[]> {
  const { rows } = await db.query<UserTicket>(
    `SELECT t.id, t.event_id AS "eventId", t.user_id AS "userId", t.buyer_email AS "buyerEmail", t.code, t.status,
            t.checked_in AS "checkedIn", t.price_cents AS "priceCents", e.name AS "eventName", e.starts_at AS "eventStartsAt"
       FROM tickets t JOIN events e ON e.id = t.event_id
      WHERE t.user_id = $1 ORDER BY t.created_at DESC`,
    [userId],
  );
  return rows;
}
