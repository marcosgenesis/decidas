import { apagarSegredo, gravarSegredo, lerSegredo } from "../segredos.ts";
import type { EquipeSlack } from "./index.ts";

/*
 * Workspaces conectados (ADR 0005). Os tokens ficam no Keychain; a lista
 * `slack.equipes` guarda só id, nome, domínio e o seu usuário em cada um.
 * Usado pela Central (painel "Conectar workspace") e pelo worker.
 */

export class ErroConexaoSlack extends Error {
	constructor(mensagem: string) {
		super(mensagem);
		this.name = "ErroConexaoSlack";
	}
}

/** Erros do Slack em português, para quem está colando os tokens. */
const MOTIVO: Record<string, string> = {
	invalid_auth: "token inválido",
	not_authed: "token vazio",
	token_revoked: "token revogado",
	token_expired: "token expirado",
	account_inactive: "conta desativada",
	not_allowed_token_type: "tipo de token errado",
	missing_scope: "falta permissão no app",
};

type ChamarSlack = (
	metodo: string,
	token: string,
	post?: boolean,
) => Promise<Record<string, unknown>>;

const chamarPorFetch: ChamarSlack = async (metodo, token, post) => {
	const res = await fetch(`https://slack.com/api/${metodo}`, {
		method: post ? "POST" : "GET",
		headers: { Authorization: `Bearer ${token}` },
		signal: AbortSignal.timeout(15_000),
	});
	if (!res.ok) throw new ErroConexaoSlack(`O Slack respondeu ${res.status}.`);
	return (await res.json()) as Record<string, unknown>;
};

export function equipesSlack(): EquipeSlack[] {
	// Keychain indisponível lança: lista vazia pareceria "todos removidos".
	const lista = lerSegredo("slack.equipes") ?? "[]";
	try {
		return JSON.parse(lista) as EquipeSlack[];
	} catch {
		return [];
	}
}

/**
 * Confere os dois tokens no Slack e devolve o workspace. Não grava nada.
 * `chamar` é injetável para teste.
 */
export async function verificarTokensSlack(
	app: string,
	usuario: string,
	chamar: ChamarSlack = chamarPorFetch,
): Promise<EquipeSlack & { usuarioNome: string }> {
	if (!app.startsWith("xapp-"))
		throw new ErroConexaoSlack("O token do app começa com xapp-.");
	if (!usuario.startsWith("xoxp-"))
		throw new ErroConexaoSlack(
			"O token do usuário começa com xoxp- (não use o xoxb-).",
		);
	const eu = await chamar("auth.test", usuario);
	if (!eu.ok)
		throw new ErroConexaoSlack(
			`O Slack recusou o token do usuário: ${MOTIVO[String(eu.error)] ?? eu.error}.`,
		);
	// Confere se o token do app abre o Socket Mode (a URL não é usada aqui).
	const socket = await chamar("apps.connections.open", app, true);
	if (!socket.ok)
		throw new ErroConexaoSlack(
			`O Slack recusou o token do app: ${MOTIVO[String(socket.error)] ?? socket.error}. Ele precisa do escopo connections:write.`,
		);
	return {
		id: String(eu.team_id),
		nome: String(eu.team),
		dominio: new URL(String(eu.url)).hostname.replace(/\.slack\.com$/, ""),
		eu: String(eu.user_id),
		usuarioNome: String(eu.user),
	};
}

/** Grava (ou troca) os tokens do workspace. O worker pega na próxima volta. */
export function salvarEquipeSlack(
	equipe: EquipeSlack,
	tokens: { app: string; usuario: string },
): void {
	gravarSegredo(`slack.${equipe.id}.usuario`, tokens.usuario);
	gravarSegredo(`slack.${equipe.id}.app`, tokens.app);
	const { id, nome, dominio, eu } = equipe;
	gravarSegredo(
		"slack.equipes",
		JSON.stringify([
			...equipesSlack().filter((e) => e.id !== id),
			{ id, nome, dominio, eu },
		]),
	);
}

/** Apaga os tokens e tira da lista. As Pendências continuam. */
export function removerEquipeSlack(id: string): void {
	gravarSegredo(
		"slack.equipes",
		JSON.stringify(equipesSlack().filter((e) => e.id !== id)),
	);
	apagarSegredo(`slack.${id}.usuario`);
	apagarSegredo(`slack.${id}.app`);
}
