import { log } from "../log.ts";
import { ApiSlack, ErroSlack } from "./api.ts";

/*
 * Socket Mode sem dependência: apps.connections.open devolve uma URL wss;
 * cada envelope é confirmado (ack) na hora e o evento segue pro conector.
 * Cai e volta sozinho, com espera crescente.
 */

export interface EventoSlack {
	type: string;
	subtype?: string;
	channel?: string;
	channel_type?: string;
	user?: string;
	bot_id?: string;
	text?: string;
	ts?: string;
	thread_ts?: string;
}

interface Envelope {
	type: string;
	envelope_id?: string;
	reason?: string;
	payload?: { team_id?: string; event?: EventoSlack };
}

const ESPERA_MAX_MS = 60_000;

export class SocketSlack {
	#api: ApiSlack;
	#nome: string;
	#aoEvento: (e: EventoSlack) => void;
	#ws: WebSocket | null = null;
	#parado = false;
	#tentativas = 0;
	/** Último momento em que a conexão estava de pé (pra recuperar o que perdeu). */
	conectadoDesde: Date | null = null;
	caiuEm: Date | null = null;
	/** Por que não conecta (ex.: token do app revogado). */
	erro: string | null = null;

	constructor(
		tokenApp: string,
		nome: string,
		aoEvento: (e: EventoSlack) => void,
	) {
		this.#api = new ApiSlack(tokenApp);
		this.#nome = nome;
		this.#aoEvento = aoEvento;
	}

	async iniciar() {
		this.#parado = false;
		await this.#conectar();
	}

	parar() {
		this.#parado = true;
		this.#ws?.close();
	}

	async #conectar() {
		if (this.#parado) return;
		let url: string;
		try {
			({ url } = await this.#api.chamar<{ url: string }>(
				"apps.connections.open",
				{},
				{ post: true },
			));
		} catch (e) {
			this.erro = e instanceof ErroSlack ? e.codigo : String(e).slice(0, 200);
			log("slack.socket_erro", {
				equipe: this.#nome,
				erro: String(e).slice(0, 200),
			});
			return this.#reconectar();
		}
		const ws = new WebSocket(url);
		this.#ws = ws;
		ws.addEventListener("message", (m) => {
			let env: Envelope;
			try {
				env = JSON.parse(String(m.data)) as Envelope;
			} catch {
				return;
			}
			if (env.envelope_id)
				ws.send(JSON.stringify({ envelope_id: env.envelope_id }));
			if (env.type === "hello") {
				this.#tentativas = 0;
				this.conectadoDesde = new Date();
				this.erro = null;
				log("slack.socket_conectado", { equipe: this.#nome });
			} else if (env.type === "disconnect") {
				// O Slack avisa antes de trocar de servidor: abre outra conexão.
				ws.close();
			} else if (env.type === "events_api" && env.payload?.event) {
				try {
					this.#aoEvento(env.payload.event);
				} catch (e) {
					log("slack.evento_erro", { erro: String(e).slice(0, 200) });
				}
			}
		});
		ws.addEventListener("close", () => {
			if (this.#ws !== ws) return;
			this.#ws = null;
			this.caiuEm = new Date();
			this.conectadoDesde = null;
			void this.#reconectar();
		});
		ws.addEventListener("error", () => ws.close());
	}

	async #reconectar() {
		if (this.#parado) return;
		const espera = Math.min(ESPERA_MAX_MS, 1000 * 2 ** this.#tentativas++);
		await new Promise((r) => setTimeout(r, espera));
		await this.#conectar();
	}
}
