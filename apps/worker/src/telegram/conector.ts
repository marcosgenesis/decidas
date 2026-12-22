import type { MensagemRecebida } from "@decidas/core";
import type { Db } from "@decidas/core/db";
import { tabelas as t } from "@decidas/core/db";
import {
	type ChatTg,
	type CursorTg,
	filtrarVarredura,
	idMensagemTg,
	lerCursorTg,
	type MensagemTg,
	normalizarTg,
	separarIdMensagemTg,
} from "@decidas/core/telegram";
import { eq } from "drizzle-orm";
import { Api, type TelegramClient } from "telegram";
import { RPCError } from "telegram/errors/index.js";
import type { Dialog } from "telegram/tl/custom/dialog.js";
import {
	antesDeEnviar,
	type Enviador,
	EnvioImpossivel,
	EnvioNaoSaiu,
} from "../acoes.ts";
import { ingerir, type ResultadoIngestao } from "../ingestao.ts";
import { log } from "../log.ts";
import { lerSegredo } from "../segredos.ts";
import { criarClienteTelegram } from "./cliente.ts";

/*
 * Conector Telegram (somente leitura). A cada ciclo percorre os chats com
 * atividade desde a última sincronização (mais recentes primeiro) e lê só o
 * que passou do cursor de cada chat. Se o Mac dormiu, o próximo ciclo pega
 * tudo desde a última sincronização — não depende de updates em tempo real.
 */

const DIA_MS = 24 * 60 * 60 * 1000;
/** Folga para relógio/atraso de entrega entre ciclos. */
const MARGEM_MS = 10 * 60 * 1000;
const MAX_POR_CHAT = 300;
/** Ciclo travado (rede caiu no meio) é abortado e o cliente recriado. */
const TEMPO_MAX_CICLO_MS = 5 * 60 * 1000;

const TEMPO_MAX_ENVIO_MS = 60 * 1000;

const diasVarredura = () =>
	Number(process.env.DECIDAS_VARREDURA_DIAS ?? 14) || 14;

/** Sessão revogada/encerrada no app: não adianta tentar de novo sozinho. */
const SESSAO_INVALIDA =
	/AUTH_KEY_UNREGISTERED|AUTH_KEY_INVALID|SESSION_REVOKED|SESSION_EXPIRED|USER_DEACTIVATED/;

function nomeEntidade(e: unknown): string {
	if (e instanceof Api.User)
		return (
			[e.firstName, e.lastName].filter(Boolean).join(" ") || e.username || ""
		);
	if (e instanceof Api.Chat || e instanceof Api.Channel) return e.title;
	return "";
}

function chatDe(d: Dialog): ChatTg | null {
	if (!d.id || !d.entity) return null;
	return {
		id: d.id.toString(),
		tipo: d.isUser ? "usuario" : d.isGroup ? "grupo" : "canal",
		titulo: d.title ?? d.name ?? "",
		bot: d.entity instanceof Api.User && !!d.entity.bot,
	};
}

async function lerChat(
	cliente: TelegramClient,
	d: Dialog,
	desde: Date,
	minId: number,
): Promise<MensagemTg[]> {
	const r: MensagemTg[] = [];
	for await (const m of cliente.iterMessages(d.inputEntity, {
		minId,
		limit: MAX_POR_CHAT,
	})) {
		if (!(m instanceof Api.Message)) continue;
		const data = new Date(m.date * 1000);
		if (data < desde) break;
		const s = m.sender;
		r.push({
			id: m.id,
			data,
			texto: m.message ?? "",
			saida: !!m.out,
			mencionado: !!m.mentioned,
			remetenteId: m.senderId?.toString() ?? null,
			remetenteNome: nomeEntidade(s),
			remetenteBot: s instanceof Api.User && !!s.bot,
		});
	}
	return r;
}

export interface Coleta {
	mensagens: MensagemRecebida[];
	cursor: CursorTg;
	chatsLidos: number;
}

