import type { FastifyInstance } from 'fastify';

/**
 * Ponto único de registro das rotas das features.
 * Cada feature acrescenta uma linha aqui, para que as branches de uma wave paralela
 * só se toquem neste arquivo.
 */
export async function registerFeatures(app: FastifyInstance): Promise<void> {
  // features das waves 2-4 são registradas aqui
  void app;
}
