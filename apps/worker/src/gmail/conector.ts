import type { MensagemRecebida } from "@decidas/core";
import type { Leitura } from "@decidas/core/central/estado-conector";
import type { Db } from "@decidas/core/db";
import {
	cabecalho,
	destinatarioResposta,
	filtrarVarreduraPorConversa,
	type MensagemGmail,
	montarRespostaRaw,
	normalizarGmail,
} from "@decidas/core/gmail";
import {
	antesDeEnviar,
	type Enviador,
	EnvioImpossivel,
	EnvioNaoSaiu,
	nemConectou,
} from "../acoes.ts";
import { LeitorContaUnica } from "../conta-unica.ts";
import type { ResultadoIngestao } from "../ingestao.ts";
import { log } from "../log.ts";
import { lerSegredo } from "../segredos.ts";
import { ApiGmail, ErroGmail, SessaoGmailInvalida } from "./api.ts";

/*
 * Conector Gmail. Varredura Inicial lista os últimos dias por busca; depois
 * segue o historyId (users.history.list) — barato e não perde nada se o Mac
 * dormiu. Se o historyId ficar velho demais (404), volta a buscar por data.
 */

const INTERVALO_MS = 2 * 60_000;
const MARGEM_MS = 10 * 60 * 1000;
const MAX_MENSAGENS = 1500;
const PARALELO = 5;
/** Fora do que importa: chats do Hangouts, spam, lixeira, rascunhos. */
const EXCLUIR = "-in:chats -in:spam -in:trash -in:drafts";

const diasVarredura = () =>
	Number(process.env.DECIDAS_VARREDURA_DIAS ?? 14) || 14;

interface Lista {
	messages?: { id: string }[];
	nextPageToken?: string;
}
interface Historico {
	history?: {
		messagesAdded?: { message: { id: string; labelIds?: string[] } }[];
	}[];
	historyId?: string;
	nextPageToken?: string;
}

async function emParalelo<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>) {
	const r: R[] = [];
	for (let i = 0; i < xs.length; i += n)
		r.push(...(await Promise.all(xs.slice(i, i + n).map(f))));
	return r;
}

export class ConectorGmail implements Enviador {
	api = new ApiGmail();
	eu: string | null = null;
	leitor = new LeitorContaUnica({
		fonte: "gmail",
		intervaloMs: INTERVALO_MS,
		lerLogin: () => lerSegredo("gmail.refresh_token"),
		identificar: async () => this.eu ?? (await this.#identidade()),
		buscar: (l) => this.#buscarNovas(l),
		loginRecusado: (e) => e instanceof SessaoGmailInvalida,
		desconectar: async () => {
			this.api = new ApiGmail();
			this.eu = null;
		},
	});

	async #identidade() {
		await this.#perfil();
		return this.eu as string;
	}

