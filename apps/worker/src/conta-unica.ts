import type { MensagemRecebida, TipoFonte } from "@decidas/core";
import {
	abrirConta,
	type ContaConector,
	concluirLeitura,
	falharLeitura,
	informarConexao,
	type Leitura,
	leituraDevida,
	listarContas,
} from "@decidas/core/central/estado-conector";
import type { Db } from "@decidas/core/db";
import { ingerir, type ResultadoIngestao } from "./ingestao.ts";
import { log } from "./log.ts";

/*
 * Leitura das Fontes com uma conta só (Telegram e Gmail): decide se está na
 * hora, percebe login novo ou recusado e registra o resultado. Quem chama só
 * sabe se identificar e buscar mensagens.
 */

export interface FonteDeContaUnica {
	fonte: TipoFonte;
	intervaloMs: number;
	/** Segredo do login no Keychain. */
	lerLogin(): string | null;
	/** Conecta e devolve o id da conta. */
	identificar(): Promise<string>;
	buscar(
		leitura: Leitura,
	): Promise<{ mensagens: MensagemRecebida[]; cursor: string }>;
	/** Login revogado ou expirado: insistir não adianta. */
	loginRecusado(erro: unknown): boolean;
	/** Esquece a conexão e a identidade. */
	desconectar(): Promise<void>;
}

const MOTIVO_LOGIN = "O login expirou";
const MOTIVO_SEM_LOGIN = "Falta fazer o login neste Mac";

export class LeitorContaUnica {
	#f: FonteDeContaUnica;
	/** undefined: ainda não olhou o Keychain. */
	#visto: string | null | undefined;
	#recusado: string | null = null;

	constructor(f: FonteDeContaUnica) {
		this.#f = f;
	}

	/** O login atual foi recusado e ninguém refez ainda. */
	get parado(): boolean {
		return this.#recusado !== null && this.#recusado === this.#f.lerLogin();
	}

	async ciclo(db: Db, agora: Date): Promise<ResultadoIngestao | null> {
		const { fonte, intervaloMs } = this.#f;
		const login = this.#f.lerLogin();
		const loginNovo = this.#visto !== undefined && this.#visto !== login;
		const primeiraVez = this.#visto === undefined;
		const [conta] = await listarContas(db, fonte);

		if (!login) {
			if (conta)
				await informarConexao(db, conta, {
					conectada: false,
					problema: { motivo: MOTIVO_SEM_LOGIN, precisaDeVoce: true },
				});
			if (primeiraVez || loginNovo) log(`${fonte}.sem_login`);
			this.#visto = null;
			return null;
		}
		if (loginNovo) await this.#f.desconectar();
		if (this.#recusado === login && !conta?.sincronizarPedidoEm) return null;

		// Conta que ainda não existe: só dá pra saber qual é depois de conectar.
		let leitura = conta
			? leituraDevida(
					conta,
					{ intervaloMs, jaPrecisa: loginNovo, semEspera: loginNovo },
					agora,
				)
			: null;
		if (conta && !leitura) {
			// Pausada: o login novo fica pra quando retomar.
			if (!loginNovo) this.#visto = login;
			return null;
		}
		this.#visto = login;

		try {
			const contaId = await this.#f.identificar();
			let atual: ContaConector | undefined = conta;
			if (atual?.contaId !== contaId) {
				atual = await abrirConta(
					db,
					{ fonte, contaId },
					{ nome: null, unica: true },
				);
				leitura = leituraDevida(atual, { intervaloMs }, agora);
			}
			if (!leitura) return null;
			const { mensagens, cursor } = await this.#f.buscar(leitura);
			const { varredura } = leitura;
			const r = await concluirLeitura(db, leitura, { cursor }, (tx) =>
				ingerir(tx, fonte, mensagens, { imediata: varredura }),
			);
			this.#recusado = null;
			if (r && (varredura || mensagens.length > 0))
				log(varredura ? `${fonte}.varredura_inicial` : `${fonte}.ciclo`, {
					...r,
				});
			return r;
		} catch (e) {
			const erro = e instanceof Error ? e.message : String(e);
			const recusado = this.#f.loginRecusado(e);
			log(recusado ? `${fonte}.login_recusado` : `${fonte}.erro`, {
				erro: erro.slice(0, 300),
			});
			if (recusado) this.#recusado = login;
			await this.#f.desconectar();
			if (leitura)
				await falharLeitura(
					db,
					leitura,
					{ motivo: recusado ? MOTIVO_LOGIN : erro, precisaDeVoce: recusado },
					agora,
				);
			return null;
		}
	}
}
