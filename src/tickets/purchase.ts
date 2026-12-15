import { EMAIL_RE } from '../auth/users.js';
import type { Config } from '../config.js';
import { withTx, type Db } from '../db.js';
import { lockEvent } from '../events/service.js';
import { generateTicketCode } from './codes.js';
import { gatewayPlan } from './gateway.js';
import { TICKET_COLUMNS, type Ticket } from './model.js';
import { occupiedSeats } from './seats.js';

export type PurchaseErrorCode = 'invalid_request' | 'event_not_available' | 'sold_out';

export class PurchaseError extends Error {
  constructor(readonly code: PurchaseErrorCode) {
    super(code);
  }
}

export interface PurchaseInput {
  eventId: string;
  cardNumber: unknown;
  buyerEmail: unknown;
  userId?: string | null;
}

export const CARD_RE = /^\d{16}$/;

/**
 * Compra 1 ingresso (R06). Valida o corpo antes de tudo; depois trava o evento,
 * checa disponibilidade (R02) e vagas (R07) e grava o ingresso pendente.
 * Retorna sem esperar o gateway.
 */
export async function purchaseTicket(db: Db, config: Config, input: PurchaseInput): Promise<Ticket> {
  const cardNumber = typeof input.cardNumber === 'string' ? input.cardNumber : '';
  const buyerEmail = typeof input.buyerEmail === 'string' ? input.buyerEmail.trim() : '';
  if (!CARD_RE.test(cardNumber) || !EMAIL_RE.test(buyerEmail)) throw new PurchaseError('invalid_request');

  const plan = gatewayPlan(cardNumber, config.gatewayDelayScale);
  return withTx(db, async (tx) => {
    const event = await lockEvent(tx, input.eventId);
    if (!event || event.status !== 'published') throw new PurchaseError('event_not_available');
    if ((await occupiedSeats(tx, event.id)) >= event.capacity) throw new PurchaseError('sold_out');

    let code = generateTicketCode();
    while ((await tx.query('SELECT 1 FROM tickets WHERE code = $1', [code])).rowCount) code = generateTicketCode();

    const { rows } = await tx.query<Ticket>(
      `INSERT INTO tickets (event_id, user_id, buyer_email, code, price_cents, card_last4, gateway_outcome, gateway_resolve_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now() + make_interval(secs => $8::double precision / 1000))
       RETURNING ${TICKET_COLUMNS}`,
      [event.id, input.userId ?? null, buyerEmail.toLowerCase(), code, event.priceCents, cardNumber.slice(-4), plan.outcome, plan.delayMs],
    );
    return rows[0]!;
  });
}