	async #perfil() {
		const p = await this.api.chamar<{
			emailAddress: string;
			historyId: string;
		}>("/profile");
		this.eu = p.emailAddress.toLowerCase();
		return p;
	}

	async #buscar(q: string): Promise<string[]> {
		const ids: string[] = [];
		let pagina: string | undefined;
		do {
			const r: Lista = await this.api.chamar(
				`/messages?${new URLSearchParams({ q, maxResults: "500", ...(pagina ? { pageToken: pagina } : {}) })}`,
			);
			ids.push(...(r.messages ?? []).map((m) => m.id));
			pagina = r.nextPageToken;
		} while (pagina && ids.length < MAX_MENSAGENS);
		return ids.slice(0, MAX_MENSAGENS);
	}

	/** Ids novos desde o historyId; null se o histórico expirou. */
	async #historico(
		desde: string,
	): Promise<{ ids: string[]; cursor: string } | null> {
		const ids = new Set<string>();
		let cursor = desde;
		let pagina: string | undefined;
		try {
			do {
				const r: Historico = await this.api.chamar(
					`/history?${new URLSearchParams({ startHistoryId: desde, historyTypes: "messageAdded", maxResults: "500", ...(pagina ? { pageToken: pagina } : {}) })}`,
				);
				for (const h of r.history ?? [])
					for (const a of h.messagesAdded ?? []) {
						const l = a.message.labelIds ?? [];
						if (l.includes("DRAFT") || l.includes("SPAM") || l.includes("CHAT"))
							continue;
						ids.add(a.message.id);
					}
				if (r.historyId) cursor = r.historyId;
				pagina = r.nextPageToken;
			} while (pagina);
		} catch (e) {
			if (e instanceof ErroGmail && e.status === 404) return null;
			throw e;
		}
		return { ids: [...ids], cursor };
	}

	async #ler(ids: string[]): Promise<MensagemRecebida[]> {
		const eu = this.eu as string;
		const ms = await emParalelo(ids, PARALELO, async (id) => {
			try {
				return await this.api.chamar<MensagemGmail>(
					`/messages/${id}?format=full`,
				);
			} catch (e) {
				// Apagada entre a listagem e a leitura: ignora.
				if (e instanceof ErroGmail && e.status === 404) return null;
				throw e;
			}
		});
		return ms
			.filter((m): m is MensagemGmail => !!m)
			.filter(
				(m) =>
					!m.labelIds?.some(
						(l) => l === "DRAFT" || l === "SPAM" || l === "TRASH",
					),
			)
			.map((m) => normalizarGmail(m, eu));
	}

	/** Um ciclo de leitura → ingestão, quando estiver na hora. */
	ciclo(db: Db, agora = new Date()): Promise<ResultadoIngestao | null> {
		return this.leitor.ciclo(db, agora);
	}

	async #buscarNovas(leitura: Leitura) {
		let ids: string[];
		let cursor: string;
		if (!leitura.cursor || !leitura.desde) {
			// historyId antes de listar: nada que chegue no meio se perde.
			cursor = (await this.#perfil()).historyId;
			ids = await this.#buscar(`newer_than:${diasVarredura()}d ${EXCLUIR}`);
		} else {
			const h = await this.#historico(leitura.cursor);
			if (h) {
				ids = h.ids;
				cursor = h.cursor;
			} else {
				cursor = (await this.#perfil()).historyId;
				const desde = Math.floor((leitura.desde.getTime() - MARGEM_MS) / 1000);
				ids = await this.#buscar(`after:${desde} ${EXCLUIR}`);
				log("gmail.historico_expirado", { recuperadas: ids.length });
			}
		}
		const lidas = await this.#ler(ids);
		return {
			mensagens: leitura.ignorarRespondidas
				? filtrarVarreduraPorConversa(lidas)
				: lidas,
			cursor,
		};
	}

	/** Responde no mesmo thread, só para quem escreveu (não "responder a todos"). */
	async enviar(
		conversaId: string,
		mensagemId: string,
		texto: string,
	): Promise<{ mensagemId: string }> {
		if (this.leitor.parado)
			throw new EnvioImpossivel("o login do Gmail expirou");
		// Também renova o token de acesso, então o envio abaixo é um pedido só.
		const original = await antesDeEnviar(async () => {
			try {
				if (!this.eu) await this.#perfil();
				return await this.api.chamar<MensagemGmail>(
					`/messages/${mensagemId}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Reply-To&metadataHeaders=Subject&metadataHeaders=Message-ID&metadataHeaders=References`,
				);
			} catch (e) {
				if (e instanceof ErroGmail && e.status === 404)
					throw new EnvioImpossivel("e-mail original não existe mais");
				if (e instanceof SessaoGmailInvalida)
					throw new EnvioImpossivel(e.message);
				throw e;
			}
		});
		const para = destinatarioResposta(original, this.eu as string);
		if (!para) throw new EnvioImpossivel("não achei para quem responder");
		const raw = montarRespostaRaw({
			para,
			assunto: cabecalho(original, "Subject") ?? "",
			inReplyTo: cabecalho(original, "Message-ID"),
			references: cabecalho(original, "References"),
			texto,
		});
		try {
			const enviada = await this.api.chamar<{ id: string }>("/messages/send", {
				method: "POST",
				corpo: { raw, threadId: conversaId },
			});
			return { mensagemId: enviada.id };
		} catch (e) {
			if (nemConectou(e) || (e instanceof ErroGmail && e.limite))
				throw new EnvioNaoSaiu("sem conexão ou no limite de uso do Gmail");
			if (e instanceof ErroGmail && e.status >= 400 && e.status < 500)
				throw new EnvioImpossivel(e.message);
			throw e;
		}
	}
}
