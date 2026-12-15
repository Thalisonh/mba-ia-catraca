# F1 — Fundação e contas · Spec

Wave 1 · Consome: — · Provê: harness, banco, seed, contas, sessão, guardas de acesso.

## Decisões técnicas

- **Stack:** Node.js 22 + TypeScript (strict), Fastify 5, PostgreSQL 16. HTML renderizado no servidor (template strings com escape), sem SPA: o brief não pede tempo real e recarregar a página basta.
- **Um único processo** serve a UI e a API de parceiros na porta 3000 (`$WEB = $API = http://localhost:3000`).
- **Subir/derrubar/gates:** `npm run up` (`docker compose up -d --build --wait`), `npm run down` (`docker compose down -v --remove-orphans`), `npm run gates` (`scripts/gates.sh`, que sobe um Postgres descartável em `compose.gates.yaml`, roda `tsc` e `node --test`, e derruba). O host do avaliador só precisa de Docker e Node.
- **Migrações:** arquivos `migrations/NNN_*.sql` aplicados em ordem na subida, registrados em `schema_migrations`, com `pg_advisory_lock` para não correr duas vezes.
- **Seed:** roda a cada subida, por `upsert` no e-mail (idempotente). Contas: `org.a@catraca.dev`, `org.b@catraca.dev` (organizadores) e `participante@catraca.dev` (participante), senha `catraca123`.
- **Senha:** `scrypt` (node:crypto) com sal aleatório de 16 bytes.
- **Sessão:** cookie `catraca_sid` = `userId.HMAC-SHA256(userId)`, `HttpOnly`, `SameSite=Lax`. Cookie adulterado é ignorado.
- **Papéis:** `organizer` e `participant` na coluna `users.role`. O cadastro pela UI só cria `participant` (organizador vem só da seed).
- **Guardas:** `requireOrganizer` e `requireParticipant` (src/auth/guards.ts): sem sessão → redirect para `/login?next=...`; papel errado → 403.
- **Ponto de extensão:** `src/features.ts` é o único lugar onde as features registram rotas, e `src/jobs.ts` o único onde registram processos de fundo. Isso mantém os conflitos da wave paralela num arquivo pequeno.

## Modelo

`users(id text pk, name, email único case-insensitive, password_hash, role, created_at)`.

## Rotas

`GET/POST /login`, `GET/POST /signup`, `POST /logout`, `GET /health`.
