# F3 — Contrato

## Pré-requisitos de ambiente

- F1 e F2 aprovadas. Itens com "teste" rodam dentro de `npm run gates` (Postgres descartável, `GATEWAY_DELAY_SCALE=0.005`).
- Itens com "ao vivo" usam `npm run up` (escala 1) e consultas `docker compose exec -T db psql -U catraca -d catraca`.

## Itens verificáveis

| Item | Como verificar | Efeito esperado |
|---|---|---|
| F3-C1 | teste: evento com lotação 2, uma compra 0001 | ingresso `pending` criado; `availableSeats` = 1 imediatamente |
| F3-C2 | teste: `purchaseTicket` retorna antes do gateway | status retornado `pending`, e `gateway_resolve_at` no futuro |
| F3-C3 | teste: evento com lotação 2 e 2 ingressos pendentes; nova compra | `PurchaseError('sold_out')`; nenhum ingresso criado |
| F3-C4 | teste: 30 `purchaseTicket` simultâneos em evento com lotação 5 (repetido 3 vezes) | exatamente 5 sucessos e 25 `sold_out` em cada rodada; ocupadas nunca > lotação |
| F3-C5 | teste: finais 0001, 0002, 0003, 0004 e 9999 com escala reduzida | `confirmed`, `declined`, `confirmed`, `declined`, `declined` |
| F3-C6 | teste: `gatewayPlan` com escala 1 | atrasos em [2000, 4500] ms para 0001/0002/outro e [30000, 39500] ms para 0003/0004 |
| F3-C7 | ao vivo: compra 0001 e consulta ao status após 5 s | `confirmed` |
| F3-C8 | teste: recusa libera vaga | depois de `declined`, `availableSeats` volta a subir e nova compra é aceita |
| F3-C9 | teste: cartão com 15, 17 dígitos ou letras; e-mail sem `@` | `PurchaseError('invalid_request')`, nenhum ingresso criado |
| F3-C10 | teste: códigos de 200 compras | todos distintos, 8 caracteres |
| F3-C11 | teste: compra, troca de preço do evento, nova compra | primeiro ingresso mantém o preço antigo, segundo grava o novo |
| F3-C12 | teste: ingresso marcado `cancelled` com resposta do gateway vencida | `resolveDueTickets` não muda o status |
| F3-C13 | teste: compra com `userId` (participante) e sem `userId` (parceiro) | ambas criadas; só a primeira tem `user_id` |
| F3-C14 | teste: compra em evento rascunho, cancelado e id inexistente | `PurchaseError('event_not_available')` |
| F3-C15 | teste: evento com 2 ocupadas; editar lotação para 1; depois para 3 | 1 é rejeitado com mensagem; 3 é aceito |
| F3-C16 | teste: evento cancelado | `availableSeats` = 0 |

## Mapeamento critério → item

| Critério | Itens |
|---|---|
| F3-AC1 | F3-C1, F3-C16 |
| F3-AC2 | F3-C1, F3-C2 |
| F3-AC3 | F3-C3, F3-C4 |
| F3-AC4 | F3-C5, F3-C6, F3-C7, F3-C8, F3-C9 |
| F3-AC5 | F3-C10 |
| F3-AC6 | F3-C11 |
| F3-AC7 | F3-C12 |
| X-F3-F1-1 | F3-C13 |
| X-F3-F2-1 | F3-C14 |
| X-F3-F2-2 | F3-C11, F3-C15 |
