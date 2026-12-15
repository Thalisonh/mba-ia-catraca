import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { cancelEvent } from '../src/cancel/service.js';
import { EventStateError, getPublicEvent, listPublicEvents, publishEvent, updateEvent } from '../src/events/service.js';
import { buildApp } from '../src/server.js';
import { availableSeats, getTicket, PurchaseError, purchaseTicket, resolveDueTickets } from '../src/tickets/index.js';
import {
  card,
  createEventViaUi,
  futureInput,
  insertPublishedEvent,
  login,
  ORG_A,
  ORG_B,
  PARTICIPANT,
  publishViaUi,
  resetDb,
  setupTestEnv,
  userId,
  waitFor,
  type TestEnv,
} from './helpers.js';

describe('F7 — cancelamento de evento', () => {
  let env: TestEnv;
  let orgAId: string;
  before(async () => {
    env = await setupTestEnv();
  });
  after(async () => env.close());
  beforeEach(async () => {
    await resetDb(env.db);
    orgAId = await userId(env.db, ORG_A);
  });

  const buy = (eventId: string, last4 = '0001') =>
    purchaseTicket(env.db, env.config, { eventId, cardNumber: card(last4), buyerEmail: 'parceiro@example.com' });
  const statusOf = async (ticketId: string) => (await getTicket(env.db, ticketId))!.status;
  const eventStatus = async (eventId: string) =>
    (await env.db.query<{ status: string }>('SELECT status FROM events WHERE id = $1', [eventId])).rows[0]!.status;
  const rawEvent = async (eventId: string) =>
    (await env.db.query('SELECT id, capacity, status FROM events WHERE id = $1', [eventId])).rows[0];
  /** Ingresso pendente cujo gateway (0003) só responderia daqui a 1 h. */
  const pendingTicket = async (eventId: string) => {
    const t = await buy(eventId, '0003');
    await env.db.query("UPDATE tickets SET gateway_resolve_at = now() + interval '1 hour' WHERE id = $1", [t.id]);
    return t;
  };
  const confirmedTicket = async (eventId: string) => {
    const t = await buy(eventId, '0001');
    await waitFor(async () => (await statusOf(t.id)) === 'confirmed');
    return t;
  };
  const isStateError = (e: unknown) => e instanceof EventStateError;
  const editInput = { name: 'Outro nome', venue: 'Outro local', startsAt: futureInput(), capacity: '10', price: '200' };

  it('F7-C1: cancela o evento; confirmado → refunded e pendente → cancelled antes de retornar', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 5 });
    const confirmed = await confirmedTicket(eventId);
    const pending = await pendingTicket(eventId);
    const declined = await buy(eventId, '0002');
    await waitFor(async () => (await statusOf(declined.id)) === 'declined');

    const result = await cancelEvent(env.db, orgAId, eventId);
    assert.ok(result);
    assert.equal(result.refunded, 1);
    assert.equal(result.cancelled, 1);
    assert.equal(result.event.status, 'cancelled');
    assert.equal(await eventStatus(eventId), 'cancelled');
    assert.equal(await statusOf(confirmed.id), 'refunded');
    assert.equal(await statusOf(pending.id), 'cancelled');
    assert.equal(await statusOf(declined.id), 'declined', 'recusado não muda');
  });

  it('F7-C1: não toca ingressos de outros eventos', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A);
    const other = await insertPublishedEvent(env.db, ORG_A);
    const otherConfirmed = await confirmedTicket(other);
    const otherPending = await pendingTicket(other);
    await pendingTicket(eventId);
    await cancelEvent(env.db, orgAId, eventId);
    assert.equal(await statusOf(otherConfirmed.id), 'confirmed');
    assert.equal(await statusOf(otherPending.id), 'pending');
    assert.equal(await eventStatus(other), 'published');
  });

  it('F7-C2: resposta tardia do gateway não muda o ingresso cancelado', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A);
    const pending = await pendingTicket(eventId);
    await cancelEvent(env.db, orgAId, eventId);
    await env.db.query("UPDATE tickets SET gateway_resolve_at = now() - interval '1 second' WHERE id = $1", [pending.id]);
    assert.equal(await resolveDueTickets(env.db), 0);
    assert.equal(await statusOf(pending.id), 'cancelled');
  });

  it('F7-C3: evento cancelado sai de listPublicEvents e getPublicEvent', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A);
    assert.ok(await getPublicEvent(env.db, eventId));
    await cancelEvent(env.db, orgAId, eventId);
    assert.equal(await getPublicEvent(env.db, eventId), null);
    assert.ok(!(await listPublicEvents(env.db)).some((e) => e.id === eventId));
  });

  it('F7-C4: compra em evento cancelado → event_not_available', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A);
    await cancelEvent(env.db, orgAId, eventId);
    await assert.rejects(buy(eventId), (e: unknown) => e instanceof PurchaseError && e.code === 'event_not_available');
    const { rows } = await env.db.query('SELECT count(*)::int AS n FROM tickets WHERE event_id = $1', [eventId]);
    assert.equal(rows[0].n, 0);
  });

  it('F7-C5: vagas disponíveis = 0 depois do cancelamento', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 10 });
    await pendingTicket(eventId);
    await cancelEvent(env.db, orgAId, eventId);
    assert.equal(await availableSeats(env.db, await rawEvent(eventId)), 0);
  });

  it('F7-C6: irreversível — editar, publicar e cancelar de novo são recusados', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { name: 'Original' });
    await cancelEvent(env.db, orgAId, eventId);
    await assert.rejects(updateEvent(env.db, orgAId, eventId, editInput), isStateError);
    await assert.rejects(publishEvent(env.db, orgAId, eventId), isStateError);
    await assert.rejects(cancelEvent(env.db, orgAId, eventId), isStateError);
    const { rows } = await env.db.query('SELECT name, status FROM events WHERE id = $1', [eventId]);
    assert.deepEqual(rows[0], { name: 'Original', status: 'cancelled' });

    const cookie = await login(env.app, ORG_A);
    const again = await env.app.inject({ method: 'POST', url: `/organizer/events/${eventId}/cancel`, headers: { cookie } });
    assert.equal(again.statusCode, 409);
    const edit = await env.app.inject({ method: 'POST', url: `/organizer/events/${eventId}/edit`, headers: { cookie }, payload: editInput });
    assert.equal(edit.statusCode, 409);
    const publish = await env.app.inject({ method: 'POST', url: `/organizer/events/${eventId}/publish`, headers: { cookie } });
    assert.equal(publish.statusCode, 409);
    assert.equal(await eventStatus(eventId), 'cancelled');
  });

  it('F7-C7: cancelar rascunho é recusado (409) e o evento continua rascunho', async () => {
    const cookie = await login(env.app, ORG_A);
    const eventId = await createEventViaUi(env.app, cookie);
    await assert.rejects(cancelEvent(env.db, orgAId, eventId), isStateError);
    const res = await env.app.inject({ method: 'POST', url: `/organizer/events/${eventId}/cancel`, headers: { cookie } });
    assert.equal(res.statusCode, 409);
    assert.match(res.body, /Só evento publicado pode ser cancelado/);
    assert.equal(await eventStatus(eventId), 'draft');

    const pageRes = await env.app.inject({ method: 'GET', url: `/organizer/events/${eventId}`, headers: { cookie } });
    assert.match(pageRes.body, /Só evento publicado pode ser cancelado/);
    assert.doesNotMatch(pageRes.body, new RegExp(`action="/organizer/events/${eventId}/cancel"`));
  });

  it('F7-C8/X-F7-F1-1: só o organizador dono cancela', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { name: 'Show secreto de A' });
    const pending = await pendingTicket(eventId);
    const url = `/organizer/events/${eventId}/cancel`;

    const orgB = await login(env.app, ORG_B);
    const byB = await env.app.inject({ method: 'POST', url, headers: { cookie: orgB } });
    assert.equal(byB.statusCode, 404);
    assert.doesNotMatch(byB.body, /Show secreto de A/);
    assert.equal(await cancelEvent(env.db, await userId(env.db, ORG_B), eventId), null);

    const participant = await login(env.app, PARTICIPANT);
    const byParticipant = await env.app.inject({ method: 'POST', url, headers: { cookie: participant } });
    assert.equal(byParticipant.statusCode, 403);

    const byVisitor = await env.app.inject({ method: 'POST', url });
    assert.equal(byVisitor.statusCode, 302);
    assert.match(String(byVisitor.headers.location), /^\/login/);

    const missing = await env.app.inject({ method: 'POST', url: '/organizer/events/nao-existe/cancel', headers: { cookie: orgB } });
    assert.equal(missing.statusCode, 404);

    assert.equal(await eventStatus(eventId), 'published');
    assert.equal(await statusOf(pending.id), 'pending');
  });

  it('F7-C9: 20 compras em paralelo com o cancelamento → nenhum ingresso pendente ou confirmado', async () => {
    for (let round = 0; round < 5; round++) {
      const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 50 });
      // O cancelamento entra numa posição diferente a cada rodada, no meio das compras.
      const cancelAt = round * 5;
      const purchases: Promise<unknown>[] = [];
      let cancel: Promise<unknown> | undefined;
      for (let i = 0; i < 20; i++) {
        if (i === cancelAt) cancel = cancelEvent(env.db, orgAId, eventId);
        purchases.push(buy(eventId, i % 2 === 0 ? '0001' : '0003'));
      }
      cancel ??= cancelEvent(env.db, orgAId, eventId);
      const [cancelResult, ...results] = await Promise.allSettled([cancel, ...purchases]);
      assert.equal(cancelResult!.status, 'fulfilled', `rodada ${round}`);
      for (const r of results) {
        if (r.status === 'rejected') {
          assert.ok(r.reason instanceof PurchaseError && r.reason.code === 'event_not_available', `rodada ${round}: ${r.reason}`);
        }
      }

      const countLive = async () =>
        (
          await env.db.query<{ n: number }>(
            "SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')",
            [eventId],
          )
        ).rows[0]!.n;
      assert.equal(await countLive(), 0, `rodada ${round}: logo após tudo terminar`);
      // Respostas do gateway que ainda viriam depois do commit não reabrem nada.
      await env.db.query("UPDATE tickets SET gateway_resolve_at = now() - interval '1 second' WHERE event_id = $1", [eventId]);
      await resolveDueTickets(env.db);
      assert.equal(await countLive(), 0, `rodada ${round}: depois das respostas do gateway`);
      assert.equal(await eventStatus(eventId), 'cancelled');
    }
  });

  it('F7-C10/X-F7-F2-1: cancelamento pela página de gestão', async () => {
    const cookie = await login(env.app, ORG_A);
    const eventId = await createEventViaUi(env.app, cookie, { capacity: '5' });
    await publishViaUi(env.app, cookie, eventId);
    const confirmed = await confirmedTicket(eventId);
    const pending = await pendingTicket(eventId);

    const before = await env.app.inject({ method: 'GET', url: `/organizer/events/${eventId}`, headers: { cookie } });
    assert.match(before.body, new RegExp(`action="/organizer/events/${eventId}/cancel"`));
    assert.match(before.body, /irreversível/);

    const res = await env.app.inject({ method: 'POST', url: `/organizer/events/${eventId}/cancel`, headers: { cookie } });
    assert.equal(res.statusCode, 200);
    assert.match(res.body, /Evento cancelado\. 1 ingressos estornados e 1 cancelados\./);
    for (const body of [res.body, (await env.app.inject({ method: 'GET', url: `/organizer/events/${eventId}`, headers: { cookie } })).body]) {
      assert.doesNotMatch(body, new RegExp(`action="/organizer/events/${eventId}/edit"`));
      assert.doesNotMatch(body, new RegExp(`action="/organizer/events/${eventId}/publish"`));
      assert.doesNotMatch(body, new RegExp(`action="/organizer/events/${eventId}/cancel"`));
      assert.match(body, /Cancelado/);
    }
    assert.equal(await statusOf(confirmed.id), 'refunded');
    assert.equal(await statusOf(pending.id), 'cancelled');
    assert.equal(await getPublicEvent(env.db, eventId), null);
  });

  it('seção de cancelamento aparece uma vez só mesmo com vários apps', async () => {
    const second = await buildApp(env.db, env.config);
    try {
      const eventId = await insertPublishedEvent(env.db, ORG_A);
      const cookie = await login(second, ORG_A);
      const res = await second.inject({ method: 'GET', url: `/organizer/events/${eventId}`, headers: { cookie } });
      const forms = res.body.match(new RegExp(`action="/organizer/events/${eventId}/cancel"`, 'g')) ?? [];
      assert.equal(forms.length, 1);
    } finally {
      await second.close();
    }
  });
});
