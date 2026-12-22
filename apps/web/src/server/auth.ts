import {
	createMiddleware,
	createServerFn,
	createServerOnlyFn,
} from "@tanstack/react-start";
import { getRequestUrl } from "@tanstack/react-start/server";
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
			return process.env.DATABASE_URL
				? null
				: { email: "demo", nome: "Demonstração" };
		}
		const { data } = await supabaseServidor().auth.getUser();
		const u = data.user;
		if (!u || !emailPermitido(u.email)) return null;
		return {
			email: u.email ?? "",
			nome: (u.user_metadata?.full_name as string | undefined) ?? null,
		};
	},
);

export class NaoAutenticado extends Error {
	constructor() {
		super("Sessão expirada. Entre de novo.");
		this.name = "NaoAutenticado";
	}
}

/** Protege server functions: nada roda sem usuário autorizado. */
export const exigeLogin = createMiddleware({ type: "function" }).server(
	async ({ next }) => {
		const usuario = await usuarioAtual();
		if (!usuario) throw new NaoAutenticado();
		return next({ context: { usuario } });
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
