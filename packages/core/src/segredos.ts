import { Entry } from "@napi-rs/keyring";

/*
 * Segredos no Keychain do macOS (serviço "decidas"). Nunca em arquivo,
 * log ou Supabase. A sessão do Telegram dá acesso total à conta.
 */

const SERVICO = "decidas";

export type NomeSegredo =
	| "telegram.api_id"
	| "telegram.api_hash"
	| "telegram.sessao"
	| "telegram.bot_token"
	| "gmail.oauth_cliente"
	| "gmail.refresh_token"
	/** JSON com os workspaces conectados (sem tokens). */
	| "slack.equipes"
	/** xoxp: lê e responde como o usuário naquele workspace. */
	| `slack.${string}.usuario`
	/** xapp: abre o Socket Mode do app daquele workspace. */
	| `slack.${string}.app`;

export function lerSegredo(nome: NomeSegredo): string | null {
	return new Entry(SERVICO, nome).getPassword();
}

export function gravarSegredo(nome: NomeSegredo, valor: string): void {
	new Entry(SERVICO, nome).setPassword(valor);
}

/** false se não existia. */
export function apagarSegredo(nome: NomeSegredo): boolean {
	try {
		return new Entry(SERVICO, nome).deletePassword();
	} catch {
		return false;
	}
}
