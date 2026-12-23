import { lerMilagre } from "@decidas/core/central/milagre";
import { criarDb } from "@decidas/core/db";
import { TriadorClaudeCode } from "@decidas/core/triagem";
import { cicloAcoes } from "./acoes.ts";
import { BotDecidas } from "./bot.ts";
import { ConectorGmail } from "./gmail/conector.ts";
import { log } from "./log.ts";
import { AbridorDeChats } from "./milagre/chats.ts";
import { ConectorLinear } from "./milagre/linear.ts";
import { lerSegredo } from "./segredos.ts";
import { ConectorSlack } from "./slack/conector.ts";
import { ConectorTelegram } from "./telegram/conector.ts";
import { cicloTriagem } from "./triagem.ts";

/*
 * Worker do Decidas: roda no Mac via launchd. Lê o Telegram, o
 * Gmail, o Slack e, pelo Milagre, o Linear; envia as Respostas confirmadas, faz a triagem e manda
 * Resumos/Alertas pelo Bot.
 */

const TICK_MS = 30_000;
/** Respostas têm laço próprio: não esperam a triagem (que pode levar 1 min). */
const TICK_ACOES_MS = 5_000;

if (!process.env.DATABASE_URL) {
	log("worker.sem_banco", { dica: "configure DATABASE_URL no .env da raiz" });
	process.exit(1);
}

const db = criarDb();
const triador = new TriadorClaudeCode();
const telegram = new ConectorTelegram();
const gmail = new ConectorGmail();
const slack = new ConectorSlack();
const linear = new ConectorLinear();
const chats = new AbridorDeChats();
const tokenBot = lerSegredo("telegram.bot_token");
const bot = tokenBot ? new BotDecidas(tokenBot, db) : null;
if (bot) bot.iniciar();
else
	log("bot.sem_token", {
		dica: "pnpm --filter @decidas/worker telegram:criar-bot",
	});

let parando = false;
let ocupado = false;
let enviando = false;
let noMilagre = false;

/** Roda uma etapa sem deixar o erro dela parar as outras. */
async function etapa(nome: string, f: () => Promise<unknown>) {
	try {
		await f();
	} catch (e) {
		log("worker.erro", {
			etapa: nome,
			erro: (e instanceof Error ? e.message : String(e)).slice(0, 300),
		});
	}
}

async function tick() {
	if (ocupado || parando) return;
	ocupado = true;
	try {
		// Cada Conector sabe quando ler, se está pausado e o que ficou pra trás.
		await etapa("telegram", () => telegram.ciclo(db));
		await etapa("gmail", () => gmail.ciclo(db));
		await etapa("slack", () => slack.ciclo(db));
		await etapa("triagem", () => cicloTriagem(db, triador));
		if (bot) {
			await etapa("avisos", () => bot.cicloContasParadas());
			await etapa("alertas", () => bot.cicloAlertas());
			await etapa("resumo", () => bot.cicloResumo());
		}
	} finally {
		ocupado = false;
	}
}

async function tickAcoes() {
	if (enviando || parando) return;
	enviando = true;
	try {
		await etapa("acoes", () => cicloAcoes(db, { telegram, gmail, slack }));
	} finally {
		enviando = false;
	}
}

/** Laço próprio: o Milagre pode demorar, e resposta não espera por ele. */
async function tickMilagre() {
	if (noMilagre || parando) return;
	noMilagre = true;
	try {
		await etapa("milagre", async () => {
			if (!(await lerMilagre(db)).ligado) return;
			await chats.ciclo(db);
			await linear.ciclo(db);
		});
	} finally {
		noMilagre = false;
	}
}

const intervalos = [
	setInterval(tick, TICK_MS),
	setInterval(tickAcoes, TICK_ACOES_MS),
	setInterval(tickMilagre, TICK_ACOES_MS),
];
void tick();
log("worker.iniciado", { tickMs: TICK_MS, bot: !!bot });

for (const sinal of ["SIGINT", "SIGTERM"] as const) {
	process.on(sinal, () => {
		parando = true;
		slack.parar();
		for (const i of intervalos) clearInterval(i);
		log("worker.parando", { sinal });
		// Espera os ciclos em andamento terminarem antes de sair.
		const sair = () =>
			ocupado || enviando || noMilagre
				? setTimeout(sair, 200)
				: void Promise.all([telegram.descartarCliente(), bot?.parar()]).finally(
						() => process.exit(0),
					);
		sair();
	});
}
