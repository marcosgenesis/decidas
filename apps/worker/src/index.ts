import { criarDb, tabelas as t } from "@decidas/core/db";
import { TriadorClaudeCode } from "@decidas/core/triagem";
import { and, eq, lte } from "drizzle-orm";
import { cicloAcoes } from "./acoes.ts";
import { BotDecidas } from "./bot.ts";
import { ConectorGmail } from "./gmail/conector.ts";
import { log } from "./log.ts";
import { lerSegredo } from "./segredos.ts";
import { ConectorSlack } from "./slack/conector.ts";
import { ConectorTelegram } from "./telegram/conector.ts";
import { cicloTriagem } from "./triagem.ts";

/*
 * Worker do Decidas: roda no Mac via launchd. Lê o Telegram, o
 * Gmail e o Slack, envia as Respostas confirmadas, faz a triagem e manda
 * Resumos/Alertas pelo Bot.
 */

const TICK_MS = 30_000;
const INTERVALO_TELEGRAM_MS = 60_000;
const INTERVALO_GMAIL_MS = 2 * 60_000;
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
const tokenBot = lerSegredo("telegram.bot_token");
const bot = tokenBot ? new BotDecidas(tokenBot, db) : null;
if (bot) bot.iniciar();
else
	log("bot.sem_token", {
		dica: "pnpm --filter @decidas/worker telegram:criar-bot",
	});

let ultimoTelegram = 0;
let ultimoGmail = 0;
let parando = false;
let ocupado = false;
let enviando = false;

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

/**
 * Lê uma Fonte no intervalo dela, ou antes se a Central pediu
 * "Sincronizar agora". Pausada pela Central, não lê.
 */
async function lerFonte(
	fonte: "telegram" | "gmail",
	ultimo: number,
	intervalo: number,
	ciclo: () => Promise<unknown>,
): Promise<number> {
	const [c] = await db
		.select({
			pausado: t.conector.pausado,
			pedido: t.conector.sincronizarPedidoEm,
		})
		.from(t.conector)
		.where(eq(t.conector.fonte, fonte));
	if (c?.pausado) return ultimo;
	if (!c?.pedido && Date.now() - ultimo < intervalo) return ultimo;
	await etapa(fonte, ciclo);
	if (c?.pedido)
		await db
			.update(t.conector)
			.set({ sincronizarPedidoEm: null })
			.where(
				and(
					eq(t.conector.fonte, fonte),
					// +1 ms: o banco guarda microssegundos, o Date só milissegundos.
					lte(t.conector.sincronizarPedidoEm, new Date(c.pedido.getTime() + 1)),
				),
			);
	return Date.now();
}

async function tick() {
	if (ocupado || parando) return;
	ocupado = true;
	try {
		await etapa("telegram", async () => {
			ultimoTelegram = await lerFonte(
				"telegram",
				ultimoTelegram,
				INTERVALO_TELEGRAM_MS,
				() => telegram.ciclo(db),
			);
		});
		await etapa("gmail", async () => {
			ultimoGmail = await lerFonte(
				"gmail",
				ultimoGmail,
				INTERVALO_GMAIL_MS,
				() => gmail.ciclo(db),
			);
		});
		// Slack chega pelo Socket Mode; o ciclo só descarrega o que chegou.
		await etapa("slack", () => slack.ciclo(db));
		await etapa("triagem", () => cicloTriagem(db, triador));
		if (bot) {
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

const intervalos = [
	setInterval(tick, TICK_MS),
	setInterval(tickAcoes, TICK_ACOES_MS),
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
			ocupado || enviando
				? setTimeout(sair, 200)
				: void Promise.all([telegram.descartarCliente(), bot?.parar()]).finally(
						() => process.exit(0),
					);
		sair();
	});
}
