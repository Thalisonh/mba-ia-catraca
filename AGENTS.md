# AGENTS.md — Catraca

Guia para agentes que implementam ou avaliam features deste repositório.

## Comandos

| Ação | Comando |
|---|---|
| Subir tudo (com seed) | `npm run up` → http://localhost:3000 |
| Derrubar tudo | `npm run down` |
| Gates (tipos + testes) | `npm run gates` → `gates: APROVADO` |
| Logs da aplicação | `npm run logs` |

Testes rodam só dentro do container de gates (Postgres descartável). Não rode `npm test` contra o banco do `npm run up`: os testes truncam as tabelas.

## Regras

1. Toda feature segue o PRD (`docs/PRD.md`): não implemente critério que não está lá; mude o PRD primeiro.
2. Antes de codar, a feature tem `spec.md`, `plano.md` e `contrato.md` em `docs/features/<ID>-<nome>/`.
3. Implemente na ordem das waves. Na wave paralela, cada feature em sua branch/worktree `feature/<ID>-<nome>`, integrada por PR.
4. Rotas novas entram só por `src/features.ts`; processos de fundo só por `src/jobs.ts`.
5. Regras de negócio que dependem de concorrência (lotação, cancelamento) usam transação com `SELECT ... FOR UPDATE` no evento (`src/db.ts#withTx`). Uma operação que só precisa que o evento não mude enquanto decide (ex.: check-in) pode usar `FOR SHARE` no evento e `FOR UPDATE` na linha que altera.
6. Status de ingresso usa os valores da API (`pending`, `confirmed`, `declined`, `cancelled`, `refunded`); a UI traduz.
7. `npm run gates` precisa passar antes de abrir PR ou pedir avaliação.
8. Quem implementa não avalia. A avaliação é feita por um agente com contexto separado, que lê só o contrato e o código, e grava um relatório **novo** em `docs/features/<ID>-<nome>/avaliacoes/`. Relatório commitado nunca é editado: correção gera outro relatório.
9. Depois de cada avaliação, atualize `docs/estado.json` (status e relatório mais recente).

## Mapa de artefatos

| Artefato | Caminho |
|---|---|
| PRD (features, dependências, waves, critérios) | `docs/PRD.md` |
| Spec, plano, contrato e avaliações de cada feature | `docs/features/F<n>-*/` |
| Estado do projeto | `docs/estado.json` |
| Código | `src/` (uma pasta por domínio) |
| Migrações | `migrations/` |
| Testes | `tests/` |
| Harness | `package.json` (scripts), `compose.yaml`, `compose.gates.yaml`, `scripts/gates.sh` |
| Prompt de avaliação | `docs/avaliacao.md` |
| Avaliações da integração (fluxo completo) | `docs/avaliacoes/integracao-wave4/` |
| Como rodar, credenciais, decisões | `README.md` |
