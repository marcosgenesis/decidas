import type { TipoFonte } from "../dominio.ts";
import type { Toque } from "./toque.ts";

/*
 * Tela "Pessoas e conversas": quem é VIP e quais conversas estão silenciadas.
 * Serializável (datas em ISO) porque atravessa as server functions.
 */

export interface ContatoVM {
	fonte: TipoFonte;
	identificador: string;
}

export interface PessoaVipVM {
	id: string;
	nome: string;
	contatos: ContatoVM[];
	/** Pendências abertas, adiadas ou suspeitas ligadas a ela. */
	abertas: number;
}

export interface ConversaSilenciadaVM {
	fonte: TipoFonte;
	conversaId: string;
	nome: string;
	desde: string;
}

/** Quem apareceu nas suas Pendências e ainda não é VIP. */
export interface CandidatoVipVM {
	fonte: TipoFonte;
	contatoId: string;
	nome: string;
	ultima: string;
}

export interface PessoasVM {
	vips: PessoaVipVM[];
	silenciadas: ConversaSilenciadaVM[];
	candidatos: CandidatoVipVM[];
}

export type ComandoPessoas =
	| {
			tipo: "vip_contato";
			fonte: TipoFonte;
			contatoId: string;
			nome: string;
			/** Padrão: true. */
			vip?: boolean;
	  }
	| { tipo: "vip_pessoa"; pessoaId: string; vip: boolean }
	| {
			tipo: "silenciar";
			fonte: TipoFonte;
			conversaId: string;
			nome: string;
			ativo: boolean;
	  };

export interface RepoPessoas {
	carregarPessoas(): Promise<PessoasVM>;
	/** Devolve a Pessoa afetada (para o Desfazer de "vip_contato"). */
	executarPessoas(
		cmd: ComandoPessoas,
		toque?: Toque,
	): Promise<{ pessoaId: string | null }>;
}
