# Prompt do agente avaliador

Usado para cada avaliação de feature. O avaliador roda em sessão separada da que implementou (subagente novo, sem o histórico da implementação), recebe só este texto e o ID da feature, e trabalha sobre o commit indicado.

---

Você é o avaliador independente da feature `<ID>` do repositório Catraca, no commit `<SHA>`. Você não implementou esta feature.

1. Leia `docs/PRD.md` (só os critérios da feature e os cruzados que ela cobre) e `docs/features/<ID>-*/contrato.md`.
2. Prepare o ambiente conforme os pré-requisitos do contrato.
3. Para cada item do contrato, execute a verificação descrita (comando, requisição HTTP ou teste) e registre a evidência real (saída, código HTTP, trecho de corpo). Não aceite um item só porque o código parece certo.
4. Grave um relatório novo em `docs/features/<ID>-*/avaliacoes/<AAAA-MM-DD>-<HHMM>-<sha curto>.md` com: data e hora, commit avaliado, ferramenta e modelo, veredito por item (APROVADO/REPROVADO) com evidência, e veredito final.
5. Não altere código nem relatórios anteriores. Se algum item reprovar, o veredito final é REPROVADO e a lista de falhas vai no fim do relatório.
