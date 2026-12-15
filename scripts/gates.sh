#!/bin/sh
# Roda os gates (verificação de tipos + testes automatizados) num ambiente descartável.
set -u
cd "$(dirname "$0")/.."
PROJECT="catraca-gates-$(basename "$PWD" | tr "A-Z" "a-z" | tr -cd "a-z0-9-")"
FILES="-p $PROJECT -f compose.gates.yaml"
[ -f compose.gates.override.yaml ] && FILES="$FILES -f compose.gates.override.yaml"
docker compose $FILES build gates || exit 1
docker compose $FILES run --rm gates
status=$?
docker compose $FILES down -v --remove-orphans >/dev/null 2>&1
if [ "$status" -eq 0 ]; then echo "gates: APROVADO"; else echo "gates: REPROVADO"; fi
exit "$status"
