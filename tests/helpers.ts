import type { FastifyInstance } from 'fastify';
import { loadConfig, type Config } from '../src/config.js';
import { createPool, migrate, type Db } from '../src/db.js';
import { seed } from '../src/seed.js';
import { buildApp } from '../src/server.js';
import { startBackgroundJobs } from '../src/jobs.js';

export interface TestEnv {
  db: Db;
  app: FastifyInstance;
  config: Config;
  close: () => Promise<void>;
}

/** Atrasos do gateway reduzidos para os testes: 0001 resolve em ~10-23 ms. */
export const TEST_DELAY_SCALE = 0.005;

export async function setupTestEnv(overrides: Partial<Config> = {}): Promise<TestEnv> {
  const config: Config = { ...loadConfig(), gatewayDelayScale: TEST_DELAY_SCALE, gatewayTickMs: 20, ...overrides };
  const db = createPool(config.databaseUrl);
  await migrate(db);
  await resetDb(db);
  const app = await buildApp(db, config);
  const stopJobs = startBackgroundJobs(db, config, app.log);
  return {
    db,
    app,
    config,
    close: async () => {
      stopJobs();
      await app.close();
      await db.end();
    },
  };
}

export async function resetDb(db: Db): Promise<void> {
  const { rows } = await db.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'",
  );
  if (rows.length) await db.query(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  await seed(db);
}

export function cookieFrom(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie'];
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (typeof first !== 'string') throw new Error('resposta sem set-cookie');
  return first.split(';')[0]!;
}

export async function login(app: FastifyInstance, email: string, password = 'catraca123'): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/login', payload: { email, password } });
  if (res.statusCode !== 302) throw new Error(`login falhou para ${email}: ${res.statusCode}`);
  return cookieFrom(res);
}

export const ORG_A = 'org.a@catraca.dev';
export const ORG_B = 'org.b@catraca.dev';
export const PARTICIPANT = 'participante@catraca.dev';

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Espera até fn() retornar verdadeiro ou estourar o tempo. */
export async function waitFor(fn: () => Promise<boolean>, timeoutMs = 3000, stepMs = 20): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return;
    await sleep(stepMs);
  }
  throw new Error(`condição não atingida em ${timeoutMs} ms`);
}

import { toLocalInput } from '../src/events/routes.js';

export function futureInput(days = 30): string {
  return toLocalInput(new Date(Date.now() + days * 24 * 3600 * 1000));
}

/** Cria um evento pela UI como o organizador do cookie e devolve o id. */
export async function createEventViaUi(
  app: FastifyInstance,
  cookie: string,
  fields: Partial<{ name: string; venue: string; startsAt: string; capacity: string; price: string }> = {},
): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/organizer/events',
    headers: { cookie },
    payload: { name: 'Show Teste', venue: 'Teatro', startsAt: futureInput(), capacity: '2', price: '100', ...fields },
  });
  if (res.statusCode !== 302) throw new Error(`criação falhou: ${res.statusCode} ${res.body.slice(0, 300)}`);
  return String(res.headers.location).split('/').pop()!;
}

export async function publishViaUi(app: FastifyInstance, cookie: string, eventId: string): Promise<void> {
  const res = await app.inject({ method: 'POST', url: `/organizer/events/${eventId}/publish`, headers: { cookie } });
  if (res.statusCode !== 200) throw new Error(`publicação falhou: ${res.statusCode}`);
}

/** id do usuário da seed pelo e-mail. */
export async function userId(db: Db, email: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email]);
  return rows[0]!.id;
}

/** Cria e publica um evento direto no banco (atalho para testes de F3 em diante). */
export async function insertPublishedEvent(
  db: Db,
  organizerEmail: string,
  fields: Partial<{ capacity: number; priceCents: number; status: string; name: string }> = {},
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO events (organizer_id, name, venue, starts_at, capacity, price_cents, status)
     VALUES ($1, $2, 'Local', now() + interval '30 days', $3, $4, $5) RETURNING id`,
    [await userId(db, organizerEmail), fields.name ?? 'Evento', fields.capacity ?? 5, fields.priceCents ?? 10000, fields.status ?? 'published'],
  );
  return rows[0]!.id;
}

export const card = (last4: string) => `400000000000${last4}`;
