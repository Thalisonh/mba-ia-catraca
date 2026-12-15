# F7 — Contrato

## Pré-requisitos de ambiente

- F1, F2 e F3 aprovadas. Itens "teste" em `npm run gates`; itens "ao vivo" com `npm run up`.
- Os critérios que dependem da F6 (check-in e painel depois do cancelamento) são verificados na integração da wave 4 (X-F7-F6-1), não neste contrato isolado.

## Itens verificáveis

| Item | Como verificar | Efeito esperado |
|---|---|---|
| F7-C1 | teste: evento publicado com 1 confirmado e 1 pendente (gateway lento); `cancelEvent` | evento `cancelled`; confirmado → `refunded`; pendente → `cancelled`, tudo antes de a função retornar |
| F7-C2 | teste: depois do cancelamento, a resposta do gateway do pendente vence e `resolveDueTickets` roda | ingresso continua `cancelled` |
| F7-C3 | teste: `listPublicEvents`/`getPublicEvent` | evento não aparece |
| F7-C4 | teste: `purchaseTicket` no evento cancelado | `event_not_available` |
| F7-C5 | teste: `availableSeats` | 0 |
| F7-C6 | teste: `updateEvent`/`publishEvent` e `cancelEvent` de novo | recusados (irreversível) |
| F7-C7 | teste: cancelar rascunho | recusado (409); evento continua rascunho |
| F7-C8 | teste: org B cancela evento de A pela rota | 404; evento de A inalterado |
| F7-C9 | teste: 20 compras disparadas em paralelo com o cancelamento | nenhum ingresso fica `pending` ou `confirmed` depois do commit do cancelamento |
| F7-C10 | ao vivo: org A publica evento, cancela pela página de gestão | página mostra aviso de cancelamento e não mostra formulário de edição nem botão Publicar/Cancelar |
| F7-C11 | `tests/f7-cancel.test.ts` em `npm run gates` | todos passam |

## Mapeamento critério → item

| Critério | Itens |
|---|---|
| F7-AC1 | F7-C1, F7-C3, F7-C4, F7-C6, F7-C7, F7-C10 |
| F7-AC2 | F7-C1, F7-C2, F7-C9 |
| X-F7-F1-1 | F7-C8 |
| X-F7-F2-1 | F7-C3, F7-C6, F7-C10 |
| X-F7-F3-1 | F7-C2, F7-C4, F7-C5 |
| X-F7-F6-1 | verificado na integração da wave 4 (relatório de integração) |
