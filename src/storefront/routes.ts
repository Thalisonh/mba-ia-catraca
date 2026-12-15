import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireParticipant } from '../auth/guards.js';
import { getPublicEvent, listPublicEvents, type EventRow } from '../events/service.js';
import {
  availableSeats,
  availableSeatsByEvent,
  listUserTickets,
  PurchaseError,
  purchaseTicket,
  TICKET_STATUS_LABEL,
} from '../tickets/index.js';
import { esc, formatBRL, formatDateTime, page } from '../web/html.js';

export const SOLD_OUT_TEXT = 'Ingressos esgotados';
export const INVALID_CARD_TEXT = 'O número do cartão precisa ter 16 dígitos.';

type IdParams = { Params: { id: string } };

function notFound(req: FastifyRequest, reply: FastifyReply): FastifyReply {
  return reply.code(404).type('text/html').send(page('Evento não encontrado', req.user, '<p>Evento não encontrado.</p>'));
}

/** Bloco de compra da página do evento, conforme vagas e perfil de quem vê. */
function purchaseBlock(req: FastifyRequest, event: EventRow, seats: number, cardNumber: string): string {
  if (seats <= 0) return `<p class="error">${esc(SOLD_OUT_TEXT)}</p>`;
  const user = req.user;
  if (!user) {
    return `<p><a href="/login?next=${esc(encodeURIComponent(`/events/${event.id}`))}">Entre para comprar</a></p>`;
  }
  if (user.role === 'organizer') return '<p>Organizadores não compram ingressos.</p>';
  return `<form method="post" action="/events/${esc(encodeURIComponent(event.id))}/purchase">
  <label>Número do cartão <input name="cardNumber" inputmode="numeric" autocomplete="cc-number" required value="${esc(cardNumber)}"></label>
  <button type="submit">Comprar 1 ingresso</button>
</form>`;
}

interface EventPageOptions {
  status?: number;
  error?: string;
  cardNumber?: string;
  /** Força a exibição de esgotado (compra recusada por falta de vaga). */
  soldOut?: boolean;
}

async function renderEventPage(
  app: FastifyInstance,
  req: FastifyRequest,
  reply: FastifyReply,
  event: EventRow,
  opts: EventPageOptions = {},
): Promise<FastifyReply> {
  const seats = opts.soldOut ? 0 : await availableSeats(app.db, event);
  const body = `${opts.error ? `<p class="error">${esc(opts.error)}</p>` : ''}
<p><strong>Início:</strong> ${esc(formatDateTime(event.startsAt))} · <strong>Local:</strong> ${esc(event.venue)}</p>
<p><strong>Preço:</strong> ${esc(formatBRL(event.priceCents))}</p>
<p><strong>Vagas disponíveis:</strong> ${seats}</p>
<section><h2>Comprar</h2>${purchaseBlock(req, event, seats, opts.cardNumber ?? '')}</section>
<p><a href="/">Voltar à vitrine</a></p>`;
  return reply
    .code(opts.status ?? 200)
    .type('text/html')
    .send(page(event.name, req.user, body));
}

export async function storefrontRoutes(app: FastifyInstance): Promise<void> {
  app.get('/', async (req, reply) => {
    const events = await listPublicEvents(app.db);
    const seats = await availableSeatsByEvent(app.db, events);
    const rows = events
      .map((e) => {
        const n = seats.get(e.id) ?? 0;
        return `<tr><td><a href="/events/${esc(encodeURIComponent(e.id))}">${esc(e.name)}</a></td><td>${esc(formatDateTime(e.startsAt))}</td>
<td>${esc(e.venue)}</td><td>${esc(formatBRL(e.priceCents))}</td><td>${n > 0 ? n : `0 · ${esc(SOLD_OUT_TEXT)}`}</td></tr>`;
      })
      .join('');
    const body = events.length
      ? `<table><tr><th>Evento</th><th>Início</th><th>Local</th><th>Preço</th><th>Vagas disponíveis</th></tr>${rows}</table>`
      : '<p>Nenhum evento à venda no momento.</p>';
    return reply.type('text/html').send(page('Vitrine', req.user, body));
  });

  app.get<IdParams>('/events/:id', async (req, reply) => {
    const event = await getPublicEvent(app.db, req.params.id);
    if (!event) return notFound(req, reply);
    return renderEventPage(app, req, reply, event);
  });

  app.post<IdParams>('/events/:id/purchase', async (req, reply) => {
    // Visitante volta para a página do evento depois do login (a URL do POST não tem GET).
    if (!req.user) return reply.redirect(`/login?next=${encodeURIComponent(`/events/${req.params.id}`)}`);
    if (!requireParticipant(req, reply)) return reply;
    const user = req.user;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const cardNumber = typeof body.cardNumber === 'string' ? body.cardNumber.trim() : '';
    try {
      await purchaseTicket(app.db, app.config, {
        eventId: req.params.id,
        cardNumber,
        buyerEmail: user.email,
        userId: user.id,
      });
      return reply.redirect('/me/tickets', 303);
    } catch (err) {
      if (!(err instanceof PurchaseError)) throw err;
      if (err.code === 'event_not_available') return notFound(req, reply);
      const event = await getPublicEvent(app.db, req.params.id);
      if (!event) return notFound(req, reply);
      if (err.code === 'sold_out') {
        return renderEventPage(app, req, reply, event, { status: 409, soldOut: true, error: SOLD_OUT_TEXT });
      }
      return renderEventPage(app, req, reply, event, { status: 422, error: INVALID_CARD_TEXT, cardNumber });
    }
  });

  app.get('/me/tickets', async (req, reply) => {
    if (!requireParticipant(req, reply)) return reply;
    const tickets = await listUserTickets(app.db, req.user!.id);
    const rows = tickets
      .map(
        (t) => `<tr><td>${esc(t.eventName)}</td><td>${esc(formatDateTime(t.eventStartsAt))}</td>
<td>${esc(TICKET_STATUS_LABEL[t.status])}</td><td><code>${esc(t.code)}</code></td></tr>`,
      )
      .join('');
    const body = tickets.length
      ? `<table><tr><th>Evento</th><th>Início</th><th>Status</th><th>Código</th></tr>${rows}</table>`
      : '<p>Você ainda não tem ingressos. <a href="/">Ver a vitrine</a></p>';
    return reply
      .header('Cache-Control', 'no-store')
      .type('text/html')
      .send(page('Meus ingressos', req.user, body));
  });
}
