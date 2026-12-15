# F2 — Contrato

## Pré-requisitos de ambiente

- F1 aprovada; `npm run up` rodando; seed com `org.a@catraca.dev` e `org.b@catraca.dev` (senha `catraca123`).
- Requisições com cookie de sessão obtido em `POST /login` (`curl -c jar -b jar`).

## Itens verificáveis

| Item | Como verificar | Efeito esperado |
|---|---|---|
| F2-C1 | como org A, `POST /organizer/events` com nome, local, `startsAt` no mês seguinte, `capacity=2`, `price=100` | 302 para `/organizer/events/{id}`; evento com status `draft` |
| F2-C2 | criar com `startsAt` de ontem | 422 com mensagem; nenhum evento criado |
| F2-C3 | criar com `capacity=0`, `capacity=1.5` ou `price=0` | 422 |
| F2-C4 | editar um evento colocando `startsAt` no passado | 422; evento inalterado |
| F2-C5 | `listPublicEvents` / `getPublicEvent` (teste automatizado) com o evento em rascunho | não aparece |
| F2-C6 | `POST /organizer/events/{id}/publish` | status `published`; aparece em `listPublicEvents` |
| F2-C7 | `GET /organizer/events/{id}` como dono | 200 com dados, formulário de edição e botão Publicar (se rascunho) |
| F2-C8 | como org B: `GET /organizer/events` e `GET /organizer/events/{id do evento de A}`, `POST .../edit` e `.../publish` | lista não contém o evento de A; as rotas do evento de A respondem 404 sem o nome do evento |
| F2-C9 | como participante: `GET /organizer/events` | 403 sem a lista; sem sessão: 302 para `/login` |
| F2-C10 | edição de evento com status `cancelled` (teste automatizado) | recusada |
| F2-C11 | `tests/f2-events.test.ts` dentro de `npm run gates` | todos passam |

## Mapeamento critério → item

| Critério | Itens |
|---|---|
| F2-AC1 | F2-C1, F2-C2, F2-C3, F2-C4 |
| F2-AC2 | F2-C1, F2-C5, F2-C6 |
| F2-AC3 | F2-C7 |
| F2-AC4 | F2-C8 |
| F2-AC5 | F2-C10 (a parte de lotação é verificada no contrato da F3, X-F3-F2-2) |
| X-F2-F1-1 | F2-C9 |
