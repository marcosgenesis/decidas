#!/bin/sh
# Gera o instalador do app do Mac: apps/mac/out/Decidas-<versão>-<arch>.dmg
#
# Por padrão sai SEM assinatura, pra testar neste Mac. Nada é publicado.
#
# Variáveis (todas opcionais):
#   DECIDAS_MAC_ARCH=arm64|x64           arquitetura (padrão: a deste Mac)
#   DECIDAS_MAC_NODE_VERSAO=v26.15.1     Node que vai dentro do app (roda o worker)
#   DECIDAS_MAC_ASSINATURA=<identidade>  nome "Developer ID Application: …" ou o hash
#                                        de `security find-identity -v -p codesigning`; vazio = sem assinatura
#   DECIDAS_MAC_NOTARIZAR=1              notariza o app e o .dmg (exige assinatura)
#   DECIDAS_MAC_NOTARIZAR_PERFIL=decidas perfil salvo com `xcrun notarytool store-credentials`
#   DECIDAS_MAC_ATUALIZACAO=1            liga a atualização automática (exige assinatura)
#   DECIDAS_MAC_ATUALIZACAO_URL=https://…  feed do Squirrel.Mac (com DECIDAS_MAC_ATUALIZACAO=1)
#   DECIDAS_CENTRAL_URL=https://…/inicio  onde "Abrir o Decidas" leva
#
# Instruções: docs/INSTALAR-MAC.md
set -eu

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
MAC="$RAIZ/apps/mac"
ARCH="${DECIDAS_MAC_ARCH:-$(uname -m)}"
[ "$ARCH" = "x86_64" ] && ARCH=x64
NODE_VERSAO="${DECIDAS_MAC_NODE_VERSAO:-v26.15.1}"
ASSINATURA="${DECIDAS_MAC_ASSINATURA:-}"
NOTARIZAR="${DECIDAS_MAC_NOTARIZAR:-0}"
ATUALIZACAO="${DECIDAS_MAC_ATUALIZACAO:-0}"
SAIDA="$MAC/out"
CACHE="$MAC/.cache"

falha() {
	echo "erro: $*" >&2
	exit 1
}

[ "$(uname -s)" = "Darwin" ] || falha "o .dmg só sai no macOS"
if [ "$NOTARIZAR" = "1" ] && [ -z "$ASSINATURA" ]; then
	falha "DECIDAS_MAC_NOTARIZAR=1 exige DECIDAS_MAC_ASSINATURA"
fi
if [ "$ATUALIZACAO" = "1" ]; then
	[ -n "$ASSINATURA" ] || falha "atualização automática exige app assinado (DECIDAS_MAC_ASSINATURA)"
	[ -n "${DECIDAS_MAC_ATUALIZACAO_URL:-}" ] || falha "DECIDAS_MAC_ATUALIZACAO=1 exige DECIDAS_MAC_ATUALIZACAO_URL"
else
	# Desligada: o app não procura atualização nenhuma.
	unset DECIDAS_MAC_ATUALIZACAO_URL || true
fi

echo "→ dependências"
cd "$RAIZ"
pnpm install --frozen-lockfile >/dev/null
# O binário do Electron não baixa no install (pnpm-workspace.yaml); baixa aqui.
pnpm --filter @decidas/mac preparar >/dev/null

echo "→ Node $NODE_VERSAO ($ARCH) pro worker"
NOME_NODE="node-$NODE_VERSAO-darwin-$ARCH"
NODE_BIN="$CACHE/$NOME_NODE/bin/node"
if [ ! -x "$NODE_BIN" ]; then
	mkdir -p "$CACHE"
	BASE="https://nodejs.org/dist/$NODE_VERSAO"
	curl -fsSL "$BASE/SHASUMS256.txt" -o "$CACHE/SHASUMS256-$NODE_VERSAO.txt"
	curl -fsSL "$BASE/$NOME_NODE.tar.gz" -o "$CACHE/$NOME_NODE.tar.gz"
	ESPERADO="$(grep " $NOME_NODE.tar.gz\$" "$CACHE/SHASUMS256-$NODE_VERSAO.txt" | cut -d' ' -f1)"
	OBTIDO="$(shasum -a 256 "$CACHE/$NOME_NODE.tar.gz" | cut -d' ' -f1)"
	[ -n "$ESPERADO" ] && [ "$ESPERADO" = "$OBTIDO" ] || falha "checksum do Node não confere"
	tar -xzf "$CACHE/$NOME_NODE.tar.gz" -C "$CACHE" "$NOME_NODE/bin/node" "$NOME_NODE/LICENSE"
	rm -f "$CACHE/$NOME_NODE.tar.gz"
fi

echo "→ dist (app, telas e worker)"
cd "$MAC"
DECIDAS_MAC_ARCH="$ARCH" node construir.ts >/dev/null

echo "→ Decidas.app"
rm -rf "$SAIDA"
mkdir -p "$SAIDA"
APP_DIR="$(DECIDAS_MAC_NODE_BIN="$NODE_BIN" DECIDAS_MAC_ARCH="$ARCH" DECIDAS_MAC_SAIDA="$SAIDA" node empacotar.ts | tail -1)"
APP="$APP_DIR"
[ -d "$APP" ] || falha "o empacotador não gerou $APP"

if [ -z "$ASSINATURA" ]; then
	# Sem Developer ID: assinatura ad hoc, que o Apple Silicon exige pra abrir.
	codesign --force --deep --sign - "$APP" 2>/dev/null
	echo "  sem assinatura Developer ID (só pra testar neste Mac)"
fi
# Nada pode mudar dentro do app depois de assinado.
codesign --verify --deep --strict "$APP" || falha "assinatura do app não confere"

echo "→ .dmg"
VERSAO="$(node -p "require('./package.json').version")"
DMG="$SAIDA/Decidas-$VERSAO-$ARCH.dmg"
PALCO="$SAIDA/dmg"
mkdir -p "$PALCO"
cp -R "$APP" "$PALCO/"
ln -s /Applications "$PALCO/Aplicativos"
hdiutil create -quiet -volname "Decidas" -srcfolder "$PALCO" -ov -format ULFO "$DMG"
rm -rf "$PALCO"

if [ -n "$ASSINATURA" ]; then
	codesign --force --timestamp --sign "$ASSINATURA" "$DMG"
fi
if [ "$NOTARIZAR" = "1" ]; then
	echo "→ notarização do .dmg"
	xcrun notarytool submit "$DMG" --keychain-profile "${DECIDAS_MAC_NOTARIZAR_PERFIL:-decidas}" --wait
	xcrun stapler staple "$DMG"
fi

TAM_APP="$(du -sh "$APP" | cut -f1)"
TAM_DMG="$(du -h "$DMG" | cut -f1)"
echo "pronto: $DMG"
echo "  app: $TAM_APP   dmg: $TAM_DMG"
