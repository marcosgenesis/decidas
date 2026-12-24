import type { Cofre } from "./cofre.ts";

/*
 * Ligar este Mac a uma conta do Decidas.
 *
 * 1. O app pede ao backend um pedido de ligação e recebe um id, um código de
 *    conferência e a URL da página de confirmação.
 * 2. O app mostra o código e abre o navegador na URL, que leva só o id.
 * 3. No navegador, já logada, a pessoa compara o código e toca "Ligar este
 *    Mac" (ou "Não fui eu").
 * 4. O app consulta o pedido até ele ser aprovado, recusado ou expirar.
 *    Aprovado, recebe uma credencial só deste Mac e guarda no cofre.
 *
 * Requisitos para o backend de verdade (TODO, ver docs/APP-DO-MAC.md):
 * - Credencial por Mac, revogável na Central, sem dar acesso a outros Macs.
 * - Pedido e código vivem pouco (10 min) e servem uma vez só.
 * - A aprovação só vale com a sessão da conta no navegador; o link sozinho
 *   não aprova nada.
 */

export interface Conta {
	nome: string;
	email: string;
}

export interface PedidoDeLigacao {
	id: string;
	codigo: string;
	expiraEm: Date;
	urlConfirmacao: string;
}

export type SituacaoDoPedido =
	| { tipo: "esperando" }
	| { tipo: "aprovado"; credencial: string; conta: Conta }
	| { tipo: "recusado" }
	| { tipo: "expirado" };

export interface BackendDeLigacao {
	pedirLigacao(mac: { nome: string }): Promise<PedidoDeLigacao>;
	consultar(pedidoId: string): Promise<SituacaoDoPedido>;
	/** Desliga este Mac da conta. */
	revogar(credencial: string): Promise<void>;
}

export interface MacLigado {
	credencial: string;
	conta: Conta;
	ligadoEm: string;
}

export type FimDaLigacao =
	| { tipo: "ligado"; conta: Conta }
	| { tipo: "recusado" }
	| { tipo: "expirado" }
	| { tipo: "cancelado" };

export class Ligacao {
	#backend: BackendDeLigacao;
	#cofre: Cofre;
	#intervaloMs: number;
	#agora: () => Date;

	constructor(
		backend: BackendDeLigacao,
		cofre: Cofre,
		{ intervaloMs = 1_500, agora = () => new Date() } = {},
	) {
		this.#backend = backend;
		this.#cofre = cofre;
		this.#intervaloMs = intervaloMs;
		this.#agora = agora;
	}

	/** O que está no cofre; null se este Mac ainda não foi ligado. */
	ligado(): MacLigado | null {
		const bruto = this.#cofre.ler("credencial-do-mac");
		if (!bruto) return null;
		try {
			const m = JSON.parse(bruto) as Partial<MacLigado>;
			if (
				typeof m.credencial !== "string" ||
				typeof m.conta?.email !== "string" ||
				typeof m.conta?.nome !== "string"
			)
				return null;
			return m as MacLigado;
		} catch {
			return null;
		}
	}

	pedir(nomeDoMac: string): Promise<PedidoDeLigacao> {
		return this.#backend.pedirLigacao({ nome: nomeDoMac });
	}

	/** Espera a resposta do navegador; aprovado, guarda a credencial. */
	async aguardar(
		pedido: PedidoDeLigacao,
		sinal?: AbortSignal,
	): Promise<FimDaLigacao> {
		for (;;) {
			if (sinal?.aborted) return { tipo: "cancelado" };
			if (this.#agora() >= pedido.expiraEm) return { tipo: "expirado" };
			const s = await this.#backend.consultar(pedido.id);
			if (s.tipo === "aprovado") {
				const m: MacLigado = {
					credencial: s.credencial,
					conta: s.conta,
					ligadoEm: this.#agora().toISOString(),
				};
				this.#cofre.gravar("credencial-do-mac", JSON.stringify(m));
				return { tipo: "ligado", conta: s.conta };
			}
			if (s.tipo !== "esperando") return s;
			await esperar(this.#intervaloMs, sinal);
		}
	}

	/** Revoga no backend (se der) e esquece neste Mac. */
	async desligar(): Promise<void> {
		const m = this.ligado();
		if (m) await this.#backend.revogar(m.credencial).catch(() => {});
		this.#cofre.apagar("credencial-do-mac");
	}
}

function esperar(ms: number, sinal?: AbortSignal) {
	return new Promise<void>((r) => {
		const t = setTimeout(r, ms);
		sinal?.addEventListener(
			"abort",
			() => {
				clearTimeout(t);
				r();
			},
			{ once: true },
		);
	});
}
