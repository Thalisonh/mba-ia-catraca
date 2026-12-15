import type { FastifyBaseLogger } from 'fastify';
import type { Config } from './config.js';
import type { Db } from './db.js';

/** Inicia os processos de fundo (ex.: worker do gateway). Retorna a função que os para. */
export function startBackgroundJobs(db: Db, config: Config, log: FastifyBaseLogger): () => void {
  const stops: Array<() => void> = [];
  void db;
  void config;
  void log;
  return () => stops.forEach((stop) => stop());
}
