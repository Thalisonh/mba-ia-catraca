# F3 — Motor de compras e gateway · Spec

Wave 3 · Consome: F1 (usuário), F2 (`events`, `lockEvent`, `addEditCheck`) · Provê: modelo `tickets`, `purchaseTicket`, gateway simulado, `availableSeats`, preço vigente por compra.

## Decisões técnicas

- **Modelo:** `tickets(id text uuid, event_id → events, user_id → users NULL, buyer_email, code UNIQUE, status pending|confirmed|declined|cancelled|refunded, checked_in bool, price_cents, card_last4, gateway_outcome approve|decline, gateway_resolve_at timestamptz, created_at, updated_at)`. O cartão completo nunca é gravado, só os 4 últimos dígitos.
- **R07 sob concorrência:** `purchaseTicket` abre transação, faz `SELECT ... FOR UPDATE` na linha do evento (serializa as compras do mesmo evento), conta pendentes + confirmados e só então insere. Compras de eventos diferentes não se bloqueiam. Testado com 30 compras simultâneas para 5 vagas.
- **Ordem de validação** (igual ao contrato da API): corpo inválido (`invalid_request`: e-mail mal formado, cartão ≠ 16 dígitos) → evento inexistente, rascunho ou cancelado (`event_not_available`) → sem vaga (`sold_out`). A validação do corpo acontece antes da transação, então cartão inválido nunca cria ingresso.
- **Resposta assíncrona do gateway (R06, R08):** a compra grava `gateway_outcome` e `gateway_resolve_at` (agora + atraso sorteado) e responde na hora com `pending`. Um worker no mesmo processo roda a cada `GATEWAY_TICK_MS` (250 ms) um único `UPDATE ... WHERE status = 'pending' AND gateway_resolve_at <= now()`. Como o estado fica no banco, uma reinicialização não perde respostas pendentes.
- **Atrasos (modo padrão):** final 0001 aprova e 0002 recusa em 2,0–4,5 s; 0003 aprova e 0004 recusa em 30,0–39,5 s; outro final recusa em 2,0–4,5 s. O teto fica abaixo de 5 s / 40 s para caber a latência do worker. `GATEWAY_DELAY_SCALE` multiplica os atrasos (os testes usam 0,005).
- **Resposta tardia (R11):** o `UPDATE` do worker só toca ingresso `pending`; se o cancelamento já mudou o status, a resposta é ignorada.
- **Recusa libera vaga (R08):** vagas ocupadas contam só `pending` e `confirmed`, então `declined` sai da conta automaticamente.
- **Código (R09):** 8 caracteres de um alfabeto sem caracteres ambíguos (sem 0/O, 1/I/L, nem Z), único por índice.
- **Preço vigente (R03, R12):** o ingresso grava `price_cents` do evento lido dentro da transação travada; mudanças de preço posteriores não alteram ingressos antigos.
- **Lotação (R03):** F3 registra em `addEditCheck` (F2) a regra "lotação ≥ ocupadas", checada com o evento travado.
- **Vagas (R05):** `availableSeats = cancelado ? 0 : capacity − ocupadas` (`src/tickets/seats.ts`).

## Interface provida

- `purchaseTicket(db, config, { eventId, cardNumber, buyerEmail, userId? }) → Ticket` ou `PurchaseError(code)`.
- `availableSeats(db, event)`, `occupiedSeats(db|tx, eventId)`, `availableSeatsByEvent(db, events)`.
- `getTicket`, `listUserTickets`, `TICKET_STATUS_LABEL`.
- `startGatewayWorker` (registrado em `src/jobs.ts`), `resolveDueTickets`.
