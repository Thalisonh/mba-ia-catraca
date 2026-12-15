import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { CHECKIN_MESSAGES, checkIn, eventDashboard } from '../src/checkin/service.js';
import { getOrganizerEvent, updateEvent } from '../src/events/service.js';
import { buildApp } from '../src/server.js';
import { availableSeats, purchaseTicket, type TicketStatus } from '../src/tickets/index.js';
import {
  card,
  futureInput,
  insertPublishedEvent,
  login,
  ORG_A,
  ORG_B,
  PARTICIPANT,
  resetDb,
  setupTestEnv,
  userId,
  waitFor,
  type TestEnv,
} from './helpers.js';

const M = CHECKIN_MESSAGES;

describe('F6 — check-in e painel', () => {
  let env: TestEnv;
  before(async () => {
    env = await setupTestEnv();
  });
  after(async () => env.close());
  beforeEach(async () => resetDb(env.db));

  // ---- helpers locais ----

  /** Compra pelo serviço de F3 e põe o ingresso no estado pedido direto no banco. */
  async function ticketIn(eventId: string, status: TicketStatus, checkedIn = false): Promise<{ id: string; code: string }> {
    const t = await purchaseTicket(env.db, env.config, { eventId, cardNumber: card('0003'), buyerEmail: 'comprador@example.com' });
    // gateway_resolve_at no futuro distante: o worker de F3 não mexe em pendentes durante o teste.
    await env.db.query(
      `UPDATE tickets SET status = $2, checked_in = $3, gateway_resolve_at = now() + interval '1 hour' WHERE id = $1`,
      [t.id, status, checkedIn],
    );
    return { id: t.id, code: t.code };
  }

  /** Compra real pelo gateway simulado de F3 e espera o status final. */
  async function buyResolved(eventId: string, last4: '0001' | '0002'): Promise<{ id: string; code: string; priceCents: number }> {
    const t = await purchaseTicket(env.db, env.config, { eventId, cardNumber: card(last4), buyerEmail: 'comprador@example.com' });
    const expected = last4 === '0001' ? 'confirmed' : 'declined';
    await waitFor(async () => (await env.db.query('SELECT status FROM tickets WHERE id = $1', [t.id])).rows[0].status === expected);
    return { id: t.id, code: t.code, priceCents: t.priceCents };
  }

  const cancelEvent = (eventId: string) => env.db.query(`UPDATE events SET status = 'cancelled' WHERE id = $1`, [eventId]);
  const checkedIn = async (ticketId: string) =>
    (await env.db.query<{ c: boolean }>('SELECT checked_in AS c FROM tickets WHERE id = $1', [ticketId])).rows[0]!.c;
  const eventRow = async (eventId: string) => (await getOrganizerEvent(env.db, await userId(env.db, ORG_A), eventId))!;
  const dashboard = async (eventId: string) => eventDashboard(env.db, await eventRow(eventId));

  /** Valor de um rótulo do painel no HTML da página de gestão. */
  function panelValue(html: string, label: string): string | null {
    const m = html.match(new RegExp(`<strong>${label}</strong><br><span>([^<]*)</span>`));
    return m ? m[1]! : null;
  }

  const postCheckin = (cookie: string, eventId: string, code: string) =>
    env.app.inject({ method: 'POST', url: `/organizer/events/${eventId}/checkin`, headers: { cookie }, payload: { code } });

  // ---- R10: check-in ----

  it('F6-C1: código confirmado do evento → Entrada liberada e checked_in = true', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A);
    const t = await ticketIn(eventId, 'confirmed');
    const r = await checkIn(env.db, eventId, t.code);
    assert.equal(r.message, 'Entrada liberada');
    assert.equal(await checkedIn(t.id), true);
  });

  it('F6-C1 (rota): código normalizado (espaços, minúsculas) e mensagem na seção de check-in', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A);
    const t = await ticketIn(eventId, 'confirmed');
    const cookie = await login(env.app, ORG_A);
    const res = await postCheckin(cookie, eventId, `  ${t.code.toLowerCase()} `);
    assert.equal(res.statusCode, 200);
    const section = res.body.slice(res.body.indexOf('<section id="checkin">'), res.body.indexOf('<section id="painel">'));
    assert.match(section, /data-checkin-result>Entrada liberada</);
    assert.equal(panelValue(res.body, 'Check-ins'), '1');
    assert.equal(await checkedIn(t.id), true);
  });

  it('F6-C2: mesmo código de novo → Ingresso já utilizado', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A);
    const t = await ticketIn(eventId, 'confirmed');
    assert.equal((await checkIn(env.db, eventId, t.code)).message, M.ok);
    assert.equal((await checkIn(env.db, eventId, t.code)).message, 'Ingresso já utilizado');
    const cookie = await login(env.app, ORG_A);
    const res = await postCheckin(cookie, eventId, t.code);
    assert.match(res.body, /data-checkin-result>Ingresso já utilizado</);
  });

  it('F6-C3: código pendente e código recusado → Ingresso não confirmado', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A);
    const pending = await ticketIn(eventId, 'pending');
    const declined = await ticketIn(eventId, 'declined');
    const refunded = await ticketIn(eventId, 'refunded');
    const cancelled = await ticketIn(eventId, 'cancelled');
    for (const t of [pending, declined, refunded, cancelled]) {
      assert.equal((await checkIn(env.db, eventId, t.code)).message, 'Ingresso não confirmado');
      assert.equal(await checkedIn(t.id), false);
    }
    // recusa real pelo gateway de F3
    const realDeclined = await buyResolved(eventId, '0002');
    assert.equal((await checkIn(env.db, eventId, realDeclined.code)).message, 'Ingresso não confirmado');
  });

  it('F6-C4: ZZZZZZZZ, código vazio e código de outro evento → Ingresso inválido para este evento', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A);
    const otherEventId = await insertPublishedEvent(env.db, ORG_A, { name: 'Outro' });
    const other = await ticketIn(otherEventId, 'confirmed');
    assert.equal((await checkIn(env.db, eventId, 'ZZZZZZZZ')).message, 'Ingresso inválido para este evento');
    assert.equal((await checkIn(env.db, eventId, '   ')).message, M.invalid);
    assert.equal((await checkIn(env.db, eventId, undefined)).message, M.invalid);
    assert.equal((await checkIn(env.db, eventId, other.code)).message, M.invalid);
    assert.equal(await checkedIn(other.id), false);
    // o código continua válido no próprio evento
    assert.equal((await checkIn(env.db, otherEventId, other.code)).message, M.ok);
    const cookie = await login(env.app, ORG_A);
    const res = await postCheckin(cookie, eventId, 'ZZZZZZZZ');
    assert.equal(res.statusCode, 200);
    assert.match(res.body, /data-checkin-result>Ingresso inválido para este evento</);
  });

  it('F6-C5: evento cancelado → Evento cancelado para código do evento (confirmado, estornado, pendente)', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A);
    const confirmed = await ticketIn(eventId, 'confirmed');
    const refunded = await ticketIn(eventId, 'refunded');
    const pending = await ticketIn(eventId, 'pending');
    const used = await ticketIn(eventId, 'confirmed', true);
    await cancelEvent(eventId);
    for (const t of [confirmed, refunded, pending, used]) {
      assert.equal((await checkIn(env.db, eventId, t.code)).message, 'Evento cancelado');
    }
    assert.equal(await checkedIn(confirmed.id), false);
    const cookie = await login(env.app, ORG_A);
    const res = await postCheckin(cookie, eventId, confirmed.code);
    assert.equal(res.statusCode, 200);
    assert.match(res.body, /data-checkin-result>Evento cancelado</);
  });

  it('F6-C6: código de outro evento cancelado → Ingresso inválido (regra 1 antes da 2)', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A);
    const cancelledEventId = await insertPublishedEvent(env.db, ORG_A, { name: 'Cancelado' });
    const fromCancelled = await ticketIn(cancelledEventId, 'refunded');
    const fromActive = await ticketIn(eventId, 'confirmed');
    await cancelEvent(cancelledEventId);
    // código de evento cancelado apresentado em outro evento
    assert.equal((await checkIn(env.db, eventId, fromCancelled.code)).message, M.invalid);
    // em evento cancelado, código de outro evento (ou inexistente) também é inválido
    assert.equal((await checkIn(env.db, cancelledEventId, fromActive.code)).message, M.invalid);
    assert.equal((await checkIn(env.db, cancelledEventId, 'ZZZZZZZZ')).message, M.invalid);
    assert.equal(await checkedIn(fromActive.id), false);
  });

  it('F6-C7: 10 check-ins simultâneos do mesmo código → exatamente 1 Entrada liberada (3 rodadas + rota)', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 10 });
    for (let round = 0; round < 3; round++) {
      const t = await ticketIn(eventId, 'confirmed');
      const results = await Promise.all(Array.from({ length: 10 }, () => checkIn(env.db, eventId, t.code)));
      assert.equal(results.filter((r) => r.message === M.ok).length, 1, `rodada ${round}`);
      assert.equal(results.filter((r) => r.message === M.alreadyUsed).length, 9, `rodada ${round}`);
    }
    const t = await ticketIn(eventId, 'confirmed');
    const cookie = await login(env.app, ORG_A);
    const responses = await Promise.all(Array.from({ length: 10 }, () => postCheckin(cookie, eventId, t.code)));
    assert.equal(responses.filter((r) => r.body.includes(`data-checkin-result>${M.ok}<`)).length, 1);
    assert.equal(responses.filter((r) => r.body.includes(`data-checkin-result>${M.alreadyUsed}<`)).length, 9);
  });

  // ---- R12: painel ----

  it('F6-C8: R$100 + R$100, preço muda para R$150, + R$150; 1 check-in; 1 recusado → Receita R$ 350,00', async () => {
    const orgA = await userId(env.db, ORG_A);
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 10, priceCents: 10000 });
    const a = await buyResolved(eventId, '0001');
    await buyResolved(eventId, '0001');
    await updateEvent(env.db, orgA, eventId, { name: 'Evento', venue: 'Local', startsAt: futureInput(), capacity: '10', price: '150' });
    const c = await buyResolved(eventId, '0001');
    assert.equal(a.priceCents, 10000);
    assert.equal(c.priceCents, 15000);
    assert.equal((await checkIn(env.db, eventId, a.code)).message, M.ok);
    await buyResolved(eventId, '0002');

    const d = await dashboard(eventId);
    assert.deepEqual(d, { confirmed: 3, pending: 0, checkedIn: 1, availableSeats: 7, revenueCents: 35000, refunded: 0 });
    assert.equal(d.availableSeats, await availableSeats(env.db, await eventRow(eventId)));

    const cookie = await login(env.app, ORG_A);
    const res = await env.app.inject({ method: 'GET', url: `/organizer/events/${eventId}`, headers: { cookie } });
    assert.equal(res.statusCode, 200);
    assert.equal(panelValue(res.body, 'Confirmados'), '3');
    assert.equal(panelValue(res.body, 'Pendentes'), '0');
    assert.equal(panelValue(res.body, 'Check-ins'), '1');
    assert.equal(panelValue(res.body, 'Vagas disponíveis'), '7');
    assert.equal(panelValue(res.body, 'Receita'), 'R$ 350,00');
    assert.equal(panelValue(res.body, 'Estornados'), '0');
  });

  it('F6-C9: refunded e cancelled fora de Receita e Confirmados; refunded conta em Estornados', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 10, priceCents: 10000 });
    await ticketIn(eventId, 'confirmed');
    await ticketIn(eventId, 'pending');
    await ticketIn(eventId, 'refunded', true); // fez check-in e depois foi estornado: não conta em Check-ins
    await ticketIn(eventId, 'refunded');
    await ticketIn(eventId, 'cancelled');
    await ticketIn(eventId, 'declined');
    assert.deepEqual(await dashboard(eventId), {
      confirmed: 1,
      pending: 1,
      checkedIn: 0,
      availableSeats: 8,
      revenueCents: 10000,
      refunded: 2,
    });
  });

  it('F6-C9: evento cancelado → vagas 0; só estornados aparecem; receita R$ 0,00', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 10 });
    await ticketIn(eventId, 'refunded', true);
    await ticketIn(eventId, 'refunded');
    await ticketIn(eventId, 'cancelled');
    await cancelEvent(eventId);
    assert.deepEqual(await dashboard(eventId), {
      confirmed: 0,
      pending: 0,
      checkedIn: 0,
      availableSeats: 0,
      revenueCents: 0,
      refunded: 2,
    });
    const cookie = await login(env.app, ORG_A);
    const res = await env.app.inject({ method: 'GET', url: `/organizer/events/${eventId}`, headers: { cookie } });
    assert.equal(panelValue(res.body, 'Receita'), 'R$ 0,00');
    assert.equal(panelValue(res.body, 'Vagas disponíveis'), '0');
    assert.equal(panelValue(res.body, 'Estornados'), '2');
  });

  it('F6-C9: painel de evento sem ingressos e de um evento não mistura outro evento', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 4 });
    const otherId = await insertPublishedEvent(env.db, ORG_A, { capacity: 4 });
    await ticketIn(otherId, 'confirmed');
    await ticketIn(otherId, 'refunded');
    assert.deepEqual(await dashboard(eventId), {
      confirmed: 0,
      pending: 0,
      checkedIn: 0,
      availableSeats: 4,
      revenueCents: 0,
      refunded: 0,
    });
  });

  // ---- página de gestão e isolamento ----

  it('F6-C10: página de gestão do dono tem check-in (antes) e painel com os 6 rótulos', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A);
    const cookie = await login(env.app, ORG_A);
    const res = await env.app.inject({ method: 'GET', url: `/organizer/events/${eventId}`, headers: { cookie } });
    assert.equal(res.statusCode, 200);
    assert.ok(res.body.includes(`action="/organizer/events/${eventId}/checkin"`));
    assert.ok(res.body.includes('name="code"'));
    assert.ok(!res.body.includes('data-checkin-result'), 'sem resultado antes de um check-in');
    for (const label of ['Confirmados', 'Pendentes', 'Check-ins', 'Vagas disponíveis', 'Receita', 'Estornados']) {
      assert.notEqual(panelValue(res.body, label), null, label);
    }
    assert.ok(res.body.indexOf('<section id="checkin">') < res.body.indexOf('<section id="painel">'));
    // evento cancelado continua com as seções (para responder "Evento cancelado")
    await cancelEvent(eventId);
    const res2 = await env.app.inject({ method: 'GET', url: `/organizer/events/${eventId}`, headers: { cookie } });
    assert.ok(res2.body.includes('<section id="checkin">'));
    assert.ok(res2.body.includes('<section id="painel">'));
  });

  it('F6-C10: seções registradas uma vez mesmo com o app criado de novo', async () => {
    const app2 = await buildApp(env.db, env.config);
    try {
      const eventId = await insertPublishedEvent(env.db, ORG_A);
      const cookie = await login(app2, ORG_A);
      const res = await app2.inject({ method: 'GET', url: `/organizer/events/${eventId}`, headers: { cookie } });
      assert.equal(res.body.split('<section id="checkin">').length - 1, 1);
      assert.equal(res.body.split('<section id="painel">').length - 1, 1);
    } finally {
      await app2.close();
    }
  });

  it('F6-C11: org B faz check-in em evento de A → 404 sem dados; participante 403; visitante vai ao login', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { name: 'Show Secreto de A' });
    const t = await ticketIn(eventId, 'confirmed');

    const orgB = await login(env.app, ORG_B);
    const res = await postCheckin(orgB, eventId, t.code);
    assert.equal(res.statusCode, 404);
    assert.ok(!res.body.includes('Show Secreto de A'));
    for (const text of Object.values(M)) assert.ok(!res.body.includes(text), text);
    assert.ok(!res.body.includes('Confirmados'));
    assert.equal(await checkedIn(t.id), false);

    const participant = await login(env.app, PARTICIPANT);
    const resP = await postCheckin(participant, eventId, t.code);
    assert.equal(resP.statusCode, 403);
    assert.ok(!resP.body.includes('Show Secreto de A'));

    const resV = await env.app.inject({ method: 'POST', url: `/organizer/events/${eventId}/checkin`, payload: { code: t.code } });
    assert.equal(resV.statusCode, 302);
    assert.match(String(resV.headers.location), /^\/login/);

    const missing = await postCheckin(orgB, 'nao-existe', t.code);
    assert.equal(missing.statusCode, 404);
    assert.equal(await checkedIn(t.id), false);

    // o dono consegue
    const orgA = await login(env.app, ORG_A);
    const ok = await postCheckin(orgA, eventId, t.code);
    assert.match(ok.body, /data-checkin-result>Entrada liberada</);
  });
});
