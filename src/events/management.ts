import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { EventRow } from './service.js';

export interface SectionContext {
  app: FastifyInstance;
  req: FastifyRequest;
  event: EventRow;
  /** Mensagem de resultado da última ação desta seção (ex.: resposta do check-in). */
  flash: Record<string, string>;
}

type Section = { order: number; render: (ctx: SectionContext) => Promise<string> };
const sections: Section[] = [];

/**
 * Acrescenta uma seção à página de gestão do evento (R04).
 * Usado pelas features da wave 4 (check-in, painel, cancelamento) sem editar a página.
 */
export function addManagementSection(order: number, render: (ctx: SectionContext) => Promise<string>): void {
  sections.push({ order, render });
  sections.sort((a, b) => a.order - b.order);
}

export async function renderSections(ctx: SectionContext): Promise<string> {
  const parts = await Promise.all(sections.map((s) => s.render(ctx)));
  return parts.join('\n');
}
