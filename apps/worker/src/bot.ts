import { randomUUID } from "node:crypto";
import { opcoesAdiamento } from "@decidas/core";
import {
	type AcaoBot,
	botaoEnvio,
	botaoSilenciar,
	botaoVip,
	codificarAcao,
	decodificarAcao,
	horarioSilencioso,
	type MensagemBot,
	mereceAlerta,
	montarCartao,
	montarContaParada,
	montarResumo,
	resumoDaVez,
} from "@decidas/core/bot";
import {
	ATRASO_ENVIO_MS,
	alvoDaPreferencia,
	type Comando,
	type PendenciaVM,
	type TipoToque,
	type Toque,
} from "@decidas/core/central";
import { RepoDrizzle } from "@decidas/core/central/drizzle";
import {
	contasParaAvisar,
	marcarAvisada,
} from "@decidas/core/central/estado-conector";
import { gravarRecusa } from "@decidas/core/central/rastro";
import type { Db } from "@decidas/core/db";
import { tabelas as t } from "@decidas/core/db";
import { and, eq, gt, sql } from "drizzle-orm";
import { Bot, type Context, GrammyError, InlineKeyboard } from "grammy";
import type { InlineKeyboardButton } from "grammy/types";
import { log } from "./log.ts";

/*
 * Bot do Decidas (ADR 0002: separado da sua conta). Só conversa com você —
 * o dono é a conta conectada no Conector Telegram. Manda Resumos nos
 * horários fixos e Alertas de Prazo hoje/VIP; os botões viram Ações.
 */

/** Mensagem mais velha que isso não vira Alerta (fica para o Resumo). */
const JANELA_ALERTA_MS = 12 * 60 * 60 * 1000;

const INTERVALO_ACOMPANHAR_MS = 5000;
/** Passa da janela de novas tentativas do envio (15 min). */
const LIMITE_ACOMPANHAR_MS = 20 * 60 * 1000;

/** O Bot não sabe o que a mensagem antiga mostrava: só quando você tocou. */
const novoToque = (agora: Date): Toque => ({
	id: randomUUID(),
	em: agora.toISOString(),
	dispositivo: null,
	versao: null,
	tela: null,
	origem: "bot",
	versaoServidor: null,
	recebidoEm: agora,
});

type MensagemId = { chat: { id: number }; message_id: number };
const chaveMsg = (m: MensagemId) => `${m.chat.id}:${m.message_id}`;

const ROTULO: Record<
	Exclude<AcaoBot["tipo"], "ver" | "desfazer" | "vip" | "silenciar">,
	string
> = {
	feito: "✓ Feito",
	amanha: "⏰ Amanhã cedo",
	descartar: "✕ Descartada",
	responder: "📤 Enviando",
};

function teclado(linhas: MensagemBot["botoes"]) {
	const k = new InlineKeyboard();
	for (const linha of linhas) {
		for (const b of linha) k.text(b.texto, b.dados);
		k.row();
	}
	return k;
}

function tipoToque(
	a: Exclude<AcaoBot, { tipo: "ver" | "desfazer" }>,
): TipoToque {
	if (a.tipo === "vip" || a.tipo === "silenciar")
		return alvoDaPreferencia(a).tipo;
	return a.tipo === "amanha" ? "adiar" : a.tipo;
}

const dadosDe = (b: InlineKeyboardButton) =>
	"callback_data" in b ? b.callback_data : "";

/** Troca as linhas que mencionam `id` por uma linha só (ou remove). */
function trocarLinhas(
	atual: InlineKeyboardButton[][],
	id: string,
	nova: InlineKeyboardButton[] | null,
): InlineKeyboardButton[][] {
	const r: InlineKeyboardButton[][] = [];
	let trocou = false;
	for (const linha of atual) {
		if (!linha.some((b) => dadosDe(b).endsWith(id))) {
			r.push(linha);
			continue;
		}
		if (!trocou && nova) r.push(nova);
		trocou = true;
	}
	return r;
}

