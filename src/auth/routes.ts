import type { FastifyInstance } from 'fastify';
import { esc, page } from '../web/html.js';
import { clearSessionCookie, encodeSession, sessionCookie } from './session.js';
import { authenticate, createParticipant, SignupError } from './users.js';

function safeNext(next: unknown): string {
  return typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') && !next.includes('\\') ? next : '';
}

function loginForm(error = '', next = '', email = ''): string {
  return `${error ? `<p class="error">${esc(error)}</p>` : ''}
<form method="post" action="/login">
  <input type="hidden" name="next" value="${esc(next)}">
  <label>E-mail <input name="email" type="email" required value="${esc(email)}"></label>
  <label>Senha <input name="password" type="password" required></label>
  <button type="submit">Entrar</button>
</form>
<p>Ainda não tem conta? <a href="/signup">Crie uma</a>.</p>`;
}

function signupForm(error = '', values: { name?: string; email?: string } = {}): string {
  return `${error ? `<p class="error">${esc(error)}</p>` : ''}
<form method="post" action="/signup">
  <label>Nome <input name="name" required value="${esc(values.name)}"></label>
  <label>E-mail <input name="email" type="email" required value="${esc(values.email)}"></label>
  <label>Senha <input name="password" type="password" required minlength="6"></label>
  <button type="submit">Criar conta</button>
</form>`;
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get('/login', async (req, reply) => {
    const next = safeNext((req.query as Record<string, unknown>).next);
    return reply.type('text/html').send(page('Entrar', req.user, loginForm('', next)));
  });

  app.post('/login', async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, string>;
    const next = safeNext(body.next);
    const user = await authenticate(app.db, body.email ?? '', body.password ?? '');
    if (!user) {
      return reply.code(401).type('text/html').send(page('Entrar', null, loginForm('E-mail ou senha inválidos.', next, body.email)));
    }
    reply.header('set-cookie', sessionCookie(encodeSession(user.id, app.config.sessionSecret)));
    return reply.redirect(next || (user.role === 'organizer' ? '/organizer/events' : '/'));
  });

  app.get('/signup', async (req, reply) => reply.type('text/html').send(page('Criar conta', req.user, signupForm())));

  app.post('/signup', async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, string>;
    try {
      const user = await createParticipant(app.db, { name: body.name ?? '', email: body.email ?? '', password: body.password ?? '' });
      reply.header('set-cookie', sessionCookie(encodeSession(user.id, app.config.sessionSecret)));
      return reply.redirect('/');
    } catch (err) {
      if (err instanceof SignupError) {
        return reply.code(422).type('text/html').send(page('Criar conta', null, signupForm(err.message, body)));
      }
      throw err;
    }
  });

  app.post('/logout', async (_req, reply) => {
    reply.header('set-cookie', clearSessionCookie());
    return reply.redirect('/');
  });
}
