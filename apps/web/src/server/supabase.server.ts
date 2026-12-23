import { createServerClient } from "@supabase/ssr";
import { createServerOnlyFn } from "@tanstack/react-start";
import {
	getCookies,
	getRequestUrl,
	setCookie,
} from "@tanstack/react-start/server";

/** Login exige Supabase configurado; sem ele a Central só roda em demonstração. */
export const authConfigurada = createServerOnlyFn((): boolean =>
	Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY),
);

/** Cliente Supabase por requisição, com a sessão nos cookies (fluxo PKCE). */
export const supabaseServidor = createServerOnlyFn(() => {
	const url = process.env.SUPABASE_URL;
	const chave = process.env.SUPABASE_ANON_KEY;
	if (!url || !chave)
		throw new Error("SUPABASE_URL/SUPABASE_ANON_KEY não configurados");
	return createServerClient(url, chave, {
		cookies: {
			getAll: () =>
				Object.entries(getCookies()).map(([name, value]) => ({ name, value })),
			setAll: (cookies) => {
				// Só o servidor lê a sessão: script na página não alcança o cookie.
				const secure = getRequestUrl().protocol === "https:";
				for (const c of cookies)
					setCookie(c.name, c.value, { ...c.options, httpOnly: true, secure });
			},
		},
	});
});

/** Só o e-mail da allowlist entra. Sem allowlist, ninguém entra. */
export const emailPermitido = createServerOnlyFn(
	(email: string | undefined | null): boolean => {
		const permitidos = (process.env.DECIDAS_EMAIL_PERMITIDO ?? "")
			.split(",")
			.map((e) => e.trim().toLowerCase())
			.filter(Boolean);
		return !!email && permitidos.includes(email.toLowerCase());
	},
);
