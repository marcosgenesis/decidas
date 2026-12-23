#!/bin/sh
# Publica a Central na Cloudflare, no domínio DECIDAS_DOMINIO do .env (ADR 0007).
# Uso: pnpm publicar   |   na primeira vez: pnpm --filter web exec wrangler login --use-keyring
# Lê o .env da raiz; os valores vão pra Cloudflare como segredos, nunca pro pacote.
set -eu

AQUI="$(cd "$(dirname "$0")" && pwd)"
WEB="$(cd "$AQUI/.." && pwd)"
RAIZ="$(cd "$WEB/../.." && pwd)"
# O log do wrangler guardaria a linha de comando com a senha do banco.
export WRANGLER_HIDE_BANNER=true WRANGLER_SEND_METRICS=false WRANGLER_WRITE_LOGS=false
cd "$WEB"

DECIDAS_DOMINIO="$(node --env-file="$RAIZ/.env" -p 'process.env.DECIDAS_DOMINIO ?? ""')"
if [ -z "$DECIDAS_DOMINIO" ]; then
	echo "Falta DECIDAS_DOMINIO no .env (um domínio seu que já está na Cloudflare)."
	exit 1
fi
export DECIDAS_DOMINIO

# A conexão com o banco (senha incluída) fica no Hyperdrive; aqui só o id dela.
HYPERDRIVE="$AQUI/hyperdrive-id"
if [ ! -s "$HYPERDRIVE" ]; then
	node --env-file="$RAIZ/.env" "$AQUI/criar-hyperdrive.mjs" >"$HYPERDRIVE.tmp"
	mv "$HYPERDRIVE.tmp" "$HYPERDRIVE"
fi

DECIDAS_ALVO=nuvem DECIDAS_HYPERDRIVE_ID="$(cat "$HYPERDRIVE")" pnpm exec vite build >"${TMPDIR:-/tmp}/decidas-nuvem.log" 2>&1 || {
	tail -30 "${TMPDIR:-/tmp}/decidas-nuvem.log"
	exit 1
}

# Segredos junto com a publicação: a versão nova nunca sobe sem o login.
umask 077
SEGREDOS="$(mktemp)"
trap 'rm -f "$SEGREDOS"' EXIT INT TERM
node --env-file="$RAIZ/.env" -e '
	const nomes = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "DECIDAS_EMAIL_PERMITIDO"];
	const falta = nomes.filter((n) => !process.env[n]);
	if (falta.length) { console.error("Falta no .env: " + falta.join(", ")); process.exit(1); }
	console.log(JSON.stringify(Object.fromEntries(nomes.map((n) => [n, process.env[n]]))));
' >"$SEGREDOS"
pnpm exec wrangler deploy -c .output-nuvem/server/wrangler.json --secrets-file "$SEGREDOS"
