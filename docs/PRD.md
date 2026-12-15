# PRD — Catraca (MVP de venda de ingressos)

Versão 1.0 · Fonte única de requisitos: o brief do desafio (regras R01–R13, gateway simulado e API de parceiros).

## 1. Problema

A primeira tentativa foi descartada porque cada funcionalidade funcionava sozinha e quebrava junto com as outras: evento cancelado deixava entrar, o painel somava estorno como receita e um show de 100 lugares vendeu 112. Este PRD organiza o MVP em features que declaram o que **provêm** e o que **consomem**, e cada dependência entre features tem critério de aceite cruzado, verificado por um avaliador que não implementou a feature.

## 2. Perfis

| Perfil | Como entra | O que faz |
|---|---|---|
| Visitante | sem login | vê a vitrine |
| Participante | cria conta (nome, e-mail, senha) | entra, sai, compra, vê os próprios ingressos |
| Organizador | conta criada pela seed | cria e opera os próprios eventos |
| Parceiro | `X-Api-Key` | lista eventos, compra e consulta ingressos pela API |

## 3. Glossário de status

| Rótulo na UI | Valor na API | Significado |
|---|---|---|
| pendente | `pending` | aguardando o gateway |
| confirmado | `confirmed` | gateway aprovou |
| recusado | `declined` | gateway recusou |
| cancelado | `cancelled` | estava pendente quando o evento foi cancelado |
| estornado | `refunded` | estava confirmado quando o evento foi cancelado |

Check-in não é status: é o campo booleano `checkedIn`.

Status do evento: `draft` (rascunho), `published` (publicado), `cancelled` (cancelado).

## 4. Features

| ID | Feature | Wave | Consome | Provê |
|---|---|---|---|---|
| F1 | Fundação e contas | 1 | — | harness (subir/derrubar/gates), banco e migrações, seed, cadastro/login/logout, sessão, papéis e guardas de acesso (`requireOrganizer`, `requireParticipant`) |
| F2 | Eventos do organizador | 2 | F1 | modelo `events`, CRUD de evento, publicação, página de gestão por evento, isolamento por organizador, consultas `listPublicEvents`/`getPublicEvent` |
| F3 | Motor de compras e gateway | 3 | F1, F2 | modelo `tickets`, serviço `purchaseTicket` (R05–R07 sob concorrência), gateway simulado (R08), código único (R09), cálculo de vagas `availableSeats`, preço vigente por compra |
| F4 | Vitrine e Meus ingressos | 4 | F1, F2, F3 | vitrine pública, página do evento com compra, mensagem `Ingressos esgotados`, página Meus ingressos |
| F5 | API de parceiros | 4 | F2, F3 | `GET /api/partner/events`, `POST /api/partner/events/{id}/purchases`, `GET /api/partner/tickets/{id}` com `X-Api-Key` |
| F6 | Check-in e painel | 4 | F1, F2, F3 | check-in por código na página de gestão (R10), painel do evento (R12) |
| F7 | Cancelamento de evento | 4 | F1, F2, F3 | cancelamento irreversível com estorno/cancelamento de ingressos (R11) |

### 4.1 Grafo de dependências

```mermaid
graph LR
  F1 --> F2
  F1 --> F3
  F2 --> F3
  F1 --> F4
  F2 --> F4
  F3 --> F4
  F2 --> F5
  F3 --> F5
  F1 --> F6
  F2 --> F6
  F3 --> F6
  F1 --> F7
  F2 --> F7
  F3 --> F7
```

### 4.2 Waves

| Wave | Features | Execução |
|---|---|---|
| 1 | F1 | sequencial |
| 2 | F2 | sequencial |
| 3 | F3 | sequencial |
| 4 | F4, F5, F6, F7 | **paralela**: uma branch/worktree por feature, ao mesmo tempo, integradas por PR |

As quatro features da wave 4 consomem apenas contratos das waves 1–3 (modelos `events` e `tickets`, serviço de compra, guardas de acesso). Nenhuma consome outra da mesma wave: F6 lê o status `cancelled` do evento e os status `refunded`/`cancelled` dos ingressos, que são valores definidos por F2 e F3, não pela implementação de F7. O comportamento integrado (cancelar e depois fazer check-in, cancelar e ver o painel) é coberto pelos critérios cruzados de F7 e verificado depois da integração.

## 5. Critérios de aceite

Convenção de IDs: `F<n>-AC<m>` para critérios da feature; `X-<consumidor>-<provedor>-<m>` para critérios cruzados (um ou mais por dependência).

### F1 — Fundação e contas

