import { withTx, type Db } from '../db.js';
import type { EventRow } from '../events/service.js';

/** Mensagens de R10, na ordem em que as condições são avaliadas. */
export const CHECKIN_MESSAGES = {
  invalid: 'Ingresso inválido para este evento',
  eventCancelled: 'Evento cancelado',
  notConfirmed: 'Ingresso não confirmado',
  alreadyUsed: 'Ingresso já utilizado',
  ok: 'Entrada liberada',
} as const;

export type CheckinOutcome = keyof typeof CHECKIN_MESSAGES;

export interface CheckinResult {
  outcome: CheckinOutcome;
  message: (typeof CHECKIN_MESSAGES)[CheckinOutcome];
}

function result(outcome: CheckinOutcome): CheckinResult {
  return { outcome, message: CHECKIN_MESSAGES[outcome] };
}

/** Normaliza o código digitado na portaria: sem espaços nas pontas e em maiúsculas. */
export function normalizeCode(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toUpperCase() : '';
}

/**
 * Check-in por código (R10). Numa transação, lê o evento com FOR SHARE (o cancelamento,
 * que trava o evento com FOR UPDATE, espera ou é visto) e o ingresso com FOR UPDATE
 * (dois porteiros com o mesmo código não liberam duas vezes). Vale a primeira condição verdadeira:
 * 1. código inexistente ou de outro evento; 2. evento cancelado; 3. ingresso não confirmado;
 * 4. já utilizado; 5. libera e marca checked_in.
 */
export async function checkIn(db: Db, eventId: string, rawCode: unknown): Promise<CheckinResult> {
  const code = normalizeCode(rawCode);
  return withTx(db, async (tx) => {
    const ev = await tx.query<{ status: EventRow['status'] }>('SELECT status FROM events WHERE id = $1 FOR SHARE', [eventId]);
    const event = ev.rows[0];
    if (!event || !code) return result('invalid');

    const t = await tx.query<{ id: string; status: string; checkedIn: boolean }>(
      `SELECT id, status, checked_in AS "checkedIn" FROM tickets WHERE code = $1 AND event_id = $2 FOR UPDATE`,
      [code, eventId],
    );
    const ticket = t.rows[0];
    if (!ticket) return result('invalid');
    if (event.status === 'cancelled') return result('eventCancelled');
    if (ticket.status !== 'confirmed') return result('notConfirmed');
    if (ticket.checkedIn) return result('alreadyUsed');

    await tx.query('UPDATE tickets SET checked_in = true, updated_at = now() WHERE id = $1', [ticket.id]);
    return result('ok');
  });
}

export interface EventDashboard {
  confirmed: number;
  pending: number;
  checkedIn: number;
  availableSeats: number;
  revenueCents: number;
  refunded: number;
}

/**
 * Painel do evento (R12) numa única consulta agregada sobre todos os ingressos do evento
 * (vitrine e API). Receita = soma do preço gravado em cada ingresso confirmado (F3-AC6).
 * Vagas disponíveis seguem R05 (mesma regra de availableSeats): lotação − (pendentes + confirmados),
 * 0 em evento cancelado.
 */
export async function eventDashboard(db: Db, event: Pick<EventRow, 'id' | 'capacity' | 'status'>): Promise<EventDashboard> {
  const { rows } = await db.query<Omit<EventDashboard, 'availableSeats'>>(
    `SELECT count(*) FILTER (WHERE status = 'confirmed')::int AS confirmed,
            count(*) FILTER (WHERE status = 'pending')::int AS pending,
            count(*) FILTER (WHERE status = 'confirmed' AND checked_in)::int AS "checkedIn",
            count(*) FILTER (WHERE status = 'refunded')::int AS refunded,
            COALESCE(sum(price_cents) FILTER (WHERE status = 'confirmed'), 0)::bigint AS "revenueCents"
       FROM tickets WHERE event_id = $1`,
    [event.id],
  );
  const r = rows[0]!;
  const availableSeats = event.status === 'cancelled' ? 0 : Math.max(0, event.capacity - r.confirmed - r.pending);
  return { ...r, availableSeats };
}
