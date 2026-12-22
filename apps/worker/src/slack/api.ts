import { log } from "../log.ts";

/*
 * Web API do Slack por fetch. Lê com GET (form), escreve com POST JSON.
 * 429 respeita o Retry-After; token revogado vira SessaoSlackInvalida.
 */

const BASE = "https://slack.com/api/";
const MAX_TENTATIVAS = 5;
const TEMPO_MAX_MS = 30_000;
/** Token inválido, revogado ou sem permissão: só trocando o token. */
export const ERROS_DE_SESSAO = new Set([
	"invalid_auth",
	"not_authed",
	"token_revoked",
	"token_expired",
	"account_inactive",
	"missing_scope",
]);

export class ErroSlack extends Error {
	codigo: string;
	constructor(metodo: string, codigo: string) {
		super(`Slack ${metodo}: ${codigo}`);
		this.name = "ErroSlack";
		this.codigo = codigo;
	}
}

export class SessaoSlackInvalida extends ErroSlack {}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class ApiSlack {
	#token: string;

	constructor(token: string) {
		this.#token = token;
	}

	async chamar<T = Record<string, unknown>>(
		metodo: string,
		params: Record<string, string | number | boolean | undefined> = {},
		/** `umaVez`: não repete depois de erro do servidor (o envio pode ter saído). */
		opcoes: { post?: boolean; umaVez?: boolean } = {},
	): Promise<T> {
		const limpos = Object.fromEntries(
			Object.entries(params)
				.filter(([, v]) => v !== undefined)
				.map(([k, v]) => [k, String(v)]),
		);
		for (let tentativa = 1; ; tentativa++) {
			const r = opcoes.post
				? await fetch(BASE + metodo, {
						method: "POST",
						headers: {
							Authorization: `Bearer ${this.#token}`,
							"Content-Type": "application/json; charset=utf-8",
						},
						body: JSON.stringify(params),
						signal: AbortSignal.timeout(TEMPO_MAX_MS),
					})
				: await fetch(`${BASE}${metodo}?${new URLSearchParams(limpos)}`, {
						headers: { Authorization: `Bearer ${this.#token}` },
						signal: AbortSignal.timeout(TEMPO_MAX_MS),
					});
			if (r.status === 429 && tentativa < MAX_TENTATIVAS) {
				const espera = Number(r.headers.get("retry-after") ?? 5) * 1000;
				log("slack.limite", { metodo, esperaMs: espera });
				await dormir(espera);
				continue;
			}
			if (r.status >= 500 && !opcoes.umaVez && tentativa < MAX_TENTATIVAS) {
				await dormir(1000 * 2 ** tentativa);
				continue;
			}
			const corpo = (await r.json().catch(() => ({}))) as {
				ok?: boolean;
				error?: string;
			};
			if (!corpo.ok) {
				const codigo = corpo.error ?? `http_${r.status}`;
				if (ERROS_DE_SESSAO.has(codigo))
					throw new SessaoSlackInvalida(metodo, codigo);
				throw new ErroSlack(metodo, codigo);
			}
			return corpo as T;
		}
	}

	/** Percorre um método paginado por cursor juntando a lista `campo`. */
	async paginar<T>(
		metodo: string,
		campo: string,
		params: Record<string, string | number | undefined>,
		max = 2000,
	): Promise<T[]> {
		const itens: T[] = [];
		let cursor: string | undefined;
		do {
			const r = await this.chamar<
				Record<string, unknown> & {
					response_metadata?: { next_cursor?: string };
				}
			>(metodo, { ...params, cursor });
			itens.push(...((r[campo] as T[] | undefined) ?? []));
			cursor = r.response_metadata?.next_cursor || undefined;
		} while (cursor && itens.length < max);
		return itens.slice(0, max);
	}
}
