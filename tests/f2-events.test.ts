import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { getPublicEvent, listPublicEvents, parsePriceCents, updateEvent } from '../src/events/service.js';
import { toLocalInput } from '../src/events/routes.js';
import {
  createEventViaUi,
  futureInput,
  login,
  ORG_A,
  ORG_B,
  PARTICIPANT,
  publishViaUi,
  resetDb,
  setupTestEnv,
  type TestEnv,
} from './helpers.js';

const yesterday = () => toLocalInput(new Date(Date.now() - 24 * 3600 * 1000));

describe('F2 — eventos do organizador', () => {
  let env: TestEnv;
  let orgA: string;
  before(async () => {
    env = await setupTestEnv();
  });
  after(async () => env.close());
  beforeEach(async () => {
    await resetDb(env.db);
    orgA = await login(env.app, ORG_A);
  });

  it('F2-AC1/AC2: cria evento válido como rascunho', async () => {
    const id = await createEventViaUi(env.app, orgA, { capacity: '2', price: '100' });
    const { rows } = await env.db.query('SELECT status, capacity, price_cents FROM events WHERE id = $1', [id]);
    assert.deepEqual(rows[0], { status: 'draft', capacity: 2, price_cents: 10000 });
  });

  it('F2-AC1: data no passado é rejeitada ao criar', async () => {
    const res = await env.app.inject({
      method: 'POST',
      url: '/organizer/events',
      headers: { cookie: orgA },
      payload: { name: 'X', venue: 'Y', startsAt: yesterday(), capacity: '2', price: '100' },
    });
    assert.equal(res.statusCode, 422);
    assert.match(res.body, /no futuro/);
    const { rows } = await env.db.query('SELECT count(*)::int AS n FROM events');
    assert.equal(rows[0].n, 0);
  });

  it('F2-AC1: lotação inválida e preço zero são rejeitados', async () => {
    for (const bad of [{ capacity: '0' }, { capacity: '1.5' }, { price: '0' }, { price: 'abc' }]) {
      const res = await env.app.inject({
        method: 'POST',
        url: '/organizer/events',
        headers: { cookie: orgA },
        payload: { name: 'X', venue: 'Y', startsAt: futureInput(), capacity: '2', price: '100', ...bad },
      });
      assert.equal(res.statusCode, 422, JSON.stringify(bad));
    }
  });

  it('F2-AC1: data no passado é rejeitada ao editar', async () => {
    const id = await createEventViaUi(env.app, orgA);
    const res = await env.app.inject({
      method: 'POST',
      url: `/organizer/events/${id}/edit`,
      headers: { cookie: orgA },
      payload: { name: 'X', venue: 'Y', startsAt: yesterday(), capacity: '2', price: '100' },
    });
    assert.equal(res.statusCode, 422);
    const { rows } = await env.db.query('SELECT name FROM events WHERE id = $1', [id]);
    assert.equal(rows[0].name, 'Show Teste');
  });

  it('parsePriceCents aceita formatos brasileiros', () => {
    assert.equal(parsePriceCents('100'), 10000);
    assert.equal(parsePriceCents('100,50'), 10050);
    assert.equal(parsePriceCents('1.234,56'), 123456);
    assert.equal(parsePriceCents('150.00'), 15000);
    assert.equal(parsePriceCents('-1'), null);
  });

  it('F2-AC2: rascunho fica fora das consultas públicas até ser publicado', async () => {
    const id = await createEventViaUi(env.app, orgA);
    assert.equal(await getPublicEvent(env.db, id), null);
    assert.equal((await listPublicEvents(env.db)).length, 0);
    await publishViaUi(env.app, orgA, id);
    assert.equal((await getPublicEvent(env.db, id))?.status, 'published');
    assert.deepEqual((await listPublicEvents(env.db)).map((e) => e.id), [id]);
  });

  it('F2-AC3: página de gestão tem URL própria com edição e publicação', async () => {
    const id = await createEventViaUi(env.app, orgA, { name: 'Festival Gestão' });
    const res = await env.app.inject({ method: 'GET', url: `/organizer/events/${id}`, headers: { cookie: orgA } });
    assert.equal(res.statusCode, 200);
    assert.match(res.body, /Festival Gestão/);
    assert.match(res.body, new RegExp(`/organizer/events/${id}/edit`));
    assert.match(res.body, new RegExp(`/organizer/events/${id}/publish`));
  });

  it('F2-AC4: organizador B não vê nem opera evento de A', async () => {
    const id = await createEventViaUi(env.app, orgA, { name: 'Segredo de A' });
    const orgB = await login(env.app, ORG_B);
    const list = await env.app.inject({ method: 'GET', url: '/organizer/events', headers: { cookie: orgB } });
    assert.doesNotMatch(list.body, /Segredo de A/);
    for (const [method, url] of [
      ['GET', `/organizer/events/${id}`],
      ['POST', `/organizer/events/${id}/publish`],
      ['POST', `/organizer/events/${id}/edit`],
    ] as const) {
      const res = await env.app.inject({
        method,
        url,
        headers: { cookie: orgB },
        payload: method === 'POST' ? { name: 'hack', venue: 'x', startsAt: futureInput(), capacity: '9', price: '1' } : undefined,
      });
      assert.equal(res.statusCode, 404, `${method} ${url}`);
      assert.doesNotMatch(res.body, /Segredo de A/);
    }
    const { rows } = await env.db.query('SELECT name, status FROM events WHERE id = $1', [id]);
    assert.deepEqual(rows[0], { name: 'Segredo de A', status: 'draft' });
  });

  it('X-F2-F1-1: participante e visitante não acessam a gestão', async () => {
    const participant = await login(env.app, PARTICIPANT);
    const p = await env.app.inject({ method: 'GET', url: '/organizer/events', headers: { cookie: participant } });
    assert.equal(p.statusCode, 403);
    const v = await env.app.inject({ method: 'GET', url: '/organizer/events' });
    assert.equal(v.statusCode, 302);
  });

  it('F2-AC5: evento cancelado não pode ser editado nem publicado', async () => {
    const id = await createEventViaUi(env.app, orgA);
    await env.db.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [id]);
    const { rows: users } = await env.db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [ORG_A]);
    await assert.rejects(
      updateEvent(env.db, users[0]!.id, id, { name: 'X', venue: 'Y', startsAt: futureInput(), capacity: '3', price: '10' }),
      /cancelado/,
    );
    const res = await env.app.inject({ method: 'POST', url: `/organizer/events/${id}/publish`, headers: { cookie: orgA } });
    assert.equal(res.statusCode, 409);
  });
});
