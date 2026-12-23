import type { StatusPendencia, TipoFonte } from "../dominio.ts";
import type { ComandoConector } from "./conectores.ts";
import type { ComandoMilagre } from "./milagre-tipos.ts";
import type { ComandoPessoas } from "./pessoas.ts";
import type { Comando, Preferencia } from "./tipos.ts";

/*
 * Toque: cada vez que você aciona algo na Central ou no Bot, com o que estava
 * na tela. Existe mesmo quando o pedido foi recusado ou nem chegou ao servidor;
 * é disso que sai o Histórico de ações (`historico.ts`).
 */

export type TipoToque =
	| Comando["tipo"]
	| "desfazer"
	| "vip"
	| "tirar_vip"
	| "silenciar"
	| "reativar"
	| "sincronizar"
	| "pausar"
	| "retomar"
	| "remover_conta"
	| "ligar_milagre"
	| "desligar_milagre"
	| "ler_workspace"
	| "abrir_chat";

export const TIPOS_TOQUE = [
	"responder",
	"adiar",
	"feito",
	"descartar",
	"confirmar_resolucao",
	"reabrir",
	"desfazer",
	"vip",
	"tirar_vip",
	"silenciar",
	"reativar",
	"sincronizar",
	"pausar",
	"retomar",
	"remover_conta",
	"ligar_milagre",
	"desligar_milagre",
	"ler_workspace",
	"abrir_chat",
] as const satisfies readonly TipoToque[];

/** Estado de uma Pendência num instante: o da tela ou o do banco. */
export interface Retrato {
	status: StatusPendencia;
	versao: number;
}

/** O que a tela sabe na hora do clique. */
export interface ToqueTela {
	id: string;
	/** Relógio do aparelho, em ISO. */
	em: string;
	dispositivo: "computador" | "celular" | null;
	/** Versão do site aberta na aba, que pode ser mais velha que a publicada. */
	versao: string | null;
	/** A Pendência como estava na tela, e quando essa Central foi montada. */
	tela: (Retrato & { em: string }) | null;
}

export type OrigemToque = "mac" | "nuvem" | "bot";

export interface Toque extends ToqueTela {
	origem: OrigemToque;
	versaoServidor: string | null;
	recebidoEm: Date;
}

/** Em que você tocou. */
export interface AlvoToque {
	tipo: TipoToque;
	pendenciaId?: string | null;
	acaoId?: string | null;
	fonte?: TipoFonte | null;
	/** Pessoa, conversa ou conta, quando não há Pendência. */
	nome?: string | null;
	/** Só fica no toque se não virou ação; senão está na ação. */
	texto?: string | null;
}

/** Clique que deu erro na tela, contado depois pelo navegador. */
export interface Relato {
	toque: ToqueTela;
	alvo: AlvoToque;
	erro: { mensagem: string; em: string; rede: boolean };
}

/** O que mostrar no Histórico de cada comando. A tela e o servidor usam o mesmo. */
export const alvoDoComando = (c: Comando): AlvoToque => ({
	tipo: c.tipo,
	pendenciaId: c.pendenciaId,
	texto: c.tipo === "responder" ? c.texto : null,
});

const tipoVip = (vip: boolean) => (vip ? "vip" : "tirar_vip");
const tipoSilencio = (ativo: boolean) => (ativo ? "silenciar" : "reativar");

export const alvoDaPreferencia = (p: Preferencia): AlvoToque => ({
	tipo: p.tipo === "vip" ? tipoVip(p.ativo) : tipoSilencio(p.ativo),
	pendenciaId: p.pendenciaId,
});

export function alvoDePessoas(c: ComandoPessoas): AlvoToque {
	switch (c.tipo) {
		case "vip_contato":
			return { tipo: tipoVip(c.vip ?? true), fonte: c.fonte, nome: c.nome };
		case "vip_pessoa":
			return { tipo: tipoVip(c.vip) };
		case "silenciar":
			return { tipo: tipoSilencio(c.ativo), fonte: c.fonte, nome: c.nome };
	}
}

export function alvoDoConector(
	c: Exclude<ComandoConector, { tipo: "registrar_conta" }>,
): AlvoToque {
	const tipo =
		c.tipo === "pausar" ? (c.pausado ? "pausar" : "retomar") : c.tipo;
	return { tipo, fonte: c.fonte };
}

export function alvoDoMilagre(c: ComandoMilagre): AlvoToque {
	switch (c.tipo) {
		case "ligar":
			return {
				tipo: c.ligado ? "ligar_milagre" : "desligar_milagre",
				nome: "Milagre",
			};
		case "ler_workspace":
			return { tipo: "ler_workspace", fonte: "linear" };
		case "abrir_chat":
			return { tipo: "abrir_chat", pendenciaId: c.pendenciaId };
	}
}
