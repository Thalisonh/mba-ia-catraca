# F7 — Cancelamento de evento · Spec

Wave 4 (paralela) · Consome: F1 (`requireOrganizer`), F2 (`lockEvent`, `getOrganizerEvent`, `addManagementSection`, `renderManagementPage`, bloqueio de edição/publicação de `cancelled`), F3 (modelo `tickets`, worker que só toca `pending`) · Provê: cancelamento irreversível (R11).

## Decisões técnicas

- Código em `src/cancel/` (`service.ts`, `routes.ts`), registrado em `src/features.ts`.
- **Seção na gestão** (ordem 30) via `addManagementSection`: botão "Cancelar evento" com aviso de que é irreversível, só para evento `published`. Para rascunho, texto explicando que só evento publicado pode ser cancelado; para cancelado, nada.
- **`cancelEvent(db, organizerId, eventId)`** numa transação com `lockEvent` (o mesmo lock das compras):
  1. evento inexistente ou de outro organizador → null (rota responde 404);
  2. status ≠ `published` → erro de estado (409);
  3. `UPDATE events SET status = 'cancelled'`;
  4. um único `UPDATE tickets SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END WHERE event_id = $1 AND status IN ('pending','confirmed')`. Precisa ser um comando só: com dois UPDATEs, o worker do gateway pode confirmar um pendente entre eles e deixar um ingresso `confirmed` num evento cancelado. Num comando só, o Postgres espera o commit do worker e reavalia a linha (encontrado na implementação e confirmado pelo avaliador).
  Tudo no mesmo commit: o prazo de 10 s de R11 é cumprido na hora, e nenhuma compra entra entre o cancelamento e o estorno (as compras esperam o lock e depois veem `cancelled`).
- **Resposta tardia do gateway:** o worker de F3 só atualiza `pending`; como os pendentes viram `cancelled` no cancelamento, uma resposta que chega depois não muda nada. Se o worker e o cancelamento disputarem a mesma linha, o Postgres serializa: ou o worker confirma antes e o cancelamento estorna, ou o worker reavalia o `WHERE` e pula.
- **Irreversível:** não existe rota de "descancelar"; F2 já recusa editar e publicar evento `cancelled`; F2/F3 já tiram `cancelled` da vitrine, da API e das compras.
- Resposta: página de gestão com aviso "Evento cancelado. N ingressos estornados e M cancelados." (singular quando o número é 1: "1 ingresso estornado", "1 cancelado")
