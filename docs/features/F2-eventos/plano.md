# F2 — Plano

1. `migrations/002_events.sql`.
2. `src/events/service.ts`: validação (R01), criar, editar (com lock), publicar, consultas do organizador e públicas.
3. `src/events/management.ts`: registro de seções da página de gestão.
4. `src/events/routes.ts`: rotas de gestão protegidas por `requireOrganizer`.
5. Registrar em `src/features.ts`.
6. Testes `tests/f2-events.test.ts` cobrindo F2-AC1..AC4 e X-F2-F1-1.
