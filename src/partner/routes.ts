import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyError, FastifyInstance } from 'fastify';
import { listPublicEvents } from '../events/service.js';
import { availableSeatsByEvent, getTicket, PurchaseError, purchaseTicket, type PurchaseErrorCode } from '../tickets/index.js';

const STATUS_BY_ERROR: Record<PurchaseErrorCode, number> = {
  invalid_request: 422,
  event_not_available: 404,
  sold_out: 409,
};

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/** Compara a chave recebida com a configurada em tempo constante (hash para igualar os tamanhos). */
export function isValidApiKey(received: unknown, expected: string): boolean {
  if (typeof received !== 'string' || received === '' || expected === '') return false;
  return timingSafeEqual(digest(received), digest(expected));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * F5 — API de parceiros. Registrado com prefixo `/api/partner`.
 * Contrato fixo: docs/features/F5-api-parceiros/contrato.md.
 */
export async function partnerRoutes(app: FastifyInstance): Promise<void> {
  // Só JSON é aceito neste escopo (o formbody do app não vale aqui): outro tipo de conteúdo → 422.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('application/json', { parseAs: 'string' }, app.getDefaultJsonParser('error', 'error'));

  // Autenticação antes de qualquer parse do corpo: 401 sempre vem primeiro.
  app.addHook('onRequest', async (req, reply) => {
    if (!isValidApiKey(req.headers['x-api-key'], app.config.partnerApiKey)) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
  });

  // Erros de parse/conteúdo do corpo (JSON inválido, corpo vazio, content-type não suportado...) → 422.
  app.setErrorHandler(async (err: FastifyError, req, reply) => {
    if (err.code?.startsWith('FST_ERR_CTP_') || err.validation) {
      return reply.code(422).send({ error: 'invalid_request' });
    }
    req.log.error({ err }, 'erro na API de parceiros');
    return reply.code(500).send({ error: 'internal_error' });
  });

  app.get('/events', async () => {
    const events = await listPublicEvents(app.db);
    const seats = await availableSeatsByEvent(app.db, events);
    return events.map((e) => ({
      id: String(e.id),
      name: e.name,
      startsAt: new Date(e.startsAt).toISOString(),
      priceCents: e.priceCents,
      availableSeats: seats.get(e.id) ?? 0,
    }));
  });

  app.post<{ Params: { id: string } }>('/events/:id/purchases', async (req, reply) => {
    const body: unknown = req.body;
    if (!isPlainObject(body)) return reply.code(422).send({ error: 'invalid_request' });
    try {
      const ticket = await purchaseTicket(app.db, app.config, {
        eventId: req.params.id,
        buyerEmail: body.buyerEmail,
        cardNumber: body.cardNumber,
        userId: null,
      });
      return reply.code(202).send({ ticketId: String(ticket.id), code: ticket.code, status: ticket.status });
    } catch (err) {
      if (err instanceof PurchaseError) return reply.code(STATUS_BY_ERROR[err.code]).send({ error: err.code });
      throw err;
    }
  });

  app.get<{ Params: { ticketId: string } }>('/tickets/:ticketId', async (req, reply) => {
    const ticket = await getTicket(app.db, req.params.ticketId);
    if (!ticket) return reply.code(404).send({ error: 'ticket_not_found' });
    return {
      ticketId: String(ticket.id),
      code: ticket.code,
      eventId: String(ticket.eventId),
      status: ticket.status,
      checkedIn: ticket.checkedIn === true,
    };
  });
}
