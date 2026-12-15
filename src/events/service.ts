import type { Db, Tx } from '../db.js';
import { withTx } from '../db.js';

export type EventStatus = 'draft' | 'published' | 'cancelled';

export interface EventRow {
  id: string;
  organizerId: string;
  name: string;
  venue: string;
  startsAt: Date;
  capacity: number;
  priceCents: number;
  status: EventStatus;
}

export interface EventInput {
  name: string;
  venue: string;
  startsAt: string;
  capacity: string;
  price: string;
}

export class EventValidationError extends Error {
  constructor(readonly errors: string[]) {
    super(errors.join(' '));
  }
}

export class EventStateError extends Error {}

const COLUMNS = `id, organizer_id AS "organizerId", name, venue, starts_at AS "startsAt", capacity,
  price_cents AS "priceCents", status`;

/** Converte "100", "100,00", "1.234,56" ou "100.50" em centavos. Retorna null se inválido. */
export function parsePriceCents(raw: string): number | null {
  let s = raw.trim().replace(/^R\$\s*/i, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export interface ValidEvent {
  name: string;
  venue: string;
  startsAt: Date;
  capacity: number;
  priceCents: number;
}

/** Valida os campos de R01. A data é interpretada no fuso do processo (TZ=America/Sao_Paulo). */
export function validateEventInput(input: EventInput, now = new Date()): ValidEvent {
  const errors: string[] = [];
  const name = (input.name ?? '').trim();
  const venue = (input.venue ?? '').trim();
  if (!name) errors.push('Informe o nome.');
  if (!venue) errors.push('Informe o local.');

  const startsAt = new Date(input.startsAt ?? '');
  if (Number.isNaN(startsAt.getTime())) errors.push('Informe a data e a hora de início.');
  else if (startsAt.getTime() <= now.getTime()) errors.push('A data de início precisa estar no futuro.');

  const capRaw = (input.capacity ?? '').trim();
  const capacity = /^\d+$/.test(capRaw) ? Number(capRaw) : NaN;
  if (!Number.isInteger(capacity) || capacity < 1) errors.push('A lotação precisa ser um número inteiro maior ou igual a 1.');

  const priceCents = parsePriceCents(input.price ?? '');
  if (priceCents === null || priceCents <= 0) errors.push('O preço precisa ser um valor em reais maior que zero.');

  if (errors.length) throw new EventValidationError(errors);
  return { name, venue, startsAt, capacity, priceCents: priceCents! };
}

export async function createEvent(db: Db, organizerId: string, input: EventInput): Promise<EventRow> {
  const v = validateEventInput(input);
  const { rows } = await db.query<EventRow>(
    `INSERT INTO events (organizer_id, name, venue, starts_at, capacity, price_cents)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLUMNS}`,
    [organizerId, v.name, v.venue, v.startsAt, v.capacity, v.priceCents],
  );
  return rows[0]!;
}

/** Trava a linha do evento até o fim da transação. */
export async function lockEvent(tx: Tx, eventId: string): Promise<EventRow | null> {
  const { rows } = await tx.query<EventRow>(`SELECT ${COLUMNS} FROM events WHERE id = $1 FOR UPDATE`, [eventId]);
  return rows[0] ?? null;
}

/**
 * Validações extras executadas dentro da transação da edição, com o evento travado.
 * F3 registra aqui a regra de lotação contra vagas ocupadas (R03).
 */
export type EditCheck = (tx: Tx, current: EventRow, next: ValidEvent) => Promise<string | null>;
const editChecks: EditCheck[] = [];
export function addEditCheck(check: EditCheck): void {
  editChecks.push(check);
}

export async function updateEvent(db: Db, organizerId: string, eventId: string, input: EventInput): Promise<EventRow | null> {
  const v = validateEventInput(input);
  return withTx(db, async (tx) => {
    const current = await lockEvent(tx, eventId);
    if (!current || current.organizerId !== organizerId) return null;
    if (current.status === 'cancelled') throw new EventStateError('Evento cancelado não pode ser editado.');
    const errors: string[] = [];
    for (const check of editChecks) {
      const err = await check(tx, current, v);
      if (err) errors.push(err);
    }
    if (errors.length) throw new EventValidationError(errors);
    const { rows } = await tx.query<EventRow>(
      `UPDATE events SET name = $2, venue = $3, starts_at = $4, capacity = $5, price_cents = $6, updated_at = now()
       WHERE id = $1 RETURNING ${COLUMNS}`,
      [eventId, v.name, v.venue, v.startsAt, v.capacity, v.priceCents],
    );
    return rows[0]!;
  });
}

export async function publishEvent(db: Db, organizerId: string, eventId: string): Promise<EventRow | null> {
  return withTx(db, async (tx) => {
    const current = await lockEvent(tx, eventId);
    if (!current || current.organizerId !== organizerId) return null;
    if (current.status === 'cancelled') throw new EventStateError('Evento cancelado não pode ser publicado.');
    if (current.status === 'published') return current;
    const { rows } = await tx.query<EventRow>(
      `UPDATE events SET status = 'published', updated_at = now() WHERE id = $1 RETURNING ${COLUMNS}`,
      [eventId],
    );
    return rows[0]!;
  });
}

export async function listOrganizerEvents(db: Db, organizerId: string): Promise<EventRow[]> {
  const { rows } = await db.query<EventRow>(
    `SELECT ${COLUMNS} FROM events WHERE organizer_id = $1 ORDER BY starts_at`,
    [organizerId],
  );
  return rows;
}

/** Evento do organizador logado, ou null (inexistente ou de outro organizador). */
export async function getOrganizerEvent(db: Db, organizerId: string, eventId: string): Promise<EventRow | null> {
  const { rows } = await db.query<EventRow>(`SELECT ${COLUMNS} FROM events WHERE id = $1 AND organizer_id = $2`, [
    eventId,
    organizerId,
  ]);
  return rows[0] ?? null;
}

/** R02: só eventos publicados e não cancelados. */
export async function listPublicEvents(db: Db): Promise<EventRow[]> {
  const { rows } = await db.query<EventRow>(`SELECT ${COLUMNS} FROM events WHERE status = 'published' ORDER BY starts_at, id`);
  return rows;
}

export async function getPublicEvent(db: Db, eventId: string): Promise<EventRow | null> {
  const { rows } = await db.query<EventRow>(`SELECT ${COLUMNS} FROM events WHERE id = $1 AND status = 'published'`, [eventId]);
  return rows[0] ?? null;
}

export const STATUS_LABEL: Record<EventStatus, string> = {
  draft: 'Rascunho',
  published: 'Publicado',
  cancelled: 'Cancelado',
};
