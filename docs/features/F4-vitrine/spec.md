# F4 — Vitrine e Meus ingressos · Spec

Wave 4 (paralela) · Consome: F1 (sessão, `requireParticipant`, layout), F2 (`listPublicEvents`, `getPublicEvent`), F3 (`purchaseTicket`, `availableSeatsByEvent`, `availableSeats`, `listUserTickets`, `TICKET_STATUS_LABEL`) · Provê: vitrine, página pública do evento com compra, Meus ingressos.

## Decisões técnicas

- Código em `src/storefront/` (`routes.ts`), registrado em `src/features.ts` com uma linha.
- **Vitrine `/`:** eventos de `listPublicEvents` (só publicados), com data, local, preço e vagas disponíveis; cada um leva a `/events/{id}`.
- **Página do evento `/events/{id}`:** 404 se `getPublicEvent` não achar (rascunho, cancelado, inexistente). Mostra dados e "Vagas disponíveis: N". Bloco de compra:
  - vagas = 0 → texto `Ingressos esgotados` no lugar do formulário (para qualquer perfil);
  - visitante → link "Entre para comprar" (`/login?next=/events/{id}`);
  - organizador → "Organizadores não compram ingressos.";
  - participante → formulário `POST /events/{id}/purchase` com campo `cardNumber`.
- **Compra pela vitrine:** `requireParticipant`; chama `purchaseTicket` com `userId` e `buyerEmail` do participante. Sucesso → 303 para `/me/tickets`. `sold_out` → 409 com a página do evento mostrando `Ingressos esgotados`. `invalid_request` → 422 "O número do cartão precisa ter 16 dígitos.". `event_not_available` → 404.
- **Meus ingressos `/me/tickets`:** `requireParticipant`; tabela com evento, status (rótulo em português de `TICKET_STATUS_LABEL`) e código. Sem cache: recarregar mostra o status atual.
