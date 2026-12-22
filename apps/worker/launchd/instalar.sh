#!/bin/sh
# Instala (ou reinstala) o worker no launchd do usuário.
# Uso: apps/worker/launchd/instalar.sh   |   desinstalar: ... instalar.sh --remover
set -eu

ROTULO="com.decidas.worker"
DESTINO="$HOME/Library/LaunchAgents/$ROTULO.plist"
AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(cd "$AQUI/../../.." && pwd)"

launchctl bootout "gui/$(id -u)/$ROTULO" 2>/dev/null || true
# O bootout é assíncrono; espera o serviço sair antes de subir de novo.
for _ in 1 2 3 4 5 6 7 8 9 10; do
	launchctl print "gui/$(id -u)/$ROTULO" >/dev/null 2>&1 || break
	sleep 1
done

if [ "${1:-}" = "--remover" ]; then
	rm -f "$DESTINO"
	echo "Worker removido."
	exit 0
fi

NODE="$(command -v node)"
# O PATH precisa achar o `claude` (triagem via assinatura, ADR 0004).
CLAUDE_DIR="$(dirname "$(command -v claude)")"
mkdir -p "$HOME/Library/Logs/decidas" "$HOME/Library/LaunchAgents"

sed -e "s#__NODE__#$NODE#g" \
	-e "s#__RAIZ__#$RAIZ#g" \
	-e "s#__HOME__#$HOME#g" \
	-e "s#__PATH__#$CLAUDE_DIR:$(dirname "$NODE"):/usr/bin:/bin#g" \
	"$AQUI/$ROTULO.plist" >"$DESTINO"

launchctl bootstrap "gui/$(id -u)" "$DESTINO"
echo "Worker instalado. Log: ~/Library/Logs/decidas/worker.log"