- **F1-AC1** Um comando (`npm run up`) sobe banco e aplicação a partir de um clone limpo, com a seed aplicada; outro (`npm run down`) derruba tudo sem deixar container nem porta aberta; outro (`npm run gates`) roda verificação de tipos e testes automatizados e termina com código 0 na `main`.
- **F1-AC2** A seed cria 2 organizadores e 1 participante e pode rodar várias vezes sem duplicar contas.
- **F1-AC3** Participante cria conta com nome, e-mail e senha; e-mail repetido ou mal formado é rejeitado; depois entra e sai.
- **F1-AC4** Não existe cadastro de organizador pela UI; organizadores entram com as credenciais da seed.
- **F1-AC5** (R13) Visitante e participante que acessam qualquer rota `/organizer/...` não veem conteúdo de organizador (são redirecionados ao login ou recebem 403).

### F2 — Eventos do organizador

- **F2-AC1** (R01) Organizador cria evento com nome, data/hora de início, local, lotação inteira ≥ 1 e preço em reais > 0; data de início no passado é rejeitada ao criar e ao editar.
- **F2-AC2** (R02) Evento nasce rascunho; rascunho não aparece em `listPublicEvents`/`getPublicEvent`; ao publicar, passa a aparecer.
- **F2-AC3** (R04) Cada evento tem página de gestão em URL própria (`/organizer/events/{id}`) com editar, publicar e espaço para cancelar, check-in e painel.
- **F2-AC4** (R13) Organizador lista e opera só os próprios eventos; a URL de gestão de evento de outro organizador responde 404 sem exibir dados.
- **F2-AC5** (R03) A edição de lotação e preço é validada pelo serviço de F3 (ver X-F3-F2-2) e a edição de evento cancelado é recusada (ver X-F7-F2-1).
- **X-F2-F1-1** As rotas de gestão de F2 usam a guarda `requireOrganizer` de F1: participante logado que abre `/organizer/events` não vê a lista (403/redirect).

### F3 — Motor de compras e gateway

- **F3-AC1** (R05) Vagas ocupadas = pendentes + confirmados; disponíveis = lotação − ocupadas; em evento cancelado, 0.
- **F3-AC2** (R06) Cada compra cria 1 ingresso `pending`, que já ocupa vaga, e a função retorna sem esperar o gateway.
- **F3-AC3** (R07) Sem vaga, a compra é recusada com erro `sold_out`; com 30 compras simultâneas para 5 vagas, exatamente 5 ingressos são criados.
- **F3-AC4** (R08) Final 0001 → `confirmed` em 2–5 s; 0002 → `declined` em 2–5 s; 0003 → `confirmed` em 30–40 s; 0004 → `declined` em 30–40 s; outro final → `declined` em 2–5 s; recusa libera a vaga. Cartão com número diferente de 16 dígitos é rejeitado antes de criar ingresso.
- **F3-AC5** (R09) Cada ingresso tem código único.
- **F3-AC6** (R03, R12) O preço gravado no ingresso é o preço vigente no momento da compra.
- **F3-AC7** (R11, parte do gateway) Resposta do gateway só altera ingresso que ainda está `pending`.
- **X-F3-F1-1** A compra pela vitrine registra o participante logado de F1 como dono do ingresso; compra sem usuário (parceiro) fica sem dono e é aceita.
- **X-F3-F2-1** (R02) Compra em evento rascunho, cancelado ou inexistente é recusada com `event_not_available`.
- **X-F3-F2-2** (R03) Reduzir a lotação de um evento de F2 abaixo das vagas ocupadas de F3 é rejeitado; mudança de preço só vale para compras posteriores (ingresso antigo mantém o preço antigo).

### F4 — Vitrine e Meus ingressos

- **F4-AC1** (R02) A vitrine (`/`) lista apenas eventos publicados e não cancelados, com vagas disponíveis.
- **F4-AC2** (R06, R07) Participante logado compra pela página do evento com um número de cartão; com vagas 0, a página mostra `Ingressos esgotados` no lugar do formulário; compra recusada por falta de vaga mostra `Ingressos esgotados`.
- **F4-AC3** (R09) "Meus ingressos" mostra, para cada ingresso do participante, o evento, o status (rótulo em português) e o código; recarregar a página mostra o status atualizado.
- **X-F4-F1-1** Visitante vê a vitrine sem login; ao tentar comprar é levado ao login; organizador não compra.
- **X-F4-F2-1** Evento publicado por F2 aparece na vitrine; rascunho não aparece e sua URL pública responde 404.
- **X-F4-F3-1** Compra feita pela vitrine aparece em Meus ingressos como pendente e, com cartão final 0001, como confirmado em até 5 s.

