import type { FastifyInstance } from 'fastify';
import { requireOrganizer } from '../auth/guards.js';
import { addManagementSection, type SectionContext } from '../events/management.js';
import { renderManagementPage } from '../events/routes.js';
import { getOrganizerEvent } from '../events/service.js';
import { esc, formatBRL, page } from '../web/html.js';
import { CHECKIN_MESSAGES, checkIn, eventDashboard } from './service.js';

async function checkinSection({ event, flash }: SectionContext): Promise<string> {
  const message = flash.checkin;
  const cls = message === CHECKIN_MESSAGES.ok ? 'notice' : 'error';
  const resultHtml = message ? `<p class="${cls}" role="status" data-checkin-result>${esc(message)}</p>` : '';
  return `<section id="checkin"><h2>Check-in</h2>
<form method="post" action="/organizer/events/${esc(event.id)}/checkin">
  <label>Código do ingresso <input name="code" required autocomplete="off" autofocus></label>
  <button type="submit">Validar entrada</button>
</form>
${resultHtml}
</section>`;
}

async function dashboardSection({ app, event }: SectionContext): Promise<string> {
  const d = await eventDashboard(app.db, event);
  const items: Array<[string, string]> = [
    ['Confirmados', String(d.confirmed)],
    ['Pendentes', String(d.pending)],
    ['Check-ins', String(d.checkedIn)],
    ['Vagas disponíveis', String(d.availableSeats)],
    ['Receita', formatBRL(d.revenueCents)],
    ['Estornados', String(d.refunded)],
  ];
  const cells = items.map(([label, value]) => `<div><strong>${esc(label)}</strong><br><span>${esc(value)}</span></div>`).join('');
  return `<section id="painel"><h2>Painel</h2><div class="panel">${cells}</div></section>`;
}

let sectionsRegistered = false;

/** Registra as seções de check-in (ordem 10) e painel (ordem 20) na gestão. Idempotente. */
function registerSections(): void {
  if (sectionsRegistered) return;
  sectionsRegistered = true;
  addManagementSection(10, checkinSection);
  addManagementSection(20, dashboardSection);
}

export async function checkinRoutes(app: FastifyInstance): Promise<void> {
  registerSections();

  app.post<{ Params: { id: string }; Body: { code?: unknown } }>('/organizer/events/:id/checkin', async (req, reply) => {
    if (!requireOrganizer(req, reply)) return reply;
    const event = await getOrganizerEvent(app.db, req.user!.id, req.params.id);
    if (!event) {
      return reply.code(404).type('text/html').send(page('Evento não encontrado', req.user, '<p>Evento não encontrado.</p>'));
    }
    const result = await checkIn(app.db, event.id, (req.body ?? {}).code);
    // Relê o evento para o painel refletir o estado depois do check-in.
    const current = (await getOrganizerEvent(app.db, req.user!.id, event.id)) ?? event;
    return renderManagementPage(app, req, reply, current, { flash: { checkin: result.message } });
  });
}
