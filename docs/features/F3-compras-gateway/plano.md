# F3 — Plano

1. `migrations/003_tickets.sql`.
2. `src/tickets/gateway.ts`: plano do gateway por final do cartão, worker e `resolveDueTickets`.
3. `src/tickets/codes.ts`: gerador de código.
4. `src/tickets/seats.ts`: ocupadas e disponíveis.
5. `src/tickets/purchase.ts`: `purchaseTicket` com lock do evento.
6. `src/tickets/index.ts`: registra a regra de lotação em F2 e exporta a interface.
7. Registrar o worker em `src/jobs.ts`.
8. Testes `tests/f3-purchase.test.ts` (inclui concorrência e gateway com atraso reduzido) e um teste do plano do gateway com a escala padrão.
