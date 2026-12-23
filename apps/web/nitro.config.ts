import { defineConfig } from "nitro";

const CABECALHOS = {
	"X-Frame-Options": "DENY",
	"X-Content-Type-Options": "nosniff",
	"X-Robots-Tag": "noindex, nofollow",
	"Referrer-Policy": "same-origin",
};

/** Central fora do Mac (ADR 0007). Segredos ficam na Cloudflare, nunca aqui. */
const nuvem = defineConfig({
	preset: "cloudflare_module",
	compatibilityDate: "2026-12-17",
	output: { dir: ".output-nuvem" },
	cloudflare: {
		deployConfig: true,
		nodeCompat: true,
		wrangler: {
			name: "decidas-central",
			routes: [
				{ pattern: process.env.DECIDAS_DOMINIO ?? "", custom_domain: true },
			],
			workers_dev: false,
			preview_urls: false,
			// Perto do banco (Supabase em us-west-2): cada ação faz várias idas a ele.
			placement: { region: "aws:us-west-2" },
			hyperdrive: [
				{ binding: "HYPERDRIVE", id: process.env.DECIDAS_HYPERDRIVE_ID ?? "" },
			],
			// A URL da volta do login tem um código: não guarda log por requisição.
			observability: { enabled: true, logs: { invocation_logs: false } },
		},
	},
});

// Keychain (@napi-rs/keyring) é módulo nativo: não entra no bundle; o nitro
// copia o pacote inteiro, com o binário da plataforma, pro .output.
const mac = defineConfig({ traceDeps: ["@napi-rs/keyring*"] });

export default defineConfig({
	routeRules: { "/**": { headers: CABECALHOS } },
	...(process.env.DECIDAS_ALVO === "nuvem" ? nuvem : mac),
});