/** Troca um botão (pelo callback_data) mantendo o resto do teclado. */
function trocarBotao(
	atual: InlineKeyboardButton[][],
	dados: string,
	novo: { texto: string; dados: string },
): InlineKeyboardButton[][] {
	return atual.map((linha) =>
		linha.map((b) =>
			dadosDe(b) === dados
				? { text: novo.texto, callback_data: novo.dados }
				: b,
		),
	);
}

export class BotDecidas {
	bot: Bot;
	db: Db;
	repo: RepoDrizzle;
	dono: number | null = null;
	/** Últimos botões de cada mensagem: um Resumo tem várias Pendências. */
	#teclados = new Map<string, InlineKeyboardButton[][]>();

	constructor(token: string, db: Db) {
		this.db = db;
		this.repo = new RepoDrizzle(db);
		this.bot = new Bot(token);

		// Só o dono; qualquer outra pessoa é ignorada em silêncio.
		this.bot.use(async (ctx, next) => {
			const dono = await this.obterDono();
			if (dono && ctx.from?.id === dono) await next();
		});
		this.bot.command("start", (ctx) =>
			ctx.reply(
				"Oi! Vou te mandar aqui os Resumos (9h, 13h e 17h30 em dias úteis) e Alertas de Prazo hoje ou de Pessoas VIP. /resumo mostra a fila agora.",
			),
		);
		this.bot.command("resumo", async (ctx) => {
			const agora = new Date();
			const vm = await this.repo.carregar(agora);
			const msg = montarResumo(vm, agora, agora);
			if (!msg) return ctx.reply("Nada esperando por você. 🎉");
			await ctx.reply(msg.html, {
				parse_mode: "HTML",
				reply_markup: teclado(msg.botoes),
			});
		});
		this.bot.on("callback_query:data", (ctx) => this.botao(ctx));
		this.bot.catch((e) =>
			log("bot.erro", { erro: String(e.error).slice(0, 300) }),
		);
	}

	async obterDono(): Promise<number | null> {
		if (this.dono) return this.dono;
		const id = await this.repo.idTelegram();
		this.dono = id ? Number(id) : null;
		return this.dono;
	}

	iniciar() {
		this.bot
			.start({
				drop_pending_updates: false,
				onStart: (info) => log("bot.iniciado", { usuario: info.username }),
			})
			.catch((e) => log("bot.parou", { erro: String(e).slice(0, 300) }));
	}

	async parar() {
		await this.bot.stop().catch(() => {});
	}

	async enviar(msg: MensagemBot) {
		const dono = await this.obterDono();
		if (!dono)
			throw new Error("dono do bot desconhecido (Telegram não conectado)");
		return this.bot.api.sendMessage(dono, msg.html, {
			parse_mode: "HTML",
			reply_markup: teclado(msg.botoes),
			link_preview_options: { is_disabled: true },
		});
	}

