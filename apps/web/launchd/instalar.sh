#!/bin/sh
# Gera o build de produção da Central e instala (ou reinstala) no launchd.
# Uso: apps/web/launchd/instalar.sh   |   desinstalar: ... instalar.sh --remover
# Abrir na rede local: DECIDAS_HOST=0.0.0.0 apps/web/launchd/instalar.sh
set -eu

ROTULO="com.decidas.central"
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
	echo "Central removida."
	exit 0
fi

NODE="$(command -v node)"
mkdir -p "$HOME/Library/Logs/decidas" "$HOME/Library/LaunchAgents"
BUILD_LOG="$HOME/Library/Logs/decidas/build.log"
if ! (cd "$RAIZ/apps/web" && pnpm build) >"$BUILD_LOG" 2>&1; then
	tail -30 "$BUILD_LOG"
	echo "Build falhou (log completo: $BUILD_LOG)."
	exit 1
fi

sed -e "s#__NODE__#$NODE#g" \
	-e "s#__RAIZ__#$RAIZ#g" \
	-e "s#__HOME__#$HOME#g" \
	-e "s#__HOST__#${DECIDAS_HOST:-127.0.0.1}#g" \
	-e "s#__PATH__#$(dirname "$NODE"):/usr/bin:/bin#g" \
	"$AQUI/$ROTULO.plist" >"$DESTINO"

launchctl bootstrap "gui/$(id -u)" "$DESTINO"
echo "Central instalada em http://${DECIDAS_HOST:-127.0.0.1}:3000 — log: ~/Library/Logs/decidas/central.log"
