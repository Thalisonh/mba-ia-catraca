# F4 — Contrato

## Pré-requisitos de ambiente

- F1, F2 e F3 aprovadas. `npm run up` (ou `CATRACA_PORT=<porta> COMPOSE_PROJECT_NAME=<nome> npm run up`) e `npm run gates`.
- Contas da seed (`org.a@catraca.dev`, `participante@catraca.dev`, senha `catraca123`); cookies com `curl -c/-b`.

## Itens verificáveis

| Item | Como verificar | Efeito esperado |
|---|---|---|
| F4-C1 | org A cria evento (rascunho); deslogado, `GET /` e `GET /events/{id}` | vitrine não lista; página do evento 404 |
| F4-C2 | org A publica; deslogado, `GET /` | evento listado com vagas disponíveis |
| F4-C3 | deslogado, `GET /events/{id}` | dados do evento, "Vagas disponíveis", link de login para comprar; `POST /events/{id}/purchase` sem sessão → 302 para `/login` |
| F4-C4 | org A, `GET /events/{id}` e `POST .../purchase` | página sem formulário de compra; POST → 403 |
| F4-C5 | participante, `POST /events/{id}/purchase` com `cardNumber=4000000000000001` | 303 para `/me/tickets`; ingresso aparece como `pendente` com código |
| F4-C6 | participante recarrega `/me/tickets` até 5 s depois | status `confirmado` |
| F4-C7 | evento com vagas 0 (lotação esgotada por pendentes), participante abre `/events/{id}` | texto `Ingressos esgotados` e nenhum formulário de compra |
| F4-C8 | participante faz `POST .../purchase` em evento sem vaga | 409 com `Ingressos esgotados` |
| F4-C9 | participante faz `POST .../purchase` com `cardNumber=123` | 422 com mensagem; nenhum ingresso criado |
| F4-C10 | participante B não vê em `/me/tickets` os ingressos do participante A | só os próprios |
| F4-C11 | `tests/f4-storefront.test.ts` em `npm run gates` | todos passam |

## Mapeamento critério → item

| Critério | Itens |
|---|---|
| F4-AC1 | F4-C1, F4-C2 |
| F4-AC2 | F4-C5, F4-C7, F4-C8, F4-C9 |
| F4-AC3 | F4-C5, F4-C6, F4-C10 |
| X-F4-F1-1 | F4-C3, F4-C4 |
| X-F4-F2-1 | F4-C1, F4-C2 |
| X-F4-F3-1 | F4-C5, F4-C6 |
