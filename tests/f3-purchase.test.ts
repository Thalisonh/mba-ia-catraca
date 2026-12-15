import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { getPublicEvent, updateEvent } from '../src/events/service.js';
import {
  availableSeats,
  gatewayPlan,
  getTicket,
  PurchaseError,
  purchaseTicket,
  resolveDueTickets,
} from '../src/tickets/index.js';
import { card, futureInput, insertPublishedEvent, ORG_A, PARTICIPANT, resetDb, setupTestEnv, userId, waitFor, type TestEnv } from './helpers.js';

describe('F3 — motor de compras e gateway', () => {
  let env: TestEnv;
  before(async () => {
    env = await setupTestEnv();
  });
  after(async () => env.close());
  beforeEach(async () => resetDb(env.db));

  const buy = (eventId: string, last4 = '0001', extra: Record<string, unknown> = {}) =>
    purchaseTicket(env.db, env.config, { eventId, cardNumber: card(last4), buyerEmail: 'parceiro@example.com', ...extra });
  const seats = async (eventId: string) => availableSeats(env.db, (await getPublicEvent(env.db, eventId)) ?? (await rawEvent(eventId)));
  const rawEvent = async (id: string) =>
    (await env.db.query('SELECT id, capacity, status FROM events WHERE id = $1', [id])).rows[0];
  const statusOf = async (ticketId: string) => (await getTicket(env.db, ticketId))!.status;

  it('F3-C1/C2: compra cria ingresso pendente, ocupa vaga e não espera o gateway', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 2 });
    const ticket = await buy(eventId, '0003'); // gateway lento
    assert.equal(ticket.status, 'pending');
    assert.equal(await seats(eventId), 1);
    const { rows } = await env.db.query('SELECT gateway_resolve_at > now() AS future FROM tickets WHERE id = $1', [ticket.id]);
    assert.equal(rows[0].future, true);
  });

  it('F3-C3: sem vaga a compra é recusada com sold_out e não cria ingresso', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 2 });
    await buy(eventId, '0003');
    await buy(eventId, '0003');
    await assert.rejects(buy(eventId, '0001'), (e: unknown) => e instanceof PurchaseError && e.code === 'sold_out');
    const { rows } = await env.db.query('SELECT count(*)::int AS n FROM tickets');
    assert.equal(rows[0].n, 2);
  });

  it('F3-C4: 30 compras simultâneas para 5 vagas → exatamente 5 ingressos (3 rodadas)', async () => {
    for (let round = 0; round < 3; round++) {
      const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 5 });
      const results = await Promise.allSettled(Array.from({ length: 30 }, () => buy(eventId, '0003')));
      const ok = results.filter((r) => r.status === 'fulfilled').length;
      const soldOut = results.filter((r) => r.status === 'rejected' && (r.reason as PurchaseError).code === 'sold_out').length;
      assert.equal(ok, 5, `rodada ${round}`);
      assert.equal(soldOut, 25, `rodada ${round}`);
      const { rows } = await env.db.query("SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending','confirmed')", [eventId]);
      assert.equal(rows[0].n, 5);
    }
  });

  it('F3-C5: resultado do gateway pelo final do cartão', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 10 });
    const expected: Record<string, string> = { '0001': 'confirmed', '0002': 'declined', '0003': 'confirmed', '0004': 'declined', '9999': 'declined' };
    const tickets = await Promise.all(Object.keys(expected).map(async (last4) => [last4, await buy(eventId, last4)] as const));
    await waitFor(async () => {
      for (const [, t] of tickets) if ((await statusOf(t.id)) === 'pending') return false;
      return true;
    }, 5000);
    for (const [last4, t] of tickets) assert.equal(await statusOf(t.id), expected[last4], last4);
  });

  it('F3-C6: faixas de atraso do modo padrão', () => {
    for (let i = 0; i < 200; i++) {
      for (const last4 of ['0001', '0002', '5555']) {
        const p = gatewayPlan(card(last4), 1);
        assert.ok(p.delayMs >= 2000 && p.delayMs <= 4500, `${last4} ${p.delayMs}`);
      }
      for (const last4 of ['0003', '0004']) {
        const p = gatewayPlan(card(last4), 1);
        assert.ok(p.delayMs >= 30000 && p.delayMs <= 39500, `${last4} ${p.delayMs}`);
      }
    }
    assert.equal(gatewayPlan(card('0001'), 1).outcome, 'approve');
    assert.equal(gatewayPlan(card('0003'), 1).outcome, 'approve');
    assert.equal(gatewayPlan(card('0002'), 1).outcome, 'decline');
    assert.equal(gatewayPlan(card('0004'), 1).outcome, 'decline');
    assert.equal(gatewayPlan(card('1234'), 1).outcome, 'decline');
  });

  it('F3-C8: recusa libera a vaga', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 1 });
    const t = await buy(eventId, '0002');
    // Nos testes o gateway responde em ~10 ms; segura a resposta para observar a vaga ocupada
    // enquanto o ingresso está pendente, e depois libera para o worker recusar.
    const held = await env.db.query(
      "UPDATE tickets SET gateway_resolve_at = now() + interval '1 hour' WHERE id = $1 AND status = 'pending' RETURNING id",
      [t.id],
    );
    if (held.rowCount === 1) {
      assert.equal(await seats(eventId), 0);
      await env.db.query('UPDATE tickets SET gateway_resolve_at = now() WHERE id = $1', [t.id]);
    }
    await waitFor(async () => (await statusOf(t.id)) === 'declined');
    assert.equal(await seats(eventId), 1);
    const again = await buy(eventId, '0001');
    assert.equal(again.status, 'pending');
  });

  it('F3-C9: corpo inválido não cria ingresso', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A);
    for (const cardNumber of ['400000000000001', '40000000000000011', '4000abcd00000001', '', undefined]) {
      await assert.rejects(
        purchaseTicket(env.db, env.config, { eventId, cardNumber, buyerEmail: 'a@b.com' }),
        (e: unknown) => e instanceof PurchaseError && e.code === 'invalid_request',
      );
    }
    await assert.rejects(buy(eventId, '0001', { buyerEmail: 'sem-arroba' }), (e: unknown) => (e as PurchaseError).code === 'invalid_request');
    // corpo inválido vem antes de evento inexistente
    await assert.rejects(
      purchaseTicket(env.db, env.config, { eventId: 'nao-existe', cardNumber: '123', buyerEmail: 'a@b.com' }),
      (e: unknown) => (e as PurchaseError).code === 'invalid_request',
    );
    const { rows } = await env.db.query('SELECT count(*)::int AS n FROM tickets');
    assert.equal(rows[0].n, 0);
  });

  it('F3-C10: códigos únicos de 8 caracteres', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 200 });
    const codes = await Promise.all(Array.from({ length: 200 }, async () => (await buy(eventId, '0003')).code));
    assert.equal(new Set(codes).size, 200);
    for (const c of codes) assert.match(c, /^[A-Z2-9]{8}$/);
  });

  it('F3-C11/X-F3-F2-2: preço vigente em cada compra', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 5, priceCents: 10000 });
    const first = await buy(eventId, '0003');
    const orgId = await userId(env.db, ORG_A);
    await updateEvent(env.db, orgId, eventId, { name: 'Evento', venue: 'Local', startsAt: futureInput(), capacity: '5', price: '150' });
    const second = await buy(eventId, '0003');
    assert.equal((await getTicket(env.db, first.id))!.priceCents, 10000);
    assert.equal(second.priceCents, 15000);
  });

  it('F3-C12: resposta tardia não altera ingresso que já saiu de pendente', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A);
    const t = await buy(eventId, '0003');
    await env.db.query("UPDATE tickets SET status = 'cancelled', gateway_resolve_at = now() - interval '1 second' WHERE id = $1", [t.id]);
    await resolveDueTickets(env.db);
    assert.equal(await statusOf(t.id), 'cancelled');
  });

  it('F3-C13/X-F3-F1-1: compra com e sem participante', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A);
    const pid = await userId(env.db, PARTICIPANT);
    const mine = await buy(eventId, '0001', { userId: pid, buyerEmail: PARTICIPANT });
    const partner = await buy(eventId, '0001');
    assert.equal(mine.userId, pid);
    assert.equal(partner.userId, null);
  });

  it('F3-C14/X-F3-F2-1: evento indisponível', async () => {
    const draft = await insertPublishedEvent(env.db, ORG_A, { status: 'draft' });
    const cancelled = await insertPublishedEvent(env.db, ORG_A, { status: 'cancelled' });
    for (const id of [draft, cancelled, '00000000-0000-0000-0000-000000000000']) {
      await assert.rejects(buy(id), (e: unknown) => (e as PurchaseError).code === 'event_not_available', id);
    }
  });

  it('F3-C15/X-F3-F2-2: lotação não fica abaixo das ocupadas', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 2 });
    await buy(eventId, '0003');
    await buy(eventId, '0003');
    const orgId = await userId(env.db, ORG_A);
    const base = { name: 'Evento', venue: 'Local', startsAt: futureInput(), price: '100' };
    await assert.rejects(updateEvent(env.db, orgId, eventId, { ...base, capacity: '1' }), /menor que as vagas ocupadas/);
    const ok = await updateEvent(env.db, orgId, eventId, { ...base, capacity: '3' });
    assert.equal(ok?.capacity, 3);
  });

  it('F3-C16: evento cancelado tem 0 vagas', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 10, status: 'cancelled' });
    assert.equal(await seats(eventId), 0);
  });
});
