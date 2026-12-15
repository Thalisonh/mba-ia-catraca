import { withTx, type Db } from '../db.js';
import { EventStateError, lockEvent, type EventRow } from '../events/service.js';

export interface CancelResult {
  event: EventRow;
  /** Ingressos que estavam `confirmed` e viraram `refunded`. */
  refunded: number;
  /** Ingressos que estavam `pending` e viraram `cancelled`. */
  cancelled: number;
}

/**
 * Cancela um evento publicado (R11), de forma irreversível.
 *
 * Roda numa transação com o mesmo lock de evento das compras (`lockEvent`): compras
 * concorrentes esperam o commit e depois veem o evento `cancelled`. No mesmo commit,
 * confirmados viram `refunded` e pendentes viram `cancelled`; como o worker do gateway
 * só altera `pending`, uma resposta tardia não muda mais esses ingressos.
 *
 * Retorna null se o evento não existe ou é de outro organizador.
 * Lança `EventStateError` se o evento não está `published`.
 */
export async function cancelEvent(db: Db, organizerId: string, eventId: string): Promise<CancelResult | null> {
  return withTx(db, async (tx) => {
    const current = await lockEvent(tx, eventId);
    if (!current || current.organizerId !== organizerId) return null;
    if (current.status === 'cancelled') throw new EventStateError('Este evento já está cancelado.');
    if (current.status !== 'published') throw new EventStateError('Só evento publicado pode ser cancelado.');

    await tx.query(`UPDATE events SET status = 'cancelled', updated_at = now() WHERE id = $1`, [eventId]);
    // Um único UPDATE: se o worker do gateway estiver alterando a mesma linha, o Postgres
    // espera o commit dele e reavalia o WHERE e o CASE sobre a versão nova. Com dois UPDATEs
    // separados, um pendente confirmado entre os dois ficaria `confirmed` no evento cancelado.
    const { rows } = await tx.query<{ status: string }>(
      `UPDATE tickets
          SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END,
              updated_at = now()
        WHERE event_id = $1 AND status IN ('pending', 'confirmed')
        RETURNING status`,
      [eventId],
    );
    return {
      event: { ...current, status: 'cancelled' },
      refunded: rows.filter((r) => r.status === 'refunded').length,
      cancelled: rows.filter((r) => r.status === 'cancelled').length,
    };
  });
}
