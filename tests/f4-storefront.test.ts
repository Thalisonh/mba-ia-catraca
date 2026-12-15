import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { purchaseTicket } from '../src/tickets/index.js';
import {
  card,
  cookieFrom,
  createEventViaUi,
  insertPublishedEvent,
  login,
  ORG_A,
  PARTICIPANT,
  publishViaUi,
  resetDb,
  setupTestEnv,
  userId,
  waitFor,
  type TestEnv,
} from './helpers.js';

/** Cria um participante novo pela UI e devolve o cookie de sessão (helper local de F4). */
async function signupParticipant(app: FastifyInstance, email: string, name = 'Outra Pessoa'): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/signup', payload: { name, email, password: 'segredo123' } });
  if (res.statusCode !== 302) throw new Error(`cadastro falhou: ${res.statusCode}`);
  return cookieFrom(res);
}

const PURCHASE_FORM = /action="\/events\/[^"]+\/purchase"/;

describe('F4 — vitrine e Meus ingressos', () => {
  let env: TestEnv;
  let orgA: string;
  let participant: string;
  before(async () => {
    env = await setupTestEnv();
  });
  after(async () => env.close());
  beforeEach(async () => {
    await resetDb(env.db);
    orgA = await login(env.app, ORG_A);
    participant = await login(env.app, PARTICIPANT);
  });

  const get = (url: string, cookie?: string) => env.app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });
  const buy = (eventId: string, cardNumber: string, cookie?: string) =>
    env.app.inject({
      method: 'POST',
      url: `/events/${eventId}/purchase`,
      headers: cookie ? { cookie } : {},
      payload: { cardNumber },
    });
  const ticketCount = async () => (await env.db.query('SELECT count(*)::int AS n FROM tickets')).rows[0].n as number;

  it('F4-C1: rascunho não aparece na vitrine e sua página pública responde 404', async () => {
    const id = await createEventViaUi(env.app, orgA, { name: 'Rascunho Secreto' });
    const home = await get('/');
    assert.equal(home.statusCode, 200);
    assert.doesNotMatch(home.body, /Rascunho Secreto/);
    assert.equal((await get(`/events/${id}`)).statusCode, 404);
    assert.equal((await get('/events/nao-existe')).statusCode, 404);
  });

  it('F4-C1: evento cancelado não aparece na vitrine e responde 404', async () => {
    const id = await insertPublishedEvent(env.db, ORG_A, { status: 'cancelled', name: 'Show Cancelado' });
    assert.doesNotMatch((await get('/')).body, /Show Cancelado/);
    assert.equal((await get(`/events/${id}`)).statusCode, 404);
    assert.equal((await buy(id, card('0001'), participant)).statusCode, 404);
  });

  it('F4-C2: evento publicado aparece na vitrine com vagas disponíveis e link para a página', async () => {
    const id = await createEventViaUi(env.app, orgA, { name: 'Show Publicado', capacity: '7', price: '80' });
    await publishViaUi(env.app, orgA, id);
    const home = await get('/');
    assert.equal(home.statusCode, 200);
    assert.match(home.body, /Show Publicado/);
    assert.match(home.body, /Vagas disponíveis/);
    assert.match(home.body, new RegExp(`href="/events/${id}"`));
    assert.match(home.body, /<td>7<\/td>/);
    assert.match(home.body, /R\$\s80,00/);
  });

  it('F4-C3: visitante vê a página do evento com link de login e POST sem sessão vai para o login', async () => {
    const id = await insertPublishedEvent(env.db, ORG_A, { capacity: 3, name: 'Show Aberto' });
    const res = await get(`/events/${id}`);
    assert.equal(res.statusCode, 200);
    assert.match(res.body, /Show Aberto/);
    assert.match(res.body, /Vagas disponíveis:<\/strong> 3/);
    assert.match(res.body, /Entre para comprar/);
    assert.match(res.body, new RegExp(`/login\\?next=${encodeURIComponent(`/events/${id}`)}`));
    assert.doesNotMatch(res.body, PURCHASE_FORM);

    const post = await buy(id, card('0001'));
    assert.equal(post.statusCode, 302);
    assert.match(String(post.headers.location), /^\/login/);
    assert.equal(await ticketCount(), 0);
  });

  it('F4-C4: organizador não vê formulário de compra e o POST responde 403', async () => {
    const id = await insertPublishedEvent(env.db, ORG_A, { capacity: 3 });
    const res = await get(`/events/${id}`, orgA);
    assert.equal(res.statusCode, 200);
    assert.doesNotMatch(res.body, PURCHASE_FORM);
    assert.match(res.body, /Organizadores não compram ingressos\./);
    assert.equal((await buy(id, card('0001'), orgA)).statusCode, 403);
    assert.equal(await ticketCount(), 0);
  });

  it('F4-C5/C6: compra pela vitrine aparece pendente com código e depois confirmada ao recarregar', async () => {
    const id = await insertPublishedEvent(env.db, ORG_A, { capacity: 3, name: 'Show Comprável' });
    const page = await get(`/events/${id}`, participant);
    assert.match(page.body, PURCHASE_FORM);
    assert.match(page.body, /name="cardNumber"/);

    // 0003: gateway lento, o ingresso continua pendente durante o teste
    const slow = await buy(id, card('0003'), participant);
    assert.equal(slow.statusCode, 303);
    assert.equal(slow.headers.location, '/me/tickets');
    const { rows } = await env.db.query('SELECT code, user_id, buyer_email FROM tickets');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].user_id, await userId(env.db, PARTICIPANT));
    assert.equal(rows[0].buyer_email, PARTICIPANT);
    const mine = await get('/me/tickets', participant);
    assert.equal(mine.statusCode, 200);
    assert.match(mine.headers['cache-control'] as string, /no-store/);
    assert.match(mine.body, /Show Comprável/);
    assert.match(mine.body, /<td>pendente<\/td>/);
    assert.ok(mine.body.includes(rows[0].code), 'código do ingresso na página');

    // 0001: confirma rápido; recarregar a página mostra o status atual
    await env.db.query('DELETE FROM tickets');
    const fast = await buy(id, card('0001'), participant);
    assert.equal(fast.statusCode, 303);
    await waitFor(async () => (await get('/me/tickets', participant)).body.includes('<td>confirmado</td>'), 5000);
    const reloaded = await get('/me/tickets', participant);
    assert.doesNotMatch(reloaded.body, /<td>pendente<\/td>/);
  });

  it('F4-C7: sem vagas (lotação tomada por pendentes) a página mostra Ingressos esgotados sem formulário', async () => {
    const id = await insertPublishedEvent(env.db, ORG_A, { capacity: 1, name: 'Show Lotado' });
    await purchaseTicket(env.db, env.config, { eventId: id, cardNumber: card('0003'), buyerEmail: 'parceiro@example.com' });
    for (const cookie of [participant, orgA, undefined]) {
      const res = await get(`/events/${id}`, cookie);
      assert.equal(res.statusCode, 200);
      assert.match(res.body, /Ingressos esgotados/);
      assert.match(res.body, /Vagas disponíveis:<\/strong> 0/);
      assert.doesNotMatch(res.body, PURCHASE_FORM);
      assert.doesNotMatch(res.body, /Entre para comprar/);
    }
    assert.match((await get('/')).body, /Show Lotado/);
  });

  it('F4-C8: compra em evento sem vaga responde 409 com Ingressos esgotados', async () => {
    const id = await insertPublishedEvent(env.db, ORG_A, { capacity: 1 });
    assert.equal((await buy(id, card('0003'), participant)).statusCode, 303);
    const res = await buy(id, card('0001'), participant);
    assert.equal(res.statusCode, 409);
    assert.match(res.body, /Ingressos esgotados/);
    assert.doesNotMatch(res.body, PURCHASE_FORM);
    assert.equal(await ticketCount(), 1);
  });

  it('F4-C9: cartão inválido responde 422 com mensagem e não cria ingresso', async () => {
    const id = await insertPublishedEvent(env.db, ORG_A, { capacity: 3 });
    for (const cardNumber of ['123', '', '40000000000000011', '4000abcd00000001']) {
      const res = await buy(id, cardNumber, participant);
      assert.equal(res.statusCode, 422, cardNumber);
      assert.match(res.body, /O número do cartão precisa ter 16 dígitos\./);
    }
    const missing = await env.app.inject({ method: 'POST', url: `/events/${id}/purchase`, headers: { cookie: participant } });
    assert.equal(missing.statusCode, 422);
    assert.equal(await ticketCount(), 0);
  });

  it('F4-C10: cada participante vê só os próprios ingressos', async () => {
    const id = await insertPublishedEvent(env.db, ORG_A, { capacity: 5 });
    const other = await signupParticipant(env.app, 'b@example.com');
    assert.equal((await buy(id, card('0003'), participant)).statusCode, 303);
    assert.equal((await buy(id, card('0003'), other)).statusCode, 303);
    const { rows } = await env.db.query<{ code: string; buyer_email: string }>('SELECT code, buyer_email FROM tickets');
    const codeA = rows.find((r) => r.buyer_email === PARTICIPANT)!.code;
    const codeB = rows.find((r) => r.buyer_email === 'b@example.com')!.code;
    const pageA = (await get('/me/tickets', participant)).body;
    const pageB = (await get('/me/tickets', other)).body;
    assert.ok(pageA.includes(codeA) && !pageA.includes(codeB));
    assert.ok(pageB.includes(codeB) && !pageB.includes(codeA));
  });

  it('Meus ingressos exige participante', async () => {
    const anon = await get('/me/tickets');
    assert.equal(anon.statusCode, 302);
    assert.match(String(anon.headers.location), /^\/login/);
    assert.equal((await get('/me/tickets', orgA)).statusCode, 403);
  });

  it('textos do evento são escapados na vitrine e na página', async () => {
    const id = await insertPublishedEvent(env.db, ORG_A, { name: '<script>alert(1)</script>' });
    for (const url of ['/', `/events/${id}`]) {
      const res = await get(url);
      assert.doesNotMatch(res.body, /<script>alert/);
      assert.match(res.body, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    }
  });
});
