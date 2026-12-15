# F5 — API de parceiros · Spec

Wave 4 (paralela) · Consome: F2 (`listPublicEvents`, `getPublicEvent`), F3 (`purchaseTicket`, `availableSeatsByEvent`, `getTicket`) · Provê: as três rotas do contrato fixo.

## Decisões técnicas

- Código em `src/partner/routes.ts`, registrado em `src/features.ts` como plugin com prefixo `/api/partner`.
- **Autenticação:** hook `onRequest` do plugin compara `X-Api-Key` com `PARTNER_API_KEY` (`timingSafeEqual`). Roda antes do parse do corpo, então chave ausente/errada → 401 `{"error":"unauthorized"}` sempre vem primeiro. A chave padrão do ambiente local é `catraca-parceiro-demo-key`.
- **Corpo inválido:** JSON mal formado, corpo vazio, tipo de conteúdo errado ou corpo que não é objeto → 422 `{"error":"invalid_request"}` (error handler do plugin mapeia os erros de parse do Fastify). Campos são validados por `purchaseTicket` (e-mail com `@` e domínio, cartão com exatamente 16 dígitos, ambos strings).
- **Ordem dos erros da compra:** 401 → 422 → 404 `event_not_available` → 409 `sold_out`, que é a ordem natural de `purchaseTicket`.
- **Formatos:** ids são strings; `startsAt` em ISO 8601 UTC; `priceCents` inteiro; `availableSeats` calculado como em R05 com `availableSeatsByEvent`.
- **Compra:** 202 `{"ticketId","code","status":"pending"}`; o ingresso fica sem `user_id` e com `buyerEmail` informado.
- **Consulta:** `GET /tickets/{ticketId}` → 200 `{"ticketId","code","eventId","status","checkedIn"}`; inexistente → 404 `{"error":"ticket_not_found"}`. O parceiro pode consultar qualquer ingresso pelo id (o contrato fixo não restringe por canal).
