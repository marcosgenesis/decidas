/*
 * Cria a conexão com o Supabase no Hyperdrive e imprime só o id dela.
 * Sem cache: a fila precisa mostrar o que acabou de mudar.
 */
import { spawnSync } from "node:child_process";

const url = new URL(process.env.DATABASE_URL ?? "");
// Direto no banco, sem o pooler do Supabase: o Hyperdrive já é um pooler, e
// assim não disputa as conexões que o Mac usa.
const [usuario, projeto] = url.username.split(".");
if (projeto && url.hostname.endsWith(".pooler.supabase.com")) {
	url.hostname = `db.${projeto}.supabase.co`;
	url.username = usuario;
	url.port = "5432";
}
const r = spawnSync(
	"pnpm",
	[
		"exec",
		"wrangler",
		"hyperdrive",
		"create",
		"decidas",
		`--connection-string=${url}`,
		"--caching-disabled",
		"--sslmode=require",
		"--origin-connection-limit=5",
	],
	{ encoding: "utf8" },
);
const saida = `${r.stdout}\n${r.stderr}`;
const id = /"?id"?\s*[:=]\s*"?([0-9a-f]{32})/.exec(saida)?.[1];
if (r.status !== 0 || !id) {
	const senha = decodeURIComponent(url.password);
	console.error(saida.replaceAll(url.password, "***").replaceAll(senha, "***"));
	process.exit(1);
}
console.log(id);
