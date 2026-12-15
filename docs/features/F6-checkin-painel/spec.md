# F6 — Check-in e painel · Spec

Wave 4 (paralela) · Consome: F1 (`requireOrganizer`), F2 (`getOrganizerEvent`, `addManagementSection`, `renderManagementPage`, status `cancelled` do evento), F3 (modelo `tickets`, status, `price_cents`, `availableSeats`) · Provê: check-in (R10) e painel (R12) na página de gestão.

## Decisões técnicas

- Código em `src/checkin/` (`service.ts`, `routes.ts`), registrado em `src/features.ts`.
- **Seções na gestão** via `addManagementSection`: check-in (ordem 10) com formulário `POST /organizer/events/{id}/checkin` (campo `code`) e o resultado da última tentativa; painel (ordem 20).
- **Check-in (R10)** em transação: lê o evento com `FOR SHARE` e o ingresso pelo código com `FOR UPDATE` (dois porteiros com o mesmo código não liberam duas vezes). Primeira condição verdadeira, em ordem:
  1. código inexistente ou de outro evento → `Ingresso inválido para este evento`
  2. evento `cancelled` → `Evento cancelado`
  3. ingresso não `confirmed` → `Ingresso não confirmado`
  4. `checked_in = true` → `Ingresso já utilizado`
  5. senão marca `checked_in = true` → `Entrada liberada`
  O código é normalizado (trim + maiúsculas). A resposta é a própria página de gestão, com a mensagem na seção de check-in (`flash.checkin`).
- **Painel (R12)** numa única consulta agregada sobre `tickets` do evento (vitrine e API juntas):
  - Confirmados = `status = confirmed` (inclui quem fez check-in)
  - Pendentes = `status = pending`
  - Check-ins = `confirmed` com `checked_in`
  - Vagas disponíveis = `availableSeats` (R05; 0 se cancelado)
  - Receita = soma de `price_cents` dos `confirmed` (preço de cada compra), formatada `R$ 1.234,56`
  - Estornados = `status = refunded`
  Recusados, cancelados e estornados não entram na receita.
- **Isolamento (R13):** rota de check-in usa `requireOrganizer` + `getOrganizerEvent`; evento de outro organizador → 404.
