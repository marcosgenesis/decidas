import type { MensagemRecebida } from "../dominio.ts";

/*
 * Peças puras do Conector Telegram: o worker lê pelo GramJS e converte para
 * estes formatos mínimos, e tudo daqui pra frente é testável sem rede.
 */

export type TipoChatTg = "usuario" | "grupo" | "canal";

export interface ChatTg {
	/** Id "marcado" do Telegram: usuário > 0, grupo < 0, supergrupo -100… */
	id: string;
	tipo: TipoChatTg;
	titulo: string;
	/** Conversa privada com um bot. */
	bot: boolean;
}

export interface MensagemTg {
	id: number;
	data: Date;
	texto: string;
	/** Enviada pelo próprio usuário. */
	saida: boolean;
	/** O usuário foi mencionado ou respondido. */
	mencionado: boolean;
	remetenteId: string | null;
	remetenteNome: string;
	remetenteBot: boolean;
}

/** Id de mensagem é único só dentro do chat em supergrupos; prefixa com o chat. */
export const idMensagemTg = (chatId: string, mensagemId: number) =>
	`${chatId}:${mensagemId}`;

export function separarIdMensagemTg(id: string): {
	chatId: string;
	mensagemId: string;
} {
	const i = id.lastIndexOf(":");
	return i < 0
		? { chatId: "", mensagemId: id }
		: { chatId: id.slice(0, i), mensagemId: id.slice(i + 1) };
}

/** Link que abre a mensagem no app do Telegram. */
export function linkTelegram(chatId: string, mensagemId: string): string {
	const msg = separarIdMensagemTg(mensagemId).mensagemId;
	if (chatId.startsWith("-100"))
		return `tg://privatepost?channel=${chatId.slice(4)}&post=${msg}`;
	if (chatId.startsWith("-"))
		return `tg://openmessage?chat_id=${chatId.slice(1)}&message_id=${msg}`;
	return `tg://openmessage?user_id=${chatId}&message_id=${msg}`;
}

/** Canais (broadcast) nunca viram Pendência: nem entram no Decidas. */
export function normalizarTg(
	chat: ChatTg,
	m: MensagemTg,
): MensagemRecebida | null {
	if (chat.tipo === "canal") return null;
	const id = idMensagemTg(chat.id, m.id);
	const emGrupo = chat.tipo === "grupo";
	return {
		id,
		origem: { fonte: "telegram", conversaId: chat.id, mensagemId: id },
		de: m.saida ? "usuário" : m.remetenteNome || chat.titulo,
		...(m.saida || !m.remetenteId ? {} : { deId: m.remetenteId }),
		doUsuario: m.saida,
		...(emGrupo ? {} : { interlocutor: { id: chat.id, nome: chat.titulo } }),
		enviadaEm: m.data,
		texto: m.texto,
		...(emGrupo ? { assunto: chat.titulo } : {}),
		emGrupo,
		// Em conversa privada a mensagem é sempre pra você.
		mencionaUsuario: !emGrupo || m.mencionado,
		automatica: chat.bot || m.remetenteBot,
	};
}

/**
 * Na Varredura Inicial, o que os outros mandaram antes da sua última
 * mensagem no chat provavelmente já foi tratado; suas próprias mensagens
 * ficam (podem conter Promessas). Ordem de entrada não importa.
 */
export function filtrarVarredura(mensagens: MensagemTg[]): MensagemTg[] {
	const ultimaSaida = Math.max(
		-1,
		...mensagens.filter((m) => m.saida).map((m) => m.id),
	);
	return mensagens.filter((m) => m.saida || m.id > ultimaSaida);
}

/** Maior id de mensagem já lido por chat. */
export type CursorTg = Record<string, number>;

export function lerCursorTg(texto: string | null | undefined): CursorTg {
	if (!texto) return {};
	try {
		const v = JSON.parse(texto) as unknown;
		if (!v || typeof v !== "object" || Array.isArray(v)) return {};
		return Object.fromEntries(
			Object.entries(v).filter((e): e is [string, number] =>
				Number.isInteger(e[1]),
			),
		);
	} catch {
		return {};
	}
}
