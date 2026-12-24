import {
	createMiddleware,
	createServerFn,
	createServerOnlyFn,
} from "@tanstack/react-start";
import { getRequestUrl } from "@tanstack/react-start/server";
import { dadosReais } from "./plataforma.server";
import {
	authConfigurada,
	emailPermitido,
	supabaseServidor,
} from "./supabase.server";

export interface Usuario {
	email: string;
	nome: string | null;
}

/**
 * Usuário logado e autorizado, ou null. Sem banco nem Supabase (modo
 * demonstração) devolve um usuário fictício; com banco e sem Supabase,
 * recusa: dado real nunca fica aberto.
 */
export const usuarioAtual = createServerOnlyFn(
	async (): Promise<Usuario | null> => {
		if (!authConfigurada()) {
			return dadosReais() ? null : { email: "demo", nome: "Demonstração" };
		}
		// getClaims confere a assinatura do token aqui mesmo (chave ES256 do
		// projeto, em cache), sem ir ao Supabase a cada pedido como o getUser.
		// Sessão revogada no Supabase só cai quando o token vence (até 1 h).
		const { data } = await supabaseServidor().auth.getClaims();
		const c = data?.claims;
		if (!c || !emailPermitido(c.email)) return null;
		return {
			email: c.email ?? "",
			nome: (c.user_metadata?.full_name as string | undefined) ?? null,
		};
	},
);

export class NaoAutenticado extends Error {
	constructor() {
		super("Sessão expirada. Entre de novo.");
		this.name = "NaoAutenticado";
	}
}

/**
 * Erro técnico (banco, rede) vai pro log e vira uma frase; os escritos pra
 * você passam direto. Nunca loga os parâmetros: eles têm texto de mensagem.
 */
function erroParaTela(e: unknown): unknown {
	if (!(e instanceof Error)) return e;
	const causa = e.cause instanceof Error ? e.cause : e;
	const codigo = (causa as { code?: unknown }).code;
	const consulta = e.message.startsWith("Failed query");
	if (!consulta && typeof codigo !== "string") return e;
	console.error(
		`[central] ${new Date().toISOString()} ${codigo ?? ""} ${causa === e && consulta ? "consulta falhou" : causa.message}`,
	);
	return new Error("Não consegui falar com o banco. Tente de novo.");
}

/** Protege server functions: nada roda sem usuário autorizado. */
export const exigeLogin = createMiddleware({ type: "function" }).server(
	async ({ next }) => {
		const usuario = await usuarioAtual();
		if (!usuario) throw new NaoAutenticado();
		try {
			return await next({ context: { usuario } });
		} catch (e) {
			throw erroParaTela(e);
		}
	},
);

export const obterSessao = createServerFn({ method: "GET" }).handler(() =>
	usuarioAtual(),
);

export const entrarComGoogle = createServerFn({ method: "POST" }).handler(
	async () => {
		const origem = getRequestUrl().origin;
		const { data, error } = await supabaseServidor().auth.signInWithOAuth({
			provider: "google",
			options: {
				redirectTo: `${origem}/auth/callback`,
				skipBrowserRedirect: true,
			},
		});
		if (error || !data.url)
			throw new Error(error?.message ?? "Falha ao iniciar o login");
		return { url: data.url };
	},
);

export const sair = createServerFn({ method: "POST" }).handler(async () => {
	if (authConfigurada()) await supabaseServidor().auth.signOut();
});