/** Lê os chats com novidade desde `desde`; não grava nada. */
export async function coletar(
	cliente: TelegramClient,
	opcoes: { desde: Date; cursor: CursorTg; varredura: boolean; eu: string },
): Promise<Coleta> {
	const cursor = { ...opcoes.cursor };
	const mensagens: MensagemRecebida[] = [];
	let chatsLidos = 0;
	for await (const d of cliente.iterDialogs({})) {
		if (new Date(d.date * 1000) < opcoes.desde) {
			// Fixados vêm primeiro fora da ordem por data.
			if (d.pinned) continue;
			break;
		}
		const chat = chatDe(d);
		// Canais não geram Pendência; "Mensagens salvas" é você com você.
		if (!chat || chat.tipo === "canal" || chat.id === opcoes.eu) continue;
		const ultimo = cursor[chat.id] ?? 0;
		const topo = d.message?.id ?? 0;
		if (topo <= ultimo) continue;

		let lidas = await lerChat(cliente, d, opcoes.desde, ultimo);
		cursor[chat.id] = Math.max(topo, ...lidas.map((m) => m.id));
		if (opcoes.varredura) lidas = filtrarVarredura(lidas);
		for (const m of lidas) {
			const n = normalizarTg(chat, m);
			if (n) mensagens.push(n);
		}
		chatsLidos++;
	}
	return { mensagens, cursor, chatsLidos };
}

function comTempo<T>(p: Promise<T>, ms: number, oQue = "ciclo"): Promise<T> {
	let timer: NodeJS.Timeout | undefined;
	return Promise.race([
		p,
		new Promise<never>((_, rej) => {
			timer = setTimeout(
				() => rej(new Error(`${oQue} excedeu ${ms / 1000}s`)),
				ms,
			);
		}),
	]).finally(() => clearTimeout(timer));
}

export class ConectorTelegram implements Enviador {
	cliente: TelegramClient | null = null;
	eu: string | null = null;
	/** Motivo pelo qual parou de tentar (sem sessão, sessão revogada). */
	parado: string | null = null;

	async conectar(): Promise<TelegramClient> {
		if (this.cliente?.connected && this.eu) return this.cliente;
		await this.descartarCliente();
		const cliente = criarClienteTelegram();
		await cliente.connect();
		if (!(await cliente.checkAuthorization())) {
			await cliente.disconnect().catch(() => {});
			throw new Error("SESSION_REVOKED: sessão do Telegram não autorizada");
		}
		const eu = await cliente.getMe();
		this.cliente = cliente;
		this.eu = eu.id.toString();
		return cliente;
	}

	/** Responde em reply à mensagem de origem, em texto puro (sem markdown). */
	async enviar(
		conversaId: string,
		mensagemId: string,
		texto: string,
	): Promise<{ mensagemId: string }> {
		if (this.parado)
			throw new EnvioImpossivel(`Telegram desconectado (${this.parado})`);
		const { cliente, peer } = await antesDeEnviar(() =>
			comTempo(
				(async () => {
					const cliente = await this.conectar().catch((e: unknown) => {
						if (SESSAO_INVALIDA.test(String(e)))
							throw new EnvioImpossivel("sessão do Telegram encerrada");
						throw e;
					});
					return { cliente, peer: await this.#resolver(cliente, conversaId) };
				})(),
				TEMPO_MAX_ENVIO_MS,
				"conexão com o Telegram",
			),
		);
		const replyTo = Number(separarIdMensagemTg(mensagemId).mensagemId);
		try {
			const m = await comTempo(
				cliente.sendMessage(peer, {
					message: texto,
					parseMode: false,
					...(Number.isInteger(replyTo) && replyTo > 0 ? { replyTo } : {}),
				}),
				TEMPO_MAX_ENVIO_MS,
				"envio",
			);
			return { mensagemId: idMensagemTg(conversaId, m.id) };
		} catch (e) {
			// O Telegram recusou: não saiu. 420 é limite de uso, passa sozinho; os
			// outros 4xx (bloqueado, sem permissão…) não melhoram tentando de novo.
			if (e instanceof RPCError && e.code === 420)
				throw new EnvioNaoSaiu(e.errorMessage);
			if (e instanceof RPCError && e.code && e.code >= 400 && e.code < 500)
				throw new EnvioImpossivel(e.errorMessage);
			throw e;
		}
	}

	/** Acha o peer no cache da sessão; senão, procura nos chats. */
	async #resolver(
		cliente: TelegramClient,
		conversaId: string,
	): Promise<Api.TypeInputPeer> {
		try {
			// Número, não string: string seria tratada como @username.
			return await cliente.getInputEntity(Number(conversaId));
		} catch {
			for await (const d of cliente.iterDialogs({ limit: 1000 }))
				if (d.id?.toString() === conversaId) return d.inputEntity;
			throw new EnvioImpossivel("conversa não encontrada no Telegram");
		}
	}

