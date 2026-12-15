# F5 — Contrato

## Pré-requisitos de ambiente

- F1, F2 e F3 aprovadas. `npm run up` (ou com `CATRACA_PORT`/`COMPOSE_PROJECT_NAME`); chave `catraca-parceiro-demo-key`.
- Eventos criados e publicados pela UI do organizador (`org.a@catraca.dev` / `catraca123`).

## Itens verificáveis

| Item | Como verificar | Efeito esperado |
|---|---|---|
| F5-C1 | as 3 rotas sem `X-Api-Key` e com chave errada | 401 `{"error":"unauthorized"}` (6 chamadas) |
| F5-C2 | `GET /api/partner/events` com rascunho e publicado | só o publicado, com `id` (string), `name`, `startsAt`, `priceCents` (ex.: 10000), `availableSeats` |
| F5-C3 | `POST /api/partner/events/{id}/purchases` `{"buyerEmail":"p@x.com","cardNumber":"4000000000000004"}` | 202 `{"ticketId","code","status":"pending"}` |
| F5-C4 | compra com `cardNumber:"123"`, sem `buyerEmail`, e-mail sem `@`, JSON quebrado | 422 `{"error":"invalid_request"}` |
| F5-C5 | compra em rascunho, em id inexistente e em evento cancelado (status alterado no banco) | 404 `{"error":"event_not_available"}` |
| F5-C6 | compra em evento sem vaga | 409 `{"error":"sold_out"}` |
| F5-C7 | `GET /api/partner/tickets/{ticketId}` | 200 com `ticketId`, `code`, `eventId`, `status`, `checkedIn` (boolean) |
| F5-C8 | `GET /api/partner/tickets/nao-existe` | 404 `{"error":"ticket_not_found"}` |
| F5-C9 | evento com lotação 2; compra pela API; listagem | `availableSeats` cai para 1 |
| F5-C10 | evento com lotação 5; `seq 30 \| xargs -P 30 -I{} curl -s -o /dev/null -w "%{http_code}\n" ...` | exatamente 5×202 e 25×409 (repetir 2 vezes) |
| F5-C11 | ordem dos erros: chave errada + corpo inválido → 401; corpo inválido + evento inexistente → 422 | conforme |
| F5-C12 | `tests/f5-partner-api.test.ts` em `npm run gates` | todos passam |

## Mapeamento critério → item

| Critério | Itens |
|---|---|
| F5-AC1 | F5-C1, F5-C11 |
| F5-AC2 | F5-C2 |
| F5-AC3 | F5-C3, F5-C4, F5-C5, F5-C6, F5-C11 |
| F5-AC4 | F5-C7, F5-C8 |
| X-F5-F2-1 | F5-C2, F5-C5 |
| X-F5-F3-1 | F5-C9, F5-C10 |