	async #pendencia(id: string, agora: Date): Promise<PendenciaVM | null> {
		const vm = await this.repo.carregar(agora);
		return [...vm.fila, ...vm.suspeitas].find((p) => p.id === id) ?? null;
	}

	async botao(ctx: Context) {
		const dados = ctx.callbackQuery?.data ?? "";
		const acao = decodificarAcao(dados);
		const msg = ctx.callbackQuery?.message;
		const linhas = msg?.reply_markup?.inline_keyboard ?? [];
		if (!acao) return ctx.answerCallbackQuery();
		const agora = new Date();
		const toque = novoToque(agora);

		if (acao.tipo === "desfazer") {
			try {
				await this.repo.desfazer(acao.acaoId, agora, toque);
				if (msg)
					await this.#trocarTeclado(
						msg,
						trocarLinhas(linhas, acao.acaoId, null),
					);
				return ctx.answerCallbackQuery({ text: "Desfeito: voltou pra fila." });
			} catch (e) {
				return ctx.answerCallbackQuery({
					text: e instanceof Error ? e.message : "Não deu pra desfazer.",
				});
			}
		}

		const p = await this.#pendencia(acao.pendenciaId, agora);
		if (!p) {
			if (msg)
				await this.#trocarTeclado(
					msg,
					trocarLinhas(linhas, acao.pendenciaId, null),
				).catch(() => {});
			if (acao.tipo !== "ver")
				await gravarRecusa(
					this.db,
					toque,
					{ tipo: tipoToque(acao), pendenciaId: acao.pendenciaId },
					new Error("Essa já saiu da fila."),
				).catch(() => {});
			return ctx.answerCallbackQuery({ text: "Essa já saiu da fila." });
		}

		if (acao.tipo === "ver") {
			const cartao = montarCartao(p, agora);
			await ctx.reply(cartao.html, {
				parse_mode: "HTML",
				reply_markup: teclado(cartao.botoes),
			});
			return ctx.answerCallbackQuery();
		}

		if (acao.tipo === "vip" || acao.tipo === "silenciar") {
			const { alvo } = await this.repo.preferir(acao, toque);
			const novo =
				acao.tipo === "vip"
					? botaoVip(p.id, acao.ativo)
					: botaoSilenciar(p.id, acao.ativo);
			if (msg)
				await this.#trocarTeclado(msg, trocarBotao(linhas, dados, novo)).catch(
					() => {},
				);
			const texto =
				acao.tipo === "vip"
					? acao.ativo
						? `${alvo} agora é VIP: Alerta na hora e topo da fila.`
						: `${alvo} não é mais VIP.`
					: acao.ativo
						? `${alvo} silenciada: mensagens novas não viram Pendência.`
						: `${alvo} reativada.`;
			return ctx.answerCallbackQuery({ text: texto });
		}

		let cmd: Comando;
		if (acao.tipo === "responder") {
			const texto = p.rascunhos[acao.rascunho];
			if (!texto) return ctx.answerCallbackQuery({ text: "Rascunho sumiu." });
			cmd = { tipo: "responder", pendenciaId: p.id, texto };
		} else if (acao.tipo === "amanha") {
			const ate =
				opcoesAdiamento(agora).find((o) => o.rotulo === "Amanhã de manhã")
					?.ate ?? new Date(agora.getTime() + 24 * 60 * 60 * 1000);
			cmd = { tipo: "adiar", pendenciaId: p.id, ate: ate.toISOString() };
		} else {
			cmd = { tipo: acao.tipo, pendenciaId: p.id };
		}

		const r = await this.repo.executar(cmd, agora, toque);
		const desfazer = {
			text: `${ROTULO[acao.tipo]} · Desfazer`,
			callback_data: codificarAcao({ tipo: "desfazer", acaoId: r.acaoId }),
		};
		if (msg)
			await this.#trocarTeclado(msg, trocarLinhas(linhas, p.id, [desfazer]));
		await ctx.answerCallbackQuery({
			text:
				acao.tipo === "responder"
					? "Envio em 10s. Dá pra desfazer até lá."
					: ROTULO[acao.tipo],
		});

		if (acao.tipo === "responder" && msg)
			this.#acompanharEnvio(msg, r.acaoId, p.id);
	}

	/** Troca os botões da mensagem e lembra como ficaram. */
	async #trocarTeclado(msg: MensagemId, linhas: InlineKeyboardButton[][]) {
		this.#teclados.set(chaveMsg(msg), linhas);
		await this.bot.api.editMessageReplyMarkup(msg.chat.id, msg.message_id, {
			reply_markup: { inline_keyboard: linhas },
		});
	}

	/**
	 * Passada a janela de Desfazer, o botão mostra o que aconteceu de verdade
	 * com a resposta, até ela sair ou voltar pra fila.
	 */
	#acompanharEnvio(msg: MensagemId, acaoId: string, pendenciaId: string) {
		const limite = Date.now() + LIMITE_ACOMPANHAR_MS;
		let mostrado = "";
		const olhar = async () => {
			const [a] = await this.db
				.select({ status: t.acao.status })
				.from(t.acao)
				.where(eq(t.acao.id, acaoId));
			if (!a || a.status === "desfeita") return;
			const { texto, dados, final } = botaoEnvio(a.status, acaoId, pendenciaId);
			if (texto !== mostrado) {
				const atual = this.#teclados.get(chaveMsg(msg)) ?? [];
				await this.#trocarTeclado(
					msg,
					trocarLinhas(atual, acaoId, [{ text: texto, callback_data: dados }]),
				);
				mostrado = texto;
			}
			if (!final && Date.now() < limite) agendar(INTERVALO_ACOMPANHAR_MS);
		};
		const agendar = (ms: number) => {
			setTimeout(() => {
				olhar().catch((e) => {
					log("bot.acompanhar_falhou", {
						acaoId,
						erro: String(e).slice(0, 200),
					});
					// Recusa do Telegram (mensagem apagada etc.) não muda tentando de novo.
					const recusou = e instanceof GrammyError && e.error_code !== 429;
					if (!recusou && Date.now() < limite) agendar(INTERVALO_ACOMPANHAR_MS);
				});
			}, ms).unref();
		};
		agendar(ATRASO_ENVIO_MS + 2000);
	}

	/** Avisa uma vez quando uma Fonte parou e só você resolve. */
	async cicloContasParadas(agora = new Date()) {
		if (horarioSilencioso(agora)) return;
		for (const c of await contasParaAvisar(this.db)) {
			await this.enviar(montarContaParada(c.fonte, c.nome, c.erro));
			await marcarAvisada(this.db, c);
			log("bot.conta_parada", { fonte: c.fonte });
		}
	}

	/** Manda o Resumo do horário da vez, uma vez só (resumo_envio). */
	async cicloResumo(agora = new Date()) {
		const horario = resumoDaVez(agora);
		if (!horario) return;
		const [reserva] = await this.db
			.insert(t.resumoEnvio)
			.values({ previstoPara: horario })
			.onConflictDoNothing()
			.returning({ id: t.resumoEnvio.id });
		if (!reserva) return;
		try {
			const vm = await this.repo.carregar(agora);
			const msg = montarResumo(vm, horario, agora);
			if (msg) await this.enviar(msg);
			await this.db
				.update(t.resumoEnvio)
				.set({
					enviadoEm: new Date(),
					pendencias: vm.fila.slice(0, 3).map((p) => p.id),
				})
				.where(eq(t.resumoEnvio.id, reserva.id));
			log("bot.resumo", {
				horario: horario.toISOString(),
				pendencias: vm.fila.length,
				enviado: !!msg,
			});
		} catch (e) {
			// Libera a reserva pra tentar de novo no próximo ciclo.
			await this.db
				.delete(t.resumoEnvio)
				.where(eq(t.resumoEnvio.id, reserva.id));
			throw e;
		}
	}

	/** Alerta imediato pra Pendência nova com Prazo hoje ou de Pessoa VIP. */
	async cicloAlertas(agora = new Date()) {
		if (horarioSilencioso(agora)) return;
		const desde = new Date(agora.getTime() - JANELA_ALERTA_MS);
		// Só mensagem recente: a Varredura Inicial não vira rajada de Alertas.
		const candidatas = await this.db
			.select({ id: t.pendencia.id })
			.from(t.pendencia)
			.where(
				and(
					eq(t.pendencia.status, "aberta"),
					gt(t.pendencia.criadaEm, desde),
					sql`not exists (select 1 from ${t.evento} a where a.pendencia_id = ${t.pendencia.id} and a.tipo = 'alerta')`,
				),
			);
		if (candidatas.length === 0) return;

		const vm = await this.repo.carregar(agora);
		for (const { id } of candidatas) {
			const p = vm.fila.find((x) => x.id === id);
			if (!p || !mereceAlerta(p, agora)) continue;
			await this.enviar(montarCartao(p, agora, { alerta: true }));
			await this.db
				.insert(t.evento)
				.values({ pendenciaId: p.id, tipo: "alerta", dados: {} });
			log("bot.alerta", { pendenciaId: p.id });
		}
	}
}
