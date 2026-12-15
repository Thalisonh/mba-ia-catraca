import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { requireOrganizer } from '../src/auth/guards.js';
import { seed } from '../src/seed.js';
import { cookieFrom, login, ORG_A, PARTICIPANT, resetDb, setupTestEnv, type TestEnv } from './helpers.js';

describe('F1 — fundação e contas', () => {
  let env: TestEnv;
  before(async () => {
    env = await setupTestEnv();
    // rota de sonda para exercitar a guarda de organizador (F1-AC5)
    env.app.get('/organizer/probe', async (req, reply) => {
      if (!requireOrganizer(req, reply)) return reply;
      return 'conteúdo de organizador';
    });
    env.app.post('/organizer/probe/action', async (req, reply) => {
      if (!requireOrganizer(req, reply)) return reply;
      return 'ação de organizador';
    });
  });
  after(async () => env.close());
  beforeEach(async () => resetDb(env.db));

  it('F1-AC2: seed cria 2 organizadores e 1 participante e é idempotente', async () => {
    await seed(env.db);
    await seed(env.db);
    const { rows } = await env.db.query<{ role: string; n: number }>('SELECT role, count(*)::int AS n FROM users GROUP BY role ORDER BY role');
    assert.deepEqual(rows, [
      { role: 'organizer', n: 2 },
      { role: 'participant', n: 1 },
    ]);
  });

  it('health responde 200', async () => {
    const res = await env.app.inject({ method: 'GET', url: '/health' });
    assert.equal(res.statusCode, 200);
  });

  it('F1-AC3: participante cria conta, entra e sai', async () => {
    const signup = await env.app.inject({
      method: 'POST',
      url: '/signup',
      payload: { name: 'Nova Pessoa', email: 'nova@example.com', password: 'segredo1' },
    });
    assert.equal(signup.statusCode, 302);
    const cookie = cookieFrom(signup);
    const home = await env.app.inject({ method: 'GET', url: '/login', headers: { cookie } });
    assert.match(home.body, /Olá, Nova Pessoa/);

    const again = await login(env.app, 'nova@example.com', 'segredo1');
    assert.ok(again);

    const out = await env.app.inject({ method: 'POST', url: '/logout', headers: { cookie } });
    assert.equal(out.statusCode, 302);
    assert.match(String(out.headers['set-cookie']), /Max-Age=0/);
  });

  it('F1-AC3: e-mail repetido ou mal formado é rejeitado', async () => {
    const dup = await env.app.inject({
      method: 'POST',
      url: '/signup',
      payload: { name: 'Outra', email: PARTICIPANT.toUpperCase(), password: 'segredo1' },
    });
    assert.equal(dup.statusCode, 422);
    assert.match(dup.body, /já está cadastrado/);
    const bad = await env.app.inject({ method: 'POST', url: '/signup', payload: { name: 'X', email: 'sem-arroba', password: 'segredo1' } });
    assert.equal(bad.statusCode, 422);
  });

  it('login com senha errada é recusado', async () => {
    const res = await env.app.inject({ method: 'POST', url: '/login', payload: { email: ORG_A, password: 'errada' } });
    assert.equal(res.statusCode, 401);
  });

  it('F1-AC4: cadastro pela UI sempre cria participante, mesmo pedindo outro papel', async () => {
    await env.app.inject({
      method: 'POST',
      url: '/signup',
      payload: { name: 'Espertinho', email: 'org.fake@example.com', password: 'segredo1', role: 'organizer' },
    });
    const { rows } = await env.db.query<{ role: string }>("SELECT role FROM users WHERE email = 'org.fake@example.com'");
    assert.equal(rows[0]?.role, 'participant');
  });

  it('F1-AC5: visitante é levado ao login e participante recebe 403 na área de organizador', async () => {
    const visitor = await env.app.inject({ method: 'GET', url: '/organizer/probe' });
    assert.equal(visitor.statusCode, 302);
    assert.match(String(visitor.headers.location), /^\/login/);

    const cookie = await login(env.app, PARTICIPANT);
    const participant = await env.app.inject({ method: 'GET', url: '/organizer/probe', headers: { cookie } });
    assert.equal(participant.statusCode, 403);
    assert.doesNotMatch(participant.body, /conteúdo de organizador/);

    const org = await env.app.inject({ method: 'GET', url: '/organizer/probe', headers: { cookie: await login(env.app, ORG_A) } });
    assert.equal(org.statusCode, 200);
  });

  it('cookie de sessão adulterado é ignorado', async () => {
    const res = await env.app.inject({ method: 'GET', url: '/organizer/probe', headers: { cookie: 'catraca_sid=forjado.assinatura' } });
    assert.equal(res.statusCode, 302);
  });

  it('login volta para a página GET de origem, mas não para uma ação POST', async () => {
    const get = await env.app.inject({ method: 'GET', url: '/organizer/probe' });
    assert.equal(get.headers.location, '/login?next=%2Forganizer%2Fprobe');
    const post = await env.app.inject({ method: 'POST', url: '/organizer/probe/action' });
    assert.equal(post.statusCode, 302);
    assert.equal(post.headers.location, '/login');

    const back = await env.app.inject({ method: 'POST', url: '/login', payload: { email: ORG_A, password: 'catraca123', next: '/organizer/probe' } });
    assert.equal(back.headers.location, '/organizer/probe');
    for (const evil of ['//evil.example', '/\\evil.example', 'https://evil.example']) {
      const res = await env.app.inject({ method: 'POST', url: '/login', payload: { email: ORG_A, password: 'catraca123', next: evil } });
      assert.equal(res.headers.location, '/organizer/events', evil);
    }
  });
});
