import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { LightMyRequestResponse } from 'fastify';
import { purchaseTicket } from '../src/tickets/index.js';
import { card, insertPublishedEvent, ORG_A, PARTICIPANT, resetDb, setupTestEnv, userId, waitFor, type TestEnv } from './helpers.js';

const KEY = 'catraca-parceiro-demo-key';

describe('F5 — API de parceiros', () => {
  let env: TestEnv;
  before(async () => {
    // Atraso um pouco maior que o padrão dos testes para que o final 0003 fique pendente com folga (~0,6–0,8 s).
    env = await setupTestEnv({ partnerApiKey: KEY, gatewayDelayScale: 0.02 });
  });
  after(async () => env.close());
  beforeEach(async () => resetDb(env.db));

  type Method = 'GET' | 'POST';
  interface CallOpts {
    key?: string | null;
    payload?: string | object;
    contentType?: string | null;
  }

  /** Chamada à API de parceiros; por padrão com a chave certa e corpo JSON. */
  const call = (method: Method, url: string, opts: CallOpts = {}): Promise<LightMyRequestResponse> => {
    const headers: Record<string, string> = {};
    const key = opts.key === undefined ? KEY : opts.key;
    if (key !== null) headers['x-api-key'] = key;
    let payload: string | undefined;
    if (opts.payload !== undefined) {
      payload = typeof opts.payload === 'string' ? opts.payload : JSON.stringify(opts.payload);
      const ct = opts.contentType === undefined ? 'application/json' : opts.contentType;
      if (ct !== null) headers['content-type'] = ct;
    } else if (opts.contentType) {
      headers['content-type'] = opts.contentType;
    }
    return env.app.inject({ method, url: `/api/partner${url}`, headers, ...(payload !== undefined ? { payload } : {}) });
  };

  const validBody = (last4 = '0003') => ({ buyerEmail: 'p@x.com', cardNumber: card(last4) });
  const purchase = (eventId: string, opts: CallOpts = {}) =>
    call('POST', `/events/${eventId}/purchases`, { payload: validBody(), ...opts });
  const listEvents = async () => {
    const res = await call('GET', '/events');
    assert.equal(res.statusCode, 200);
    return res.json() as Array<{ id: string; name: string; startsAt: string; priceCents: number; availableSeats: number }>;
  };
  const ticketCount = async (eventId: string) =>
    (await env.db.query<{ n: number }>('SELECT count(*)::int AS n FROM tickets WHERE event_id = $1', [eventId])).rows[0]!.n;

  it('F5-C1: as 3 rotas sem X-Api-Key e com chave errada → 401 unauthorized', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A);
    const ticket = await purchaseTicket(env.db, env.config, { eventId, cardNumber: card('0003'), buyerEmail: 'a@b.com' });
    const routes: Array<[Method, string, object | undefined]> = [
      ['GET', '/events', undefined],
      ['POST', `/events/${eventId}/purchases`, validBody()],
      ['GET', `/tickets/${ticket.id}`, undefined],
    ];
    let calls = 0;
    for (const [method, url, payload] of routes) {
      for (const key of [null, 'chave-errada', '', `${KEY}x`, KEY.slice(0, -1)]) {
        const res = await call(method, url, { key, ...(payload ? { payload } : {}) });
        assert.equal(res.statusCode, 401, `${method} ${url} chave=${String(key)}`);
        assert.deepEqual(res.json(), { error: 'unauthorized' });
        calls++;
      }
    }
    assert.equal(calls, 15);
    assert.equal(await ticketCount(eventId), 1, 'nenhuma compra criada sem chave válida');
  });

  it('F5-C2 / X-F5-F2-1: listagem mostra só publicados, com os campos e tipos do contrato', async () => {
    const published = await insertPublishedEvent(env.db, ORG_A, { name: 'Publicado', capacity: 3, priceCents: 10000 });
    await insertPublishedEvent(env.db, ORG_A, { name: 'Rascunho', status: 'draft' });
    await insertPublishedEvent(env.db, ORG_A, { name: 'Cancelado', status: 'cancelled' });

    const events = await listEvents();
    assert.equal(events.length, 1);
    const [ev] = events;
    assert.deepEqual(Object.keys(ev!).sort(), ['availableSeats', 'id', 'name', 'priceCents', 'startsAt']);
    assert.equal(typeof ev!.id, 'string');
    assert.equal(ev!.id, published);
    assert.equal(ev!.name, 'Publicado');
    assert.equal(ev!.priceCents, 10000);
    assert.equal(ev!.availableSeats, 3);
    const { rows } = await env.db.query<{ startsAt: Date }>('SELECT starts_at AS "startsAt" FROM events WHERE id = $1', [published]);
    assert.equal(ev!.startsAt, rows[0]!.startsAt.toISOString());
    assert.match(ev!.startsAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('F5-C3: compra válida → 202 {ticketId, code, status: pending}; ingresso sem dono com buyerEmail', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 2 });
    const res = await purchase(eventId, { payload: { buyerEmail: 'p@x.com', cardNumber: '4000000000000004' } });
    assert.equal(res.statusCode, 202);
    const body = res.json();
    assert.deepEqual(Object.keys(body).sort(), ['code', 'status', 'ticketId']);
    assert.equal(typeof body.ticketId, 'string');
    assert.equal(typeof body.code, 'string');
    assert.ok(body.code.length > 0);
    assert.equal(body.status, 'pending');
    const { rows } = await env.db.query('SELECT user_id, buyer_email, code, event_id FROM tickets WHERE id = $1', [body.ticketId]);
    assert.equal(rows[0].user_id, null);
    assert.equal(rows[0].buyer_email, 'p@x.com');
    assert.equal(rows[0].code, body.code);
    assert.equal(rows[0].event_id, eventId);
  });

  it('F5-C4: corpo/campos inválidos → 422 invalid_request, sem criar ingresso', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 5 });
    const cases: Array<[string, CallOpts]> = [
      ['cartão "123"', { payload: { buyerEmail: 'p@x.com', cardNumber: '123' } }],
      ['cartão com 17 dígitos', { payload: { buyerEmail: 'p@x.com', cardNumber: '40000000000000041' } }],
      ['cartão numérico (não string)', { payload: { buyerEmail: 'p@x.com', cardNumber: 4000000000000004 } }],
      ['sem buyerEmail', { payload: { cardNumber: card('0001') } }],
      ['sem cardNumber', { payload: { buyerEmail: 'p@x.com' } }],
      ['e-mail sem @', { payload: { buyerEmail: 'px.com', cardNumber: card('0001') } }],
      ['e-mail sem domínio', { payload: { buyerEmail: 'p@', cardNumber: card('0001') } }],
      ['JSON quebrado', { payload: '{"buyerEmail": "p@x.com", "cardNumber": ' }],
      ['corpo vazio com application/json', { payload: '' }],
      ['sem corpo e sem content-type', { contentType: null, payload: undefined }],
      ['corpo array', { payload: '[]' }],
      ['corpo string JSON', { payload: '"oi"' }],
      ['corpo null', { payload: 'null' }],
      ['text/plain', { payload: JSON.stringify(validBody()), contentType: 'text/plain' }],
      ['form-urlencoded', { payload: `buyerEmail=p%40x.com&cardNumber=${card('0001')}`, contentType: 'application/x-www-form-urlencoded' }],
    ];
    for (const [name, opts] of cases) {
      const res = await call('POST', `/events/${eventId}/purchases`, opts);
      assert.equal(res.statusCode, 422, name);
      assert.deepEqual(res.json(), { error: 'invalid_request' }, name);
    }
    assert.equal(await ticketCount(eventId), 0);
  });

  it('F5-C5 / X-F5-F2-1: compra em rascunho, inexistente e cancelado → 404 event_not_available', async () => {
    const draft = await insertPublishedEvent(env.db, ORG_A, { status: 'draft' });
    const cancelled = await insertPublishedEvent(env.db, ORG_A);
    await env.db.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [cancelled]);
    for (const id of [draft, 'nao-existe', '00000000-0000-0000-0000-000000000000', cancelled]) {
      const res = await purchase(id);
      assert.equal(res.statusCode, 404, id);
      assert.deepEqual(res.json(), { error: 'event_not_available' });
    }
    const { rows } = await env.db.query('SELECT count(*)::int AS n FROM tickets');
    assert.equal(rows[0].n, 0);
  });

  it('F5-C6: compra em evento sem vaga → 409 sold_out', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 1 });
    assert.equal((await purchase(eventId)).statusCode, 202);
    const res = await purchase(eventId);
    assert.equal(res.statusCode, 409);
    assert.deepEqual(res.json(), { error: 'sold_out' });
    assert.equal(await ticketCount(eventId), 1);
  });

  it('F5-C7: GET /tickets/{id} → 200 com ticketId, code, eventId, status e checkedIn boolean', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 5 });
    const pending = (await purchase(eventId, { payload: validBody('0003') })).json();
    const res = await call('GET', `/tickets/${pending.ticketId}`);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { ticketId: pending.ticketId, code: pending.code, eventId, status: 'pending', checkedIn: false });

    // status acompanha o gateway e checkedIn reflete o banco.
    const fast = (await purchase(eventId, { payload: validBody('0001') })).json();
    await waitFor(async () => (await call('GET', `/tickets/${fast.ticketId}`)).json().status === 'confirmed', 5000);
    await env.db.query('UPDATE tickets SET checked_in = true WHERE id = $1', [fast.ticketId]);
    const checked = (await call('GET', `/tickets/${fast.ticketId}`)).json();
    assert.equal(checked.status, 'confirmed');
    assert.equal(checked.checkedIn, true);
    assert.equal(typeof checked.ticketId, 'string');
    assert.equal(typeof checked.eventId, 'string');

    // o parceiro consulta também ingresso comprado por outro canal.
    const own = await purchaseTicket(env.db, env.config, {
      eventId,
      cardNumber: card('0003'),
      buyerEmail: PARTICIPANT,
      userId: await userId(env.db, PARTICIPANT),
    });
    const other = await call('GET', `/tickets/${own.id}`);
    assert.equal(other.statusCode, 200);
    assert.equal(other.json().code, own.code);
  });

  it('F5-C8: GET /tickets/nao-existe → 404 ticket_not_found', async () => {
    for (const id of ['nao-existe', '00000000-0000-0000-0000-000000000000']) {
      const res = await call('GET', `/tickets/${id}`);
      assert.equal(res.statusCode, 404);
      assert.deepEqual(res.json(), { error: 'ticket_not_found' });
    }
  });

  it('F5-C9 / X-F5-F3-1: availableSeats reflete compras pela API e por outro canal', async () => {
    const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 2 });
    assert.equal((await listEvents())[0]!.availableSeats, 2);
    assert.equal((await purchase(eventId)).statusCode, 202);
    assert.equal((await listEvents())[0]!.availableSeats, 1);
    await purchaseTicket(env.db, env.config, {
      eventId,
      cardNumber: card('0003'),
      buyerEmail: PARTICIPANT,
      userId: await userId(env.db, PARTICIPANT),
    });
    assert.equal((await listEvents())[0]!.availableSeats, 0);

    // recusa do gateway libera a vaga.
    const other = await insertPublishedEvent(env.db, ORG_A, { capacity: 1, name: 'Outro' });
    const declined = (await purchase(other, { payload: validBody('0002') })).json();
    await waitFor(async () => (await call('GET', `/tickets/${declined.ticketId}`)).json().status === 'declined', 5000);
    assert.equal((await listEvents()).find((e) => e.id === other)!.availableSeats, 1);
  });

  it('F5-C10 / X-F5-F3-1: 30 compras simultâneas pela API com lotação 5 → 5×202 e 25×409 (2 rodadas)', async () => {
    for (let round = 0; round < 2; round++) {
      const eventId = await insertPublishedEvent(env.db, ORG_A, { capacity: 5, name: `Lotação ${round}` });
      const results = await Promise.all(Array.from({ length: 30 }, () => purchase(eventId, { payload: validBody('0003') })));
      const codes = results.map((r) => r.statusCode);
      assert.equal(codes.filter((c) => c === 202).length, 5, `rodada ${round}: ${codes.join(',')}`);
      assert.equal(codes.filter((c) => c === 409).length, 25, `rodada ${round}: ${codes.join(',')}`);
      for (const r of results.filter((x) => x.statusCode === 409)) assert.deepEqual(r.json(), { error: 'sold_out' });
      const ticketCodes = new Set(results.filter((r) => r.statusCode === 202).map((r) => r.json().code));
      assert.equal(ticketCodes.size, 5);
      assert.equal(await ticketCount(eventId), 5);
      assert.equal((await listEvents()).find((e) => e.id === eventId)!.availableSeats, 0);
    }
  });

  it('F5-C11: ordem dos erros 401 → 422 → 404 → 409', async () => {
    const full = await insertPublishedEvent(env.db, ORG_A, { capacity: 1 });
    assert.equal((await purchase(full)).statusCode, 202);
    const draft = await insertPublishedEvent(env.db, ORG_A, { status: 'draft' });

    // chave errada + corpo inválido → 401 (antes do parse do corpo).
    for (const payload of ['{quebrado', '', '[]']) {
      const res = await call('POST', '/events/nao-existe/purchases', { key: 'errada', payload });
      assert.equal(res.statusCode, 401);
      assert.deepEqual(res.json(), { error: 'unauthorized' });
    }
    const noKeyForm = await call('POST', `/events/${full}/purchases`, { key: null, payload: 'a=1', contentType: 'application/x-www-form-urlencoded' });
    assert.equal(noKeyForm.statusCode, 401);

    // corpo inválido + evento inexistente/rascunho/lotado → 422.
    for (const id of ['nao-existe', draft, full]) {
      for (const payload of ['{quebrado', { buyerEmail: 'p@x.com', cardNumber: '123' }]) {
        const res = await call('POST', `/events/${id}/purchases`, { payload });
        assert.equal(res.statusCode, 422, `${id} ${JSON.stringify(payload)}`);
        assert.deepEqual(res.json(), { error: 'invalid_request' });
      }
    }

    // corpo válido + evento indisponível → 404 mesmo que também "lotado"; evento lotado → 409.
    await env.db.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [full]);
    assert.equal((await purchase(full)).statusCode, 404);
    const full2 = await insertPublishedEvent(env.db, ORG_A, { capacity: 1, name: 'Lotado' });
    assert.equal((await purchase(full2)).statusCode, 202);
    assert.equal((await purchase(full2)).statusCode, 409);
  });
});
