import { randomInt } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../config.js';
import type { Db } from '../db.js';

export interface GatewayPlan {
  outcome: 'approve' | 'decline';
  delayMs: number;
}

const FAST: [number, number] = [2000, 4500];
const SLOW: [number, number] = [30000, 39500];

/** Gateway simulado: o final do cartão decide o resultado e a faixa de atraso. */
export function gatewayPlan(cardNumber: string, scale: number): GatewayPlan {
  const last4 = cardNumber.slice(-4);
  const table: Record<string, { outcome: 'approve' | 'decline'; range: [number, number] }> = {
    '0001': { outcome: 'approve', range: FAST },
    '0002': { outcome: 'decline', range: FAST },
    '0003': { outcome: 'approve', range: SLOW },
    '0004': { outcome: 'decline', range: SLOW },
  };
  const entry = table[last4] ?? { outcome: 'decline' as const, range: FAST };
  const [min, max] = entry.range;
  return { outcome: entry.outcome, delayMs: Math.round(randomInt(min, max + 1) * scale) };
}

/**
 * Aplica as respostas do gateway que já venceram.
 * Só toca ingressos ainda pendentes: resposta tardia de ingresso cancelado é ignorada (R11).
 */
export async function resolveDueTickets(db: Db): Promise<number> {
  const res = await db.query(
    `UPDATE tickets
        SET status = CASE gateway_outcome WHEN 'approve' THEN 'confirmed' ELSE 'declined' END,
            updated_at = now()
      WHERE status = 'pending' AND gateway_resolve_at <= now()`,
  );
  return res.rowCount ?? 0;
}

export function startGatewayWorker(db: Db, config: Config, log: FastifyBaseLogger): () => void {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await resolveDueTickets(db);
    } catch (err) {
      log.error({ err }, 'falha ao processar respostas do gateway');
    } finally {
      running = false;
    }
  }, config.gatewayTickMs);
  timer.unref();
  return () => clearInterval(timer);
}
