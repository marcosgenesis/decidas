/*
 * Guarda no Keychain uma credencial criada à mão. O valor vem da entrada
 * padrão, nunca de argumento: assim não fica no histórico do shell.
 *
 * Uso: pnpm --filter @decidas/worker segredo telegram.api_id
 *      pnpm --filter @decidas/worker segredo gmail.oauth_cliente < client_secret.json
 */
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { gravarSegredo } from "./segredos.ts";

const NOMES = [
	"telegram.api_id",
	"telegram.api_hash",
	"gmail.oauth_cliente",
] as const;

async function lerEntrada(): Promise<string> {
	if (process.stdin.isTTY) {
		process.stdout.write("Cole o valor (não aparece) e tecle Enter: ");
		const mudo = new Writable({ write: (_c, _e, pronto) => pronto() });
		const rl = createInterface({
			input: process.stdin,
			output: mudo,
			terminal: true,
		});
		const valor = await rl.question("");
		rl.close();
		console.log();
		return valor;
	}
	const partes: Buffer[] = [];
	for await (const p of process.stdin) partes.push(p as Buffer);
	return Buffer.concat(partes).toString("utf8");
}

/** O arquivo que o Google baixa tem as chaves dentro de "installed". */
function clienteGoogle(texto: string): string {
	const j = JSON.parse(texto);
	const { client_id, client_secret } = j.installed ?? j;
	if (!client_id || !client_secret)
		throw new Error("sem client_id e client_secret");
	return JSON.stringify({ client_id, client_secret });
}

const nome = NOMES.find((n) => n === process.argv[2]);
if (!nome) {
	console.error(`Diga qual: ${NOMES.join(", ")}`);
	process.exit(1);
}
const valor = (await lerEntrada()).trim();
if (!valor) {
	console.error("Valor vazio; nada foi guardado.");
	process.exit(1);
}
let pronto = valor;
if (nome === "gmail.oauth_cliente") {
	try {
		pronto = clienteGoogle(valor);
	} catch {
		// Sem o erro original: ele citaria um pedaço do valor.
		console.error("Não é o JSON do cliente OAuth baixado do Google.");
		process.exit(1);
	}
}
gravarSegredo(nome, pronto);
console.log(`${nome} guardado no Keychain.`);
