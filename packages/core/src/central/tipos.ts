import type { StatusPendencia, TipoFonte, TipoPendencia } from "../dominio.ts";
import type { Toque } from "./toque.ts";

/*
 * O que a Central mostra e os comandos que ela aceita. Tudo serializável
 * (datas em ISO) porque atravessa as server functions.
 */

export interface FalhaEnvioVM {
	motivo: string;
	/** Não dá pra saber se saiu: conferir na conversa antes de reenviar. */
	incerta: boolean;
	/** O que o usuário tinha confirmado, pra reenviar sem escrever de novo. */
	texto: string;
}

/** Chat do Milagre aberto (ou pedido) a partir da Pendência. */
export interface ChatVM {
	status: "abrindo" | "aberto" | "falhou";
	link: string | null;
	erro: string | null;
}

export interface PendenciaVM {
	id: string;
	tipo: TipoPendencia;
	status: StatusPendencia;
	/** Sobe a cada mudança de status; diz se a tela estava atrasada. */
	versao: number;
	titulo: string;
	trecho: string;
	fonte: TipoFonte;
	/** Nome da conversa ou assunto do e-mail. */
	canal: string | null;
	/** Pessoa cadastrada ou nome exibido na Fonte. */
	pessoa: string;
	vip: boolean;
	prazo: string | null;
	criadaEm: string;
	cobrancas: number;
	ultimaCobranca: { trecho: string; em: string } | null;
	rascunhos: string[];
	/** Resposta do usuário fora do Decidas que levantou a Resolução Suspeita. */
	respostaSuspeita: string | null;
	/** A última Resposta enviada pelo Decidas falhou (e a Pendência voltou). */
	falhaEnvio: FalhaEnvioVM | null;
	/** Link para abrir a conversa na Fonte, quando dá. */
	link: string | null;
	/** Sabemos quem é a pessoa na Fonte: dá pra marcá-la como VIP. */
	podeVip: boolean;
	emGrupo: boolean;
	/** A conversa de origem está silenciada (novas mensagens não viram Pendência). */
	silenciada: boolean;
	chat: ChatVM | null;
}

export interface FonteVM {
	fonte: TipoFonte;
	ativo: boolean;
	ultimaSincronizacao: string | null;
	erro: string | null;
}

export interface CentralVM {
	/** Pendências abertas na ordem de prioridade (inclui Adiamentos vencidos). */
	fila: PendenciaVM[];
	/** Resoluções Suspeitas esperando "isso resolveu?". */
	suspeitas: PendenciaVM[];
	adiadas: number;
	/** Resolvidas desde a meia-noite — alimenta o "3 de 8". */
	resolvidasHoje: number;
	fontes: FonteVM[];
	/** "Usar o Milagre" está ligado: dá pra abrir Chats. */
	milagre: boolean;
	proximoResumo: string;
	opcoesAdiamento: { rotulo: string; ate: string }[];
	/** Instante em que a Central foi montada; a UI formata datas relativas a ele. */
	agora: string;
	/** true quando roda sem banco, com dados de demonstração. */
	demonstracao: boolean;
}

export type Comando =
	| { tipo: "responder"; pendenciaId: string; texto: string }
	| { tipo: "adiar"; pendenciaId: string; ate: string }
	| { tipo: "feito"; pendenciaId: string }
	| { tipo: "descartar"; pendenciaId: string }
	| { tipo: "confirmar_resolucao"; pendenciaId: string }
	| { tipo: "reabrir"; pendenciaId: string };

/** Preferências tomadas a partir de uma Pendência; valem para as próximas mensagens. */
export type Preferencia =
	| { tipo: "vip"; pendenciaId: string; ativo: boolean }
	| { tipo: "silenciar"; pendenciaId: string; ativo: boolean };

export interface ResultadoComando {
	acaoId: string;
	/** Até quando dá pra Desfazer sem efeito na Fonte. */
	desfazerAte: string;
}

/** Respostas esperam isso antes de sair, para o Desfazer funcionar de verdade. */
export const ATRASO_ENVIO_MS = 10_000;

export interface RepoCentral {
	carregar(agora: Date): Promise<CentralVM>;
	/** Com `toque`, o clique entra no Histórico de ações, aceito ou recusado. */
	executar(cmd: Comando, agora: Date, toque?: Toque): Promise<ResultadoComando>;
	/** Volta a Pendência ao estado anterior; falha se a resposta já saiu. */
	desfazer(acaoId: string, agora: Date, toque?: Toque): Promise<void>;
	/** Marca a pessoa como VIP ou silencia a conversa; devolve o nome do alvo. */
	preferir(pref: Preferencia, toque?: Toque): Promise<{ alvo: string }>;
}

export class SemContato extends Error {
	constructor() {
		super("Não sei quem é essa pessoa na Fonte");
		this.name = "SemContato";
	}
}

export class AcaoNaoDesfeita extends Error {
	constructor(motivo: string) {
		super(motivo);
		this.name = "AcaoNaoDesfeita";
	}
}

export class PendenciaNaoEncontrada extends Error {
	constructor(id: string) {
		super(`Pendência ${id} não encontrada`);
		this.name = "PendenciaNaoEncontrada";
	}
}
