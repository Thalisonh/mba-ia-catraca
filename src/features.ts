import type { FastifyInstance } from 'fastify';
import { eventRoutes } from './events/routes.js';
import { registerPurchaseEngine } from './tickets/index.js';
import { storefrontRoutes } from './storefront/routes.js'; // F4
import { partnerRoutes } from './partner/routes.js'; // F5
import { checkinRoutes } from './checkin/routes.js';
import { cancelRoutes } from './cancel/routes.js'; // F7

/**
 * Ponto único de registro das rotas das features.
 * Cada feature acrescenta uma linha aqui, para que as branches de uma wave paralela
 * só se toquem neste arquivo.
 */
export async function registerFeatures(app: FastifyInstance): Promise<void> {
  await app.register(eventRoutes); // F2
  registerPurchaseEngine(); // F3
  await app.register(storefrontRoutes); // F4
  await app.register(partnerRoutes, { prefix: '/api/partner' }); // F5
  await app.register(checkinRoutes); // F6
  await app.register(cancelRoutes); // F7
}
