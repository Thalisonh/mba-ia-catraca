import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireOrganizer } from '../auth/guards.js';
import { addManagementSection } from '../events/management.js';
import { renderManagementPage } from '../events/routes.js';
import { EventStateError, getOrganizerEvent } from '../events/service.js';
import { esc, page } from '../web/html.js';
import { cancelEvent } from './service.js';

let sectionRegistered = false;

/** Seção "Cancelar evento" da página de gestão (ordem 30). Idempotente. */
function registerCancelSection(): void {
  if (sectionRegistered) return;
  sectionRegistered = true;
  addManagementSection(30, async ({ event }) => {
    if (event.status === 'published') {
      return `<section><h2>Cancelar evento</h2>
<p><strong>Atenção: o cancelamento é irreversível.</strong> O evento sai da vitrine e da API, para de vender e não pode mais ser editado nem publicado. Ingressos confirmados serão estornados e pendentes serão cancelados.</p>
<form method="post" action="/organizer/events/${esc(event.id)}/cancel" onsubmit="return confirm('Cancelar este evento? Esta ação é irreversível.')">
<button type="submit">Cancelar evento</button>
</form></section>`;
    }
    if (event.status === 'draft') {
      return `<section><h2>Cancelar evento</h2><p>Só evento publicado pode ser cancelado.</p></section>`;
    }
    return '';
  });
}

function notFound(req: FastifyRequest, reply: FastifyReply): FastifyReply {
  return reply.code(404).type('text/html').send(page('Evento não encontrado', req.user, '<p>Evento não encontrado.</p>'));
}

export async function cancelRoutes(app: FastifyInstance): Promise<void> {
  registerCancelSection();

  app.post<{ Params: { id: string } }>('/organizer/events/:id/cancel', async (req, reply) => {
    if (!requireOrganizer(req, reply)) return reply;
    const current = await getOrganizerEvent(app.db, req.user!.id, req.params.id);
    if (!current) return notFound(req, reply);
    try {
      const result = await cancelEvent(app.db, req.user!.id, req.params.id);
      if (!result) return notFound(req, reply);
      return renderManagementPage(app, req, reply, result.event, {
        notice: `Evento cancelado. ${plural(result.refunded, 'ingresso estornado', 'ingressos estornados')} e ${plural(result.cancelled, 'cancelado', 'cancelados')}.`,
      });
    } catch (err) {
      if (err instanceof EventStateError) {
        const fresh = (await getOrganizerEvent(app.db, req.user!.id, req.params.id)) ?? current;
        return renderManagementPage(app, req, reply, fresh, { status: 409, errors: [err.message] });
      }
      throw err;
    }
  });
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
