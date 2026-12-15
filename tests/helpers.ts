import type { FastifyInstance } from 'fastify';
import { loadConfig, type Config } from '../src/config.js';
import { createPool, migrate, type Db } from '../src/db.js';
import { seed } from '../src/seed.js';
import { buildApp } from '../src/server.js';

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
  return {
    db,
    app,
    config,
    close: async () => {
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
