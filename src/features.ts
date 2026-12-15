import type { FastifyInstance } from 'fastify';
import { eventRoutes } from './events/routes.js';

/**
 * Ponto único de registro das rotas das features.
 * Cada feature acrescenta uma linha aqui, para que as branches de uma wave paralela
 * só se toquem neste arquivo.
 */
export async function registerFeatures(app: FastifyInstance): Promise<void> {
  await app.register(eventRoutes); // F2
}
