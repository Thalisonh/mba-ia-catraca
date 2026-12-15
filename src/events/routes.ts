import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireOrganizer } from '../auth/guards.js';
import { esc, formatBRL, formatDateTime, page, TIME_ZONE } from '../web/html.js';
import { renderSections } from './management.js';
import {
  createEvent,
  EventStateError,
  EventValidationError,
  getOrganizerEvent,
  listOrganizerEvents,
  publishEvent,
  STATUS_LABEL,
  updateEvent,
  type EventInput,
  type EventRow,
} from './service.js';

/** Data no formato do campo datetime-local, no fuso do sistema. */
export function toLocalInput(date: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function eventForm(action: string, values: Partial<EventInput>, submit: string): string {
  return `<form method="post" action="${esc(action)}">
  <label>Nome <input name="name" required value="${esc(values.name)}"></label>
  <label>Local <input name="venue" required value="${esc(values.venue)}"></label>
  <label>Início <input name="startsAt" type="datetime-local" required value="${esc(values.startsAt)}"></label>
  <label>Lotação <input name="capacity" type="number" min="1" step="1" required value="${esc(values.capacity)}"></label>
  <label>Preço (R$) <input name="price" inputmode="decimal" required value="${esc(values.price)}"></label>
  <button type="submit">${esc(submit)}</button>
</form>`;
}

function inputFromEvent(e: EventRow): EventInput {
  return {
    name: e.name,
    venue: e.venue,
    startsAt: toLocalInput(e.startsAt),
    capacity: String(e.capacity),
    price: (e.priceCents / 100).toFixed(2).replace('.', ','),
  };
}

function errorsHtml(errors: string[]): string {
  return errors.length ? `<div class="error">${errors.map((e) => `<p>${esc(e)}</p>`).join('')}</div>` : '';
}

export interface ManagementOptions {
  status?: number;
  errors?: string[];
  notice?: string;
  formValues?: EventInput;
  flash?: Record<string, string>;
}

/** Renderiza a página de gestão (R04). Exportada para as features da wave 4 responderem às suas ações. */
export async function renderManagementPage(
  app: FastifyInstance,
  req: FastifyRequest,
  reply: FastifyReply,
  event: EventRow,
  opts: ManagementOptions = {},
): Promise<FastifyReply> {
  const editable = event.status !== 'cancelled';
  const details = `<p><strong>Status:</strong> ${esc(STATUS_LABEL[event.status])}</p>
<p><strong>Início:</strong> ${esc(formatDateTime(event.startsAt))} · <strong>Local:</strong> ${esc(event.venue)}</p>
<p><strong>Lotação:</strong> ${event.capacity} · <strong>Preço:</strong> ${esc(formatBRL(event.priceCents))}</p>`;
  const publish =
    event.status === 'draft'
      ? `<form method="post" action="/organizer/events/${esc(event.id)}/publish"><button type="submit">Publicar</button></form>`
      : '';
  const edit = editable
    ? `<section><h2>Editar</h2>${eventForm(`/organizer/events/${event.id}/edit`, opts.formValues ?? inputFromEvent(event), 'Salvar')}</section>`
    : '<p>Este evento foi cancelado e não pode mais ser editado nem publicado.</p>';
  const extra = await renderSections({ app, req, event, flash: opts.flash ?? {} });
  const body = `${opts.notice ? `<p class="notice">${esc(opts.notice)}</p>` : ''}${errorsHtml(opts.errors ?? [])}
${details}${publish}${edit}${extra}
<p><a href="/organizer/events">Voltar aos meus eventos</a></p>`;
  return reply
    .code(opts.status ?? 200)
    .type('text/html')
    .send(page(event.name, req.user, body));
}

function notFound(req: FastifyRequest, reply: FastifyReply): FastifyReply {
  return reply.code(404).type('text/html').send(page('Evento não encontrado', req.user, '<p>Evento não encontrado.</p>'));
}

export async function eventRoutes(app: FastifyInstance): Promise<void> {
  app.get('/organizer/events', async (req, reply) => {
    if (!requireOrganizer(req, reply)) return reply;
    const events = await listOrganizerEvents(app.db, req.user!.id);
    const rows = events
      .map(
        (e) => `<tr><td><a href="/organizer/events/${esc(e.id)}">${esc(e.name)}</a></td><td>${esc(formatDateTime(e.startsAt))}</td>
<td>${esc(STATUS_LABEL[e.status])}</td></tr>`,
      )
      .join('');
    const body = `<p><a href="/organizer/events/new">Criar evento</a></p>
${events.length ? `<table><tr><th>Evento</th><th>Início</th><th>Status</th></tr>${rows}</table>` : '<p>Você ainda não tem eventos.</p>'}`;
    return reply.type('text/html').send(page('Meus eventos', req.user, body));
  });

  app.get('/organizer/events/new', async (req, reply) => {
    if (!requireOrganizer(req, reply)) return reply;
    return reply.type('text/html').send(page('Criar evento', req.user, eventForm('/organizer/events', {}, 'Criar rascunho')));
  });

  app.post('/organizer/events', async (req, reply) => {
    if (!requireOrganizer(req, reply)) return reply;
    const input = (req.body ?? {}) as EventInput;
    try {
      const event = await createEvent(app.db, req.user!.id, input);
      return reply.redirect(`/organizer/events/${event.id}`);
    } catch (err) {
      if (err instanceof EventValidationError) {
        const body = errorsHtml(err.errors) + eventForm('/organizer/events', input, 'Criar rascunho');
        return reply.code(422).type('text/html').send(page('Criar evento', req.user, body));
      }
      throw err;
    }
  });

  app.get<{ Params: { id: string } }>('/organizer/events/:id', async (req, reply) => {
    if (!requireOrganizer(req, reply)) return reply;
    const event = await getOrganizerEvent(app.db, req.user!.id, req.params.id);
    if (!event) return notFound(req, reply);
    return renderManagementPage(app, req, reply, event);
  });

  app.post<{ Params: { id: string } }>('/organizer/events/:id/edit', async (req, reply) => {
    if (!requireOrganizer(req, reply)) return reply;
    const input = (req.body ?? {}) as EventInput;
    const current = await getOrganizerEvent(app.db, req.user!.id, req.params.id);
    if (!current) return notFound(req, reply);
    try {
      const updated = await updateEvent(app.db, req.user!.id, req.params.id, input);
      if (!updated) return notFound(req, reply);
      return renderManagementPage(app, req, reply, updated, { notice: 'Evento atualizado.' });
    } catch (err) {
      if (err instanceof EventValidationError) {
        return renderManagementPage(app, req, reply, current, { status: 422, errors: err.errors, formValues: input });
      }
      if (err instanceof EventStateError) {
        return renderManagementPage(app, req, reply, current, { status: 409, errors: [err.message] });
      }
      throw err;
    }
  });

  app.post<{ Params: { id: string } }>('/organizer/events/:id/publish', async (req, reply) => {
    if (!requireOrganizer(req, reply)) return reply;
    const current = await getOrganizerEvent(app.db, req.user!.id, req.params.id);
    if (!current) return notFound(req, reply);
    try {
      const updated = await publishEvent(app.db, req.user!.id, req.params.id);
      if (!updated) return notFound(req, reply);
      return renderManagementPage(app, req, reply, updated, { notice: 'Evento publicado.' });
    } catch (err) {
      if (err instanceof EventStateError) {
        return renderManagementPage(app, req, reply, current, { status: 409, errors: [err.message] });
      }
      throw err;
    }
  });
}
