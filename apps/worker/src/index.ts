import {
	executarComando,
	listarContas,
} from "@decidas/core/central/estado-conector";
import { lerMilagre } from "@decidas/core/central/milagre";
import { criarDb } from "@decidas/core/db";
import { SAIDA_WORKER, VAR_PAUSADO, VAR_TRAVA } from "@decidas/core/mac";
import { caminhoPadraoDaTrava, pegarTrava } from "@decidas/core/trava";
import { TriadorClaudeCode } from "@decidas/core/triagem";
import { cicloAcoes } from "./acoes.ts";
import { BotDecidas } from "./bot.ts";
import { ligarCanalDoApp, portaDoProcesso } from "./canal-app.ts";
import { EstadoDoMac, problemasDasContas } from "./estado-mac.ts";
import { ConectorGmail } from "./gmail/conector.ts";
import { log } from "./log.ts";
import { AbridorDeChats } from "./milagre/chats.ts";
import { ConectorLinear } from "./milagre/linear.ts";
import { lerSegredo } from "./segredos.ts";
import { ConectorSlack } from "./slack/conector.ts";
import { ConectorTelegram } from "./telegram/conector.ts";
import { cicloTriagem } from "./triagem.ts";

/*
 * Worker do Decidas: roda no Mac via launchd ou dentro do app do Mac
 * (apps/mac), nunca os dois. Lê o Telegram, o Gmail, o Slack e, pelo Milagre,
 * o Linear; envia as Respostas confirmadas, faz a triagem e manda
 * Resumos/Alertas pelo Bot.
 */

const TICK_MS = 30_000;
/** Respostas têm laço próprio: não esperam a triagem (que pode levar 1 min). */
const TICK_ACOES_MS = 5_000;

if (!process.env.DATABASE_URL) {
	log("worker.sem_banco", { dica: "configure DATABASE_URL no .env da raiz" });
	process.exit(SAIDA_WORKER.semConfiguracao);
}

// Nunca dois workers lendo as mesmas Fontes neste Mac.
const travou = pegarTrava(process.env[VAR_TRAVA] || caminhoPadraoDaTrava());
if (!travou.ok) {
	log("worker.outro_rodando", { pid: travou.pid });
	process.exit(SAIDA_WORKER.outroWorker);
}
const trava = travou.trava;
process.on("exit", () => trava.soltar());

const db = criarDb();
const triador = new TriadorClaudeCode();
const telegram = new ConectorTelegram();
const gmail = new ConectorGmail();
let slack = new ConectorSlack();
const linear = new ConectorLinear();
const chats = new AbridorDeChats();
const mac = new EstadoDoMac(process.env[VAR_PAUSADO] === "1");
const tokenBot = lerSegredo("telegram.bot_token");
const bot = tokenBot ? new BotDecidas(tokenBot, db) : null;
if (bot) bot.iniciar();
else
	log("bot.sem_token", {
		dica: "pnpm --filter @decidas/worker telegram:criar-bot",
	});

let parando = false;
let ocupado = false;
let deNovo = false;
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

/** `deNovo`: se um ciclo já está rodando, roda outro logo depois (Ler agora). */
async function tick(repetir = false) {
	if (parando) return;
	if (ocupado) {
		if (repetir) deNovo = true;
		return;
	}
	ocupado = true;
	try {
		// Pausa do Mac só para a leitura; a triagem do que já chegou continua.
		if (!mac.pausado) {
			mac.lendo = true;
			// Cada Conector sabe quando ler, se está pausado e o que ficou pra trás.
			await etapa("telegram", () => telegram.ciclo(db));
			await etapa("gmail", () => gmail.ciclo(db));
			await etapa("slack", () => slack.ciclo(db));
			mac.lendo = false;
			mac.ultimaLeituraEm = new Date();
		}
		await etapa("triagem", () => cicloTriagem(db, triador));
		if (bot) {
			await etapa("avisos", () => bot.cicloContasParadas());
			await etapa("alertas", () => bot.cicloAlertas());
			await etapa("resumo", () => bot.cicloResumo());
		}
		await etapa("estado", async () => {
			mac.problemas = problemasDasContas(await listarContas(db));
		});
	} finally {
		mac.lendo = false;
		ocupado = false;
	}
	if (deNovo) {
		deNovo = false;
		void tick();
	}
}

/** Pede uma leitura a cada conta, sem esperar o intervalo dela. */
async function lerAgora() {
	if (mac.pausado || parando) return;
	await etapa("ler_agora", async () => {
		const agora = new Date();
		for (const c of await listarContas(db))
			await executarComando(
				db,
				{ tipo: "sincronizar", fonte: c.fonte, contaId: c.contaId },
				agora,
			);
	});
	void tick(true);
}

function pausar() {
	if (mac.pausado) return;
	mac.pausado = true;
	// O tempo real do Slack para junto; o que chegar é lido ao retomar.
	slack.parar();
	log("worker.pausado");
}

function retomar() {
	if (!mac.pausado) return;
	mac.pausado = false;
	// Socket novo; a leitura pedida em lerAgora busca o que chegou na pausa.
	// O conector antigo segue só até o próximo ciclo de Respostas.
	slack = new ConectorSlack();
	log("worker.retomado");
	void lerAgora();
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
			// O Linear é leitura: espera a pausa acabar.
			if (!mac.pausado) await linear.ciclo(db);
		});
	} finally {
		noMilagre = false;
	}
}

const intervalos = [
	setInterval(() => void tick(), TICK_MS),
	setInterval(tickAcoes, TICK_ACOES_MS),
	setInterval(tickMilagre, TICK_ACOES_MS),
];
void tick();
log("worker.iniciado", { tickMs: TICK_MS, bot: !!bot, pausado: mac.pausado });

function parar(motivo: string) {
	if (parando) return;
	parando = true;
	slack.parar();
	for (const i of intervalos) clearInterval(i);
	log("worker.parando", { motivo });
	// Espera os ciclos em andamento terminarem antes de sair.
	const sair = () =>
		ocupado || enviando || noMilagre
			? setTimeout(sair, 200)
			: void Promise.all([telegram.descartarCliente(), bot?.parar()]).finally(
					() => process.exit(0),
				);
	sair();
}

for (const sinal of ["SIGINT", "SIGTERM"] as const)
	process.on(sinal, () => parar(sinal));

// Aberto pelo app do Mac: responde ao ping e obedece pausar/retomar/ler agora.
const porta = portaDoProcesso();
if (porta)
	ligarCanalDoApp(porta, {
		estado: () => mac.estado(),
		pausar,
		retomar,
		lerAgora: () => void lerAgora(),
		encerrar: () => parar("app_saiu"),
	});
