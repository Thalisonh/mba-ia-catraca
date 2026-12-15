import type { FastifyBaseLogger } from 'fastify';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { startGatewayWorker } from './tickets/gateway.js';

/** Inicia os processos de fundo. Retorna a função que os para. */
export function startBackgroundJobs(db: Db, config: Config, log: FastifyBaseLogger): () => void {
  const stops: Array<() => void> = [];
  stops.push(startGatewayWorker(db, config, log)); // F3
  return () => stops.forEach((stop) => stop());
}
