import formbody from '@fastify/formbody';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { authRoutes } from './auth/routes.js';
import { decodeSession, parseCookies, SESSION_COOKIE } from './auth/session.js';
import { findUserById, type User } from './auth/users.js';
import { page } from './web/html.js';
import { registerFeatures } from './features.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
    config: Config;
  }
  interface FastifyRequest {
    user: User | null;
  }
}

export async function buildApp(db: Db, config: Config): Promise<FastifyInstance> {
  const app = Fastify({ logger: process.env.NODE_ENV === 'test' ? false : { level: 'info' } });
  app.decorate('db', db);
  app.decorate('config', config);
  app.decorateRequest('user', null);
  await app.register(formbody);

  app.addHook('preHandler', async (req) => {
    const userId = decodeSession(parseCookies(req.headers.cookie)[SESSION_COOKIE], config.sessionSecret);
    req.user = userId ? await findUserById(db, userId) : null;
  });

  app.get('/health', async () => ({ status: 'ok' }));
  await app.register(authRoutes);
  await registerFeatures(app);

  app.setNotFoundHandler(async (req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'not_found' });
    return reply.code(404).type('text/html').send(page('Página não encontrada', req.user, '<p>Nada por aqui.</p>'));
  });

  return app;
}
