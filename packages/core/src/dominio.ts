/**
 * Tipos do domínio do Decidas. Vocabulário em CONTEXT.md.
 */

export const FONTES = ["telegram", "gmail", "slack", "linear"] as const;
export type TipoFonte = (typeof FONTES)[number];

export type TipoPendencia = "pedido" | "decisao" | "promessa";

export type StatusAcao =
	| "pendente"
	| "enviando"
	| "executada"
	| "falhou"
	| "incerta"
	| "desfeita";

export type StatusPendencia =
	| "aberta"
	| "adiada"
	| "suspeita"
	| "feita"
	| "descartada";

export type TipoAcao = "responder" | "adiar" | "feito" | "descartar";

/** Fontes em que você pode ter mais de uma conta (workspaces). */
export const temVariasContas = (f: TipoFonte) =>
	f === "slack" || f === "linear";

/** Referência a uma conversa/mensagem dentro de uma Fonte. */
export interface OrigemRef {
	fonte: TipoFonte;
	/** id da conversa na Fonte (chat do Telegram, thread do Gmail). */
	conversaId: string;
	/** id da mensagem que originou a Pendência. */
	mensagemId: string;
}

export interface Pessoa {
	id: string;
	nome: string;
	vip: boolean;
}

export interface Pendencia {
	id: string;
	tipo: TipoPendencia;
	status: StatusPendencia;
	titulo: string;
	/** Trecho literal da mensagem de origem. */
	trecho: string;
	origem: OrigemRef;
	pessoa: Pessoa | null;
	/** Prazo explícito, quando a mensagem diz um. */
	prazo: Date | null;
	adiadaAte: Date | null;
	cobrancas: number;
	criadaEm: Date;
	rascunhos: string[];
}

/** Mensagem normalizada vinda de qualquer Conector. */
export interface MensagemRecebida {
	id: string;
	origem: OrigemRef;
	/** Nome de quem enviou; "usuário" quando foi o próprio usuário. */
	de: string;
	/** Id de quem enviou na Fonte (id do Telegram, e-mail); liga à Pessoa/VIP. */
	deId?: string;
	doUsuario: boolean;
	/** Em conversa privada, a outra pessoa — dona das Promessas que você faz ali. */
	interlocutor?: { id: string; nome: string };
	enviadaEm: Date;
	texto: string;
	assunto?: string;
	/** Link direto pra mensagem na Fonte, quando ela não dá pra montar só com os ids. */
	link?: string;
	/** Conversa em grupo (Telegram), canal (Slack) ou lista de e-mail. */
	emGrupo: boolean;
	/** O usuário foi mencionado ou respondido diretamente. */
	mencionaUsuario: boolean;
	/** Cabeçalhos/indícios de envio automático (no-reply, List-Unsubscribe…). */
	automatica: boolean;
}