### F5 — API de parceiros

- **F5-AC1** Toda rota sem `X-Api-Key` ou com chave errada responde 401 `{"error":"unauthorized"}`.
- **F5-AC2** `GET /api/partner/events` → 200 com `id`, `name`, `startsAt`, `priceCents`, `availableSeats` (ids string).
- **F5-AC3** `POST /api/partner/events/{id}/purchases` → 202 `{"ticketId","code","status":"pending"}`; erros na ordem: 422 `invalid_request` (campo faltando, e-mail mal formado, cartão ≠ 16 dígitos), 404 `event_not_available`, 409 `sold_out`.
- **F5-AC4** `GET /api/partner/tickets/{id}` → 200 `{"ticketId","code","eventId","status","checkedIn"}`; inexistente 404 `ticket_not_found`.
- **X-F5-F2-1** (R02) A listagem mostra só eventos publicados e não cancelados de F2; rascunho não aparece.
- **X-F5-F3-1** (R05, R07) `availableSeats` reflete as compras de F3 feitas por qualquer canal; 30 compras simultâneas pela API em evento com 5 vagas → exatamente 5×202 e 25×409.

### F6 — Check-in e painel

- **F6-AC1** (R10) Check-in por código na página de gestão, com a primeira condição verdadeira em ordem: `Ingresso inválido para este evento`; `Evento cancelado`; `Ingresso não confirmado`; `Ingresso já utilizado`; `Entrada liberada`.
- **F6-AC2** (R12) Painel com Confirmados (inclui check-in), Pendentes, Check-ins, Vagas disponíveis, Receita (soma dos confirmados pelo preço de cada compra) e Estornados, somando vitrine e API.
- **X-F6-F1-1** (R13) Só o organizador dono acessa check-in e painel do evento.
- **X-F6-F2-1** Código de ingresso de outro evento responde `Ingresso inválido para este evento`; evento com status `cancelled` responde `Evento cancelado` para código existente do evento.
- **X-F6-F3-1** (R12) Receita usa o preço gravado por F3 em cada ingresso (R$100 + R$100 + R$150 = R$350,00 quando o preço muda entre compras); `declined` e `refunded` não entram na receita; `refunded` entra em Estornados.

### F7 — Cancelamento de evento

- **F7-AC1** (R11) Organizador cancela evento publicado; é irreversível: o evento sai da vitrine e da API, não vende, não pode ser editado nem republicado.
- **F7-AC2** (R11) Em até 10 s, confirmados viram `refunded` e pendentes viram `cancelled`; resposta tardia do gateway não muda esses status.
- **X-F7-F1-1** (R13) Só o organizador dono cancela o evento.
- **X-F7-F2-1** Depois do cancelamento, a página de gestão não permite editar nem publicar, e a vitrine/listagem de F2 não mostram o evento.
- **X-F7-F3-1** Depois do cancelamento, compra pela API responde 404 `event_not_available`, vagas disponíveis = 0, e um ingresso `pending` com gateway lento (0003) continua `cancelled` depois que o gateway responderia.
- **X-F7-F6-1** (integração pós-merge) Depois do cancelamento, check-in de código confirmado do evento responde `Evento cancelado` e o painel mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas 0, Receita R$ 0,00, Estornados = número de confirmados estornados.

## 6. Cobertura das regras

| Regra | Critérios |
|---|---|
| R01 | F2-AC1 |
| R02 | F2-AC2, X-F3-F2-1, F4-AC1, X-F4-F2-1, X-F5-F2-1 |
| R03 | F2-AC5, X-F3-F2-2, F3-AC6 |
| R04 | F2-AC3 |
| R05 | F3-AC1, X-F5-F3-1 |
| R06 | F3-AC2, F4-AC2 |
| R07 | F3-AC3, F4-AC2, X-F5-F3-1 |
| R08 | F3-AC4 |
| R09 | F3-AC5, F4-AC3 |
| R10 | F6-AC1, X-F6-F2-1 |
| R11 | F3-AC7, F7-AC1, F7-AC2, X-F7-F3-1 |
| R12 | F6-AC2, X-F6-F3-1, F3-AC6 |
| R13 | F1-AC5, F2-AC4, X-F6-F1-1, X-F7-F1-1 |

## 7. Fora de escopo

Deploy; gateway de pagamento real, e-mail e notificações; aplicativo mobile e design visual; cadastro de organizador; mais de um ingresso por compra, assentos marcados, cancelamento ou transferência pelo participante; atualização em tempo real (recarregar a página basta); tratamento de fusos (o sistema usa America/Sao_Paulo).
