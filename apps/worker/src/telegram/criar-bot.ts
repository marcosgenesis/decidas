/*
 * Cria o bot do Decidas no @BotFather usando a sua conta e guarda o token
 * direto no Keychain (telegram.bot_token) — o token nunca é impresso.
 * Depois manda /start ao bot pra ele poder te escrever.
 *
 * Pare o worker antes (a sessão do Telegram não deve ficar aberta em dois
 * processos): launchctl bootout gui/$(id -u)/com.decidas.worker
 *
 * Uso: pnpm --filter @decidas/worker telegram:criar-bot
 */
import { randomBytes } from "node:crypto";
import { Api } from "telegram";
import { gravarSegredo, lerSegredo } from "../segredos.ts";
import { criarClienteTelegram } from "./cliente.ts";

if (lerSegredo("telegram.bot_token")) {
	console.log("Já existe um bot_token no Keychain; nada a fazer.");
	process.exit(0);
}

const TOKEN = /\b(\d{6,12}:[A-Za-z0-9_-]{30,})\b/;
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

const cliente = criarClienteTelegram();
await cliente.connect();
const botFather = await cliente.getInputEntity("BotFather");

/** Manda uma mensagem ao BotFather e devolve a resposta (sem imprimir). */
async function perguntar(texto: string): Promise<string> {
	const [ultima] = await cliente.getMessages(botFather, { limit: 1 });
	const desde = ultima?.id ?? 0;
	await cliente.sendMessage(botFather, { message: texto, parseMode: false });
	for (let i = 0; i < 30; i++) {
		await espera(1000);
		const novas = await cliente.getMessages(botFather, {
			limit: 5,
			minId: desde,
		});
		const resposta = novas.find((m) => m instanceof Api.Message && !m.out);
		if (resposta) return resposta.message ?? "";
	}
	throw new Error("BotFather não respondeu");
}

await perguntar("/cancel");
await perguntar("/newbot");
await perguntar("Decidas");

let usuario = "";
let token = "";
for (let tentativa = 0; tentativa < 5 && !token; tentativa++) {
	usuario = `decidas_${randomBytes(3).toString("hex")}_bot`;
	const r = await perguntar(usuario);
	token = TOKEN.exec(r)?.[1] ?? "";
}
if (!token) {
	console.log(
		"Não consegui criar o bot (nomes tomados ou limite do BotFather).",
	);
	await cliente.destroy();
	process.exit(1);
}
gravarSegredo("telegram.bot_token", token);

// Comandos e descrição pela Bot API (o token não sai deste processo).
const api = (metodo: string, corpo: unknown) =>
	fetch(`https://api.telegram.org/bot${token}/${metodo}`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(corpo),
	}).then((r) => r.ok);
await api("setMyCommands", {
	commands: [{ command: "resumo", description: "Mostrar o Resumo agora" }],
});
await api("setMyDescription", {
	description:
		"Bot pessoal do Decidas: manda seus Resumos e Alertas de Pendências.",
});

await cliente.sendMessage(usuario, { message: "/start", parseMode: false });
console.log(`Bot criado: @${usuario} (token guardado no Keychain).`);
await cliente.destroy();
process.exit(0);
