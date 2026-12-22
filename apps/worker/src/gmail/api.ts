import { lerSegredo } from "../segredos.ts";

/*
 * OAuth (app "Desktop", PKCE) e chamadas à Gmail API por fetch, sem SDK.
 * Cliente e refresh token ficam no Keychain (gmail.oauth_cliente,
 * gmail.refresh_token); o access token só em memória.
 */

export const ESCOPOS_GMAIL = [
	"https://www.googleapis.com/auth/gmail.readonly",
	"https://www.googleapis.com/auth/gmail.send",
];
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";

export interface ClienteOAuth {
	client_id: string;
	client_secret: string;
}

/** Refresh token revogado/expirado: só um novo login resolve. */
export class SessaoGmailInvalida extends Error {}

export class ErroGmail extends Error {
	status: number;
	/** Recusado por limite de uso: passa sozinho. */
	limite: boolean;
	constructor(status: number, mensagem: string, limite = false) {
		super(mensagem);
		this.status = status;
		this.limite = limite;
	}
}

export function lerClienteOAuth(): ClienteOAuth {
	const bruto = lerSegredo("gmail.oauth_cliente");
	if (!bruto)
		throw new SessaoGmailInvalida("cliente OAuth ausente no Keychain");
	return JSON.parse(bruto) as ClienteOAuth;
}

export async function trocarCodigo(
	cliente: ClienteOAuth,
	codigo: string,
	verificador: string,
	redirect: string,
): Promise<{ refresh_token?: string; access_token: string }> {
	const r = await fetch(TOKEN_URL, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			client_id: cliente.client_id,
			client_secret: cliente.client_secret,
			code: codigo,
			code_verifier: verificador,
			grant_type: "authorization_code",
			redirect_uri: redirect,
		}),
	});
	const j = (await r.json()) as Record<string, string>;
	if (!r.ok) throw new Error(`token: ${j.error ?? r.status}`);
	return j as { refresh_token?: string; access_token: string };
}

export class ApiGmail {
	#acesso: { token: string; expira: number } | null = null;

	async #token(): Promise<string> {
		if (this.#acesso && this.#acesso.expira > Date.now() + 60_000)
			return this.#acesso.token;
		const refresh = lerSegredo("gmail.refresh_token");
		if (!refresh) throw new SessaoGmailInvalida("sem refresh token");
		const c = lerClienteOAuth();
		const r = await fetch(TOKEN_URL, {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({
				client_id: c.client_id,
				client_secret: c.client_secret,
				refresh_token: refresh,
				grant_type: "refresh_token",
			}),
		});
		const j = (await r.json()) as Record<string, string | number>;
		if (!r.ok) {
			if (j.error === "invalid_grant")
				throw new SessaoGmailInvalida("acesso ao Gmail revogado ou expirado");
			throw new ErroGmail(r.status, `refresh: ${String(j.error ?? r.status)}`);
		}
		this.#acesso = {
			token: String(j.access_token),
			expira: Date.now() + Number(j.expires_in ?? 3600) * 1000,
		};
		return this.#acesso.token;
	}

	async chamar<T>(
		caminho: string,
		init: { method?: string; corpo?: unknown } = {},
	): Promise<T> {
		for (let tentativa = 0; ; tentativa++) {
			const r = await fetch(`${API}${caminho}`, {
				method: init.method ?? "GET",
				headers: {
					Authorization: `Bearer ${await this.#token()}`,
					...(init.corpo ? { "Content-Type": "application/json" } : {}),
				},
				...(init.corpo ? { body: JSON.stringify(init.corpo) } : {}),
				signal: AbortSignal.timeout(30_000),
			});
			if (r.ok) return (await r.json()) as T;
			const j = (await r.json().catch(() => ({}))) as {
				error?: { message?: string };
			};
			const mensagem = j.error?.message ?? `HTTP ${r.status}`;
			// Limite por minuto da API: espera e tenta de novo (até ~1 min).
			const limite =
				r.status === 429 ||
				(r.status === 403 && /quota|rate limit/i.test(mensagem));
			if (limite && tentativa < 6) {
				await new Promise((ok) => setTimeout(ok, 1000 * 2 ** tentativa));
				continue;
			}
			throw new ErroGmail(r.status, mensagem, limite);
		}
	}
}
