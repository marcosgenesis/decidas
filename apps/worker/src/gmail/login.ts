/*
 * Conecta o Gmail (OAuth de app Desktop com PKCE e redirect em loopback).
 * Abre a URL impressa no navegador, aceite o acesso; o refresh token vai
 * direto para o Keychain (gmail.refresh_token).
 *
 * Uso: pnpm --filter @decidas/worker gmail:login
 */
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { log } from "../log.ts";
import { gravarSegredo } from "../segredos.ts";
import {
	ApiGmail,
	ESCOPOS_GMAIL,
	lerClienteOAuth,
	trocarCodigo,
} from "./api.ts";

const PORTA = Number(process.env.DECIDAS_LOGIN_PORTA ?? 47814);
const REDIRECT = `http://127.0.0.1:${PORTA}/callback`;
const cliente = lerClienteOAuth();
const verificador = randomBytes(48).toString("base64url");
const estado = randomBytes(16).toString("hex");

const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
url.search = new URLSearchParams({
	client_id: cliente.client_id,
	redirect_uri: REDIRECT,
	response_type: "code",
	scope: ESCOPOS_GMAIL.join(" "),
	access_type: "offline",
	prompt: "consent",
	code_challenge: createHash("sha256").update(verificador).digest("base64url"),
	code_challenge_method: "S256",
	state: estado,
}).toString();

const pagina = (titulo: string, texto: string) =>
	`<!doctype html><meta charset="utf-8"><title>Decidas</title><body style="font:15px system-ui;display:grid;place-items:center;min-height:90vh"><div style="text-align:center"><h2>${titulo}</h2><p>${texto}</p></div>`;

const servidor = createServer(async (req, res) => {
	const u = new URL(req.url ?? "/", REDIRECT);
	if (u.pathname === "/") {
		res.writeHead(302, { Location: url.toString() }).end();
		return;
	}
	if (u.pathname !== "/callback") return void res.writeHead(404).end();
	const codigo = u.searchParams.get("code");
	if (u.searchParams.get("state") !== estado || !codigo) {
		res
			.writeHead(400, { "Content-Type": "text/html; charset=utf-8" })
			.end(
				pagina(
					"Não deu certo",
					u.searchParams.get("error") ?? "resposta inválida",
				),
			);
		log("gmail.login.falhou", { erro: u.searchParams.get("error") });
		return;
	}
	try {
		const t = await trocarCodigo(cliente, codigo, verificador, REDIRECT);
		if (!t.refresh_token) throw new Error("Google não devolveu refresh token");
		gravarSegredo("gmail.refresh_token", t.refresh_token);
		const perfil = await new ApiGmail().chamar<{ emailAddress: string }>(
			"/profile",
		);
		res
			.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
			.end(
				pagina(
					"Gmail conectado",
					`Conta ${perfil.emailAddress}. Pode fechar esta aba.`,
				),
			);
		log("gmail.login.ok", {});
		setTimeout(() => process.exit(0), 500);
	} catch (e) {
		res
			.writeHead(500, { "Content-Type": "text/html; charset=utf-8" })
			.end(pagina("Não deu certo", (e as Error).message));
		log("gmail.login.falhou", { erro: (e as Error).message });
	}
});

servidor.listen(PORTA, "127.0.0.1", () =>
	log("gmail.login.abra", { url: `http://127.0.0.1:${PORTA}/` }),
);
setTimeout(() => process.exit(2), 15 * 60_000);
