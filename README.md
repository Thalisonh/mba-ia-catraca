# Catraca

MVP de venda de ingressos para eventos presenciais: organizadores criam e operam eventos, participantes compram pela vitrine, parceiros compram pela API, e um gateway de pagamento simulado responde de forma assíncrona. Construído com Spec-Driven Development e agentes (implementadores e avaliadores separados).

## Como rodar

**Pré-requisitos:** Docker com Docker Compose v2 e Node.js 22 (só para chamar os scripts do `package.json`; nada roda no host).

| Ação | Comando |
|---|---|
| Subir tudo a partir de um clone limpo, com migrações e seed | `npm run up` |
| Derrubar tudo (containers e volume) | `npm run down` |
| Gates: checagem de tipos + 83 testes automatizados, num Postgres descartável | `npm run gates` → termina em `gates: APROVADO` |
| Logs da aplicação | `npm run logs` |

A porta padrão é 3000. Para usar outra: `CATRACA_PORT=3100 npm run up`.

## Endereços

| | Endereço |
|---|---|
| `$WEB` (vitrine, login, área do organizador) | http://localhost:3000 |
| `$API` (API de parceiros, prefixo `/api/partner`) | http://localhost:3000 |

## Credenciais (criadas pela seed, que é idempotente)

| Perfil | E-mail | Senha |
|---|---|---|
| Organizador A | `org.a@catraca.dev` | `catraca123` |
| Organizador B | `org.b@catraca.dev` | `catraca123` |
| Participante | `participante@catraca.dev` | `catraca123` |
| Chave do parceiro (`$KEY`, header `X-Api-Key`) | `catraca-parceiro-demo-key` | |

O gateway é simulado e não usa chave real. Pelos 4 últimos dígitos do cartão (16 dígitos): `0001` aprova em 2–4,5 s, `0002` recusa em 2–4,5 s, `0003` aprova em 30–39,5 s, `0004` recusa em 30–39,5 s; qualquer outro final recusa em 2–4,5 s.

Exemplo de compra pela API:

```sh
curl -s -X POST http://localhost:3000/api/partner/events/<eventId>/purchases \
  -H 'X-Api-Key: catraca-parceiro-demo-key' -H 'Content-Type: application/json' \
  -d '{"buyerEmail":"cliente@example.com","cardNumber":"4000000000000001"}'
```

## Mapa dos artefatos

| Artefato | Caminho |
|---|---|
| PRD (features, consumes/provides, waves, critérios por feature e cruzados, cobertura R01–R13) | [`docs/PRD.md`](docs/PRD.md) |
| F1 Fundação e contas | [`docs/features/F1-fundacao-contas/`](docs/features/F1-fundacao-contas/) |
| F2 Eventos do organizador | [`docs/features/F2-eventos/`](docs/features/F2-eventos/) |
| F3 Motor de compras e gateway | [`docs/features/F3-compras-gateway/`](docs/features/F3-compras-gateway/) |
| F4 Vitrine e Meus ingressos | [`docs/features/F4-vitrine/`](docs/features/F4-vitrine/) |
| F5 API de parceiros | [`docs/features/F5-api-parceiros/`](docs/features/F5-api-parceiros/) |
| F6 Check-in e painel | [`docs/features/F6-checkin-painel/`](docs/features/F6-checkin-painel/) |
| F7 Cancelamento de evento | [`docs/features/F7-cancelamento/`](docs/features/F7-cancelamento/) |
| Relatórios de avaliação de cada feature | `docs/features/F<n>-*/avaliacoes/` |
| Relatórios de avaliação da integração (fluxo completo do avaliador) | [`docs/avaliacoes/integracao-wave4/`](docs/avaliacoes/integracao-wave4/) |
| Prompt usado pelos agentes avaliadores | [`docs/avaliacao.md`](docs/avaliacao.md) |
| Estado do projeto | [`docs/estado.json`](docs/estado.json) |
| Guia para agentes (comandos, regras, mapa) | [`AGENTS.md`](AGENTS.md) (o [`CLAUDE.md`](CLAUDE.md) aponta para ele) |

Cada pasta de feature tem `spec.md` (decisões técnicas), `plano.md` (etapas), `contrato.md` (pré-requisitos, itens verificáveis e mapeamento critério → item) e `avaliacoes/`.

### PRs da wave paralela (wave 4)

As features F4, F5, F6 e F7 foram implementadas ao mesmo tempo, por quatro agentes, em quatro worktrees e branches, e integradas por PR:

| Feature | Branch | PR |
|---|---|---|
| F4 Vitrine | `feature/F4-vitrine` | [#1](https://github.com/Thalisonh/mba-ia-catraca/pull/1) |
| F5 API de parceiros | `feature/F5-api-parceiros` | [#2](https://github.com/Thalisonh/mba-ia-catraca/pull/2) |
| F6 Check-in e painel | `feature/F6-checkin-painel` | [#3](https://github.com/Thalisonh/mba-ia-catraca/pull/3) |
| F7 Cancelamento | `feature/F7-cancelamento` | [#4](https://github.com/Thalisonh/mba-ia-catraca/pull/4) |

Prova do paralelismo: o primeiro commit de cada branch é anterior ao último commit das outras (`git log --format="%h %ad %s" --date=iso main..<branch>` em cada uma).

## Decisões

- **Stack:** Node.js 22 + TypeScript estrito, Fastify 5, PostgreSQL 16, HTML renderizado no servidor, tudo em Docker Compose. Uma linguagem só para web, API, worker e testes, tipagem forte para os agentes errarem menos, e o Postgres resolve concorrência com locks de linha sem infraestrutura extra.
- **R07 sob concorrência:** toda compra (vitrine e API) passa por `purchaseTicket`, que numa transação trava a linha do evento com `SELECT ... FOR UPDATE`, conta as vagas ocupadas (`pending` + `confirmed`) e só então insere o ingresso. Compras do mesmo evento ficam em fila; eventos diferentes não se bloqueiam. O cancelamento usa o mesmo lock, e o check-in usa `FOR SHARE` no evento e `FOR UPDATE` no ingresso. Verificado com 30 compras simultâneas para lotação 5: sempre 5 aceitas e 25 recusadas com `sold_out`.
- **Resposta assíncrona do gateway:** a compra grava o ingresso como `pending` com o resultado e o horário de resposta já sorteados (`gateway_outcome`, `gateway_resolve_at`) e responde na hora. Um worker dentro do app, a cada 250 ms, aplica as respostas vencidas com `UPDATE ... WHERE status = 'pending'`. Assim a resposta tardia nunca altera um ingresso que já saiu de pendente (por exemplo, cancelado), e nada se perde se o app reiniciar, porque o pendente continua no banco. O cancelamento troca `confirmed`→`refunded` e `pending`→`cancelled` num único `UPDATE` para não correr com o worker.
- **Isolamento da avaliação:** quem implementou não avaliou. Cada avaliação foi feita por um subagente novo do Claude Code, sem o histórico da implementação, com o prompt fixo de [`docs/avaliacao.md`](docs/avaliacao.md), o contrato e o commit indicado. Cada avaliador subiu a aplicação num projeto Compose e numa porta próprios, executou os itens do contrato com evidência real e gravou um relatório novo; relatório commitado nunca é editado (uma correção gera outro relatório). Os gates rodam num Postgres descartável, separado do ambiente do `npm run up`.
