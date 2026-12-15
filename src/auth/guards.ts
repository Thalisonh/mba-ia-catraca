import type { FastifyReply, FastifyRequest } from 'fastify';
import { page } from '../web/html.js';

/** Garante que a rota só é usada por organizador. Retorna false e responde quando não é. */
export function requireOrganizer(req: FastifyRequest, reply: FastifyReply): boolean {
  if (!req.user) {
    void reply.redirect(`/login?next=${encodeURIComponent(req.url)}`);
    return false;
  }
  if (req.user.role !== 'organizer') {
    void reply.code(403).type('text/html').send(page('Acesso negado', req.user, '<p>Esta área é só para organizadores.</p>'));
    return false;
  }
  return true;
}

/** Garante que a rota só é usada por participante. */
export function requireParticipant(req: FastifyRequest, reply: FastifyReply): boolean {
  if (!req.user) {
    void reply.redirect(`/login?next=${encodeURIComponent(req.url)}`);
    return false;
  }
  if (req.user.role !== 'participant') {
    void reply.code(403).type('text/html').send(page('Acesso negado', req.user, '<p>Esta ação é só para participantes.</p>'));
    return false;
  }
  return true;
}