	async descartarCliente() {
		const c = this.cliente;
		this.cliente = null;
		this.eu = null;
		if (c) await c.destroy().catch(() => {});
	}

	/** Um ciclo de leitura → ingestão. Erros ficam no conector e no log. */
	async ciclo(db: Db, agora = new Date()): Promise<ResultadoIngestao | null> {
		if (this.parado) return null;
		if (!lerSegredo("telegram.sessao")) {
			this.parado = "sem-sessao";
			log("telegram.sem_sessao", {
				dica: "pnpm --filter @decidas/worker telegram:login",
			});
			return null;
		}
		try {
			return await comTempo(this.#ciclo(db, agora), TEMPO_MAX_CICLO_MS);
		} catch (e) {
			const erro = e instanceof Error ? e.message : String(e);
			log("telegram.erro", { erro: erro.slice(0, 300) });
			await db
				.update(t.conector)
				.set({ ultimoErro: erro.slice(0, 500) })
				.where(eq(t.conector.fonte, "telegram"))
				.catch(() => {});
			if (SESSAO_INVALIDA.test(erro)) {
				this.parado = "sessao-invalida";
				log("telegram.sessao_invalida", {
					dica: "refaça o login: pnpm --filter @decidas/worker telegram:login",
				});
			}
			await this.descartarCliente();
			return null;
		}
	}

	async #ciclo(db: Db, agora: Date): Promise<ResultadoIngestao> {
		const cliente = await this.conectar();
		const eu = this.eu as string;
		const [linha] = await db
			.select()
			.from(t.conector)
			.where(eq(t.conector.fonte, "telegram"));
		const varredura = !linha?.varreduraInicialEm;
		const desde = linha?.ultimaSincronizacao
			? new Date(linha.ultimaSincronizacao.getTime() - MARGEM_MS)
			: new Date(agora.getTime() - diasVarredura() * DIA_MS);

		const coleta = await coletar(cliente, {
			desde,
			cursor: lerCursorTg(linha?.cursor),
			varredura,
			eu,
		});
		const r = await ingerir(db, "telegram", coleta.mensagens, {
			imediata: varredura,
		});

		const estado = {
			conta: eu,
			cursor: JSON.stringify(coleta.cursor),
			ultimaSincronizacao: agora,
			varreduraInicialEm: linha?.varreduraInicialEm ?? agora,
			ultimoErro: null,
		};
		await db
			.insert(t.conector)
			.values({ fonte: "telegram", ...estado })
			.onConflictDoUpdate({ target: t.conector.fonte, set: estado });

		if (varredura || coleta.chatsLidos > 0)
			log(varredura ? "telegram.varredura_inicial" : "telegram.ciclo", {
				chats: coleta.chatsLidos,
				...r,
			});
		return r;
	}
}
