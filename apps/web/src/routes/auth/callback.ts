import { createFileRoute } from "@tanstack/react-router";
import { emailPermitido, supabaseServidor } from "#/server/supabase.server";

const voltar = (origem: string, caminho: string) =>
	new Response(null, {
		status: 302,
		headers: { Location: new URL(caminho, origem).toString() },
	});

/** Volta do Google via Supabase: troca o código pela sessão e confere a allowlist. */
export const Route = createFileRoute("/auth/callback")({
	server: {
		handlers: {
			GET: async ({ request }) => {
				const url = new URL(request.url);
				const codigo = url.searchParams.get("code");
				if (!codigo) return voltar(url.origin, "/entrar?erro=sem-codigo");
				const sb = supabaseServidor();
				const { data, error } = await sb.auth.exchangeCodeForSession(codigo);
				if (error) return voltar(url.origin, "/entrar?erro=falhou");
				if (!emailPermitido(data.user?.email)) {
					await sb.auth.signOut();
					return voltar(url.origin, "/entrar?erro=nao-autorizado");
				}
				return voltar(url.origin, "/inicio");
			},
		},
	},
});
