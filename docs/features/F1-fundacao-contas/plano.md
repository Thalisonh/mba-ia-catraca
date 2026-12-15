# F1 — Plano

1. Configuração do projeto: `package.json`, `tsconfig`, Dockerfile multi-stage (`deps`, `gates`, `build`, `runtime`).
2. `compose.yaml` com `db` e `app` com healthchecks; `compose.gates.yaml` com banco em tmpfs; `scripts/gates.sh`.
3. `src/db.ts` (pool, migrações, `withTx`) e `migrations/001_users.sql`.
4. Contas: `passwords.ts`, `users.ts`, `session.ts`, `routes.ts`, `guards.ts`; layout HTML em `src/web/html.ts`.
5. Seed idempotente em `src/seed.ts`, chamada por `src/main.ts` a cada subida.
6. Testes em `tests/f1-accounts.test.ts` e helpers em `tests/helpers.ts`.
7. Rodar `npm run up`, `npm run down` e `npm run gates` de um clone limpo.
