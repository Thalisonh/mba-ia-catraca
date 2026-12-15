import type { FastifyReply, FastifyRequest } from 'fastify';
import { page } from '../web/html.js';

/**
 * Manda o visitante para o login. Só GET volta para a mesma URL depois do login:
 * uma ação POST (publicar, check-in...) não tem página GET para onde voltar.
 */
function redirectToLogin(req: FastifyRequest, reply: FastifyReply): void {
  const next = req.method === 'GET' ? `?next=${encodeURIComponent(req.url)}` : '';
  void reply.redirect(`/login${next}`);
}

/** Garante que a rota só é usada por organizador. Retorna false e responde quando não é. */
export function requireOrganizer(req: FastifyRequest, reply: FastifyReply): boolean {
  if (!req.user) {
    redirectToLogin(req, reply);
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
    redirectToLogin(req, reply);
    return false;
  }
  if (req.user.role !== 'participant') {
    void reply.code(403).type('text/html').send(page('Acesso negado', req.user, '<p>Esta ação é só para participantes.</p>'));
    return false;
  }
  return true;
}
