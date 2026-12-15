# F1 — Contrato

## Pré-requisitos de ambiente

- Docker com Compose v2 e Node.js LTS no host.
- Porta 3000 livre.
- Clone limpo do repositório na raiz.

## Itens verificáveis

| Item | Como verificar | Efeito esperado |
|---|---|---|
| F1-C1 | `npm run up` | termina com código 0; `curl -s localhost:3000/health` → `{"status":"ok"}` |
| F1-C2 | `npm run down`; depois `docker ps --filter name=catraca -q` e `curl -s -m 3 localhost:3000/health` | nenhum container listado; curl falha (porta fechada) |
| F1-C3 | `npm run gates` | termina com código 0 e imprime `gates: APROVADO` |
| F1-C4 | depois de `npm run up` duas vezes seguidas (com `down` entre elas ou não): `docker compose exec db psql -U catraca -tAc "select role, count(*) from users group by role order by role"` | `organizer|2` e `participant|1` |
| F1-C5 | `POST /login` com `org.a@catraca.dev` / `catraca123` | 302 com cookie `catraca_sid` |
| F1-C6 | `POST /signup` (nome, e-mail novo, senha ≥ 6) | 302 com cookie; páginas seguintes mostram "Olá, <nome>" |
| F1-C7 | `POST /signup` com e-mail já usado (qualquer caixa) ou sem `@` | 422 com mensagem de erro |
| F1-C8 | `POST /logout` | cookie expirado (`Max-Age=0`) |
| F1-C9 | `POST /signup` com campo extra `role=organizer` | conta criada com papel `participant` |
| F1-C10 | não existe link nem rota de cadastro de organizador | apenas `/signup` (participante) existe |
| F1-C11 | rota protegida por `requireOrganizer`: sem sessão / como participante | 302 para `/login?next=...` / 403 sem conteúdo |
| F1-C12 | teste automatizado `tests/f1-accounts.test.ts` | todos passam dentro de `npm run gates` |

## Mapeamento critério → item

| Critério | Itens |
|---|---|
| F1-AC1 | F1-C1, F1-C2, F1-C3 |
| F1-AC2 | F1-C4, F1-C12 |
| F1-AC3 | F1-C5, F1-C6, F1-C7, F1-C8, F1-C12 |
| F1-AC4 | F1-C9, F1-C10 |
| F1-AC5 | F1-C11, F1-C12 |
