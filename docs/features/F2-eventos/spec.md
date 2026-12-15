# F2 — Eventos do organizador · Spec

Wave 2 · Consome: F1 (sessão, `requireOrganizer`, layout) · Provê: modelo `events`, CRUD, publicação, página de gestão, consultas públicas.

## Decisões técnicas

- **Modelo:** `events(id text uuid, organizer_id → users, name, venue, starts_at timestamptz, capacity int ≥ 1, price_cents int > 0, status draft|published|cancelled, created_at, updated_at)`. Restrições de domínio também no banco (`CHECK`).
- **Preço** é digitado em reais (`100`, `100,00` ou `100.50`) e guardado em centavos inteiros, para não haver erro de arredondamento na receita.
- **Data/hora:** campo `datetime-local` interpretado no fuso `America/Sao_Paulo` (o container roda com `TZ=America/Sao_Paulo`). A regra "início no futuro" (R01) é checada ao criar e ao editar.
- **Status:** nasce `draft`; `publish` só sai de `draft`. Evento `cancelled` não pode ser editado nem publicado (a transição para `cancelled` é da F7).
- **Isolamento (R13):** toda consulta de gestão filtra por `organizer_id = usuário logado`. Evento de outro organizador responde 404 (não 403), para não revelar que existe.
- **Consultas públicas** (`listPublicEvents`, `getPublicEvent`) devolvem só `status = 'published'`. São consumidas por F3, F4 e F5.
- **Página de gestão** `/organizer/events/{id}`: dados, formulário de edição, botão Publicar. As features da wave 4 acrescentam seções (check-in, painel, cancelar) por `addManagementSection(order, render)`, sem editar a página: isso evita conflito entre branches paralelas.
- **Edições concorrentes** usam `withTx` + `SELECT ... FOR UPDATE` no evento; F3 acrescenta na mesma transação a checagem de lotação contra vagas ocupadas (R03).

## Rotas

| Método | Rota | O que faz |
|---|---|---|
| GET | `/organizer/events` | lista os eventos do organizador |
| GET | `/organizer/events/new` | formulário de criação |
| POST | `/organizer/events` | cria (rascunho) e redireciona para a gestão |
| GET | `/organizer/events/{id}` | página de gestão |
| POST | `/organizer/events/{id}/edit` | edita |
| POST | `/organizer/events/{id}/publish` | publica |
