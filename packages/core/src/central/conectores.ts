import type { TipoFonte } from "../dominio.ts";
import type { MilagreVM } from "./milagre-tipos.ts";
import type { Toque } from "./toque.ts";

/*
 * Tela "Conectores": de onde o Decidas lê e por onde avisa. A Central só
 * pede (pausar, sincronizar); quem lê é o worker. Datas em ISO.
 */

/** Uma conta dentro de um Conector que tem várias (workspace do Slack ou do Linear). */
export interface ContaConectorVM {
	id: string;
	nome: string;
	/** Ex.: domínio do workspace. */
	detalhe: string | null;
	conectada: boolean;
	erro: string | null;
	sincronizadaEm: string | null;
	pausada: boolean;
	/** "Sincronizar agora" pedido e ainda não atendido. */
	sincronizando: boolean;
	pendencias7d: number;
}

export interface ConectorVM {
	fonte: TipoFonte;
	/** false: nunca foi conectado neste Mac. */
	conectado: boolean;
	/** E-mail, @ ou null quando não dá pra mostrar. */
	conta: string | null;
	erro: string | null;
	sincronizadoEm: string | null;
	pausado: boolean;
	sincronizando: boolean;
	pendencias7d: number;
	/** Só no Slack e no Linear. */
	contas: ContaConectorVM[];
}

export interface ConectoresVM {
	conectores: ConectorVM[];
	bot: { configurado: boolean };
	milagre: MilagreVM;
	/** Só no Mac dá pra mexer nos tokens (Keychain) e testar o Bot. */
	noMac: boolean;
	agora: string;
	demonstracao: boolean;
}

export type ComandoConector =
	| { tipo: "sincronizar"; fonte: TipoFonte; contaId?: string }
	| { tipo: "pausar"; fonte: TipoFonte; contaId?: string; pausado: boolean }
	/** Só tira a linha; quem apaga os tokens é o chamador. */
	| { tipo: "remover_conta"; fonte: TipoFonte; contaId: string }
	/** Conta recém-conectada, antes do worker pegar. */
	| {
			tipo: "registrar_conta";
			fonte: TipoFonte;
			contaId: string;
			nome: string;
			detalhe: string | null;
	  };

export interface RepoConectores {
	carregarConectores(agora: Date): Promise<Omit<ConectoresVM, "bot" | "noMac">>;
	executarConector(
		cmd: ComandoConector,
		agora: Date,
		toque?: Toque,
	): Promise<void>;
	/** Id da sua conta no Telegram: é com ela que o Bot conversa. */
	idTelegram(): Promise<string | null>;
}

/** No Telegram a conta é o id numérico: não serve pra mostrar. */
export const contaVisivel = (fonte: TipoFonte, conta: string | null) =>
	!conta || (fonte === "telegram" && /^\d+$/.test(conta)) ? null : conta;
