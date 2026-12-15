# F6 — Contrato

## Pré-requisitos de ambiente

- F1, F2 e F3 aprovadas. Itens "teste" rodam em `npm run gates`; itens "ao vivo" com `npm run up` e a UI do organizador.
- Ingressos podem ser criados com `purchaseTicket` (testes) ou, depois da integração, pela API de parceiros.

## Itens verificáveis

| Item | Como verificar | Efeito esperado |
|---|---|---|
| F6-C1 | teste: código confirmado do evento | `Entrada liberada`; `checked_in = true` |
| F6-C2 | teste: mesmo código de novo | `Ingresso já utilizado` |
| F6-C3 | teste: código pendente e código recusado | `Ingresso não confirmado` |
| F6-C4 | teste: `ZZZZZZZZ` e código de outro evento | `Ingresso inválido para este evento` |
| F6-C5 | teste: evento com status `cancelled`, código do evento (confirmado ou estornado) | `Evento cancelado` |
| F6-C6 | teste: código de outro evento cancelado | `Ingresso inválido para este evento` (regra 1 antes da 2) |
| F6-C7 | teste: 10 check-ins simultâneos do mesmo código confirmado | exatamente 1 `Entrada liberada` |
| F6-C8 | teste: painel com 2 confirmados a R$100, troca de preço para R$150, 1 confirmado a R$150, 1 check-in, 1 recusado | Confirmados 3, Pendentes 0, Check-ins 1, Vagas = lotação − 3, Receita `R$ 350,00`, Estornados 0 |
| F6-C9 | teste: ingressos `refunded` e `cancelled` | não entram em Receita nem em Confirmados; `refunded` conta em Estornados |
| F6-C10 | ao vivo: página de gestão do dono | seções de check-in e painel com os 6 rótulos |
| F6-C11 | ao vivo: org B faz `POST /organizer/events/{evento de A}/checkin` | 404, sem dados |
| F6-C12 | `tests/f6-checkin-dashboard.test.ts` em `npm run gates` | todos passam |

## Mapeamento critério → item

| Critério | Itens |
|---|---|
| F6-AC1 | F6-C1, F6-C2, F6-C3, F6-C4, F6-C5, F6-C7 |
| F6-AC2 | F6-C8, F6-C9, F6-C10 |
| X-F6-F1-1 | F6-C11 |
| X-F6-F2-1 | F6-C4, F6-C5, F6-C6 |
| X-F6-F3-1 | F6-C8, F6-C9 |
