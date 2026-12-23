import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, loadEnv, type Plugin } from "vite";

/** `cloudflare:sockets` (usado pelo postgres) só existe dentro da Cloudflare. */
const modulosDaCloudflare: Plugin = {
	name: "decidas:cloudflare",
	enforce: "pre",
	resolveId: (id) =>
		id.startsWith("cloudflare:") ? { id, external: true } : null,
};

/** Commit do que está sendo montado; "+" quando há mudança sem commit. */
function versaoDoSite(): string {
	const git = (...args: string[]) =>
		execFileSync("git", args, { encoding: "utf8" }).trim();
	try {
		const mudou = git("status", "--porcelain", "--untracked-files=no");
		return git("rev-parse", "--short=7", "HEAD") + (mudou ? "+" : "");
	} catch {
		return "desconhecida";
	}
}

export default defineConfig(({ mode }) => {
	// O .env fica na raiz do monorepo e é compartilhado com o worker.
	Object.assign(process.env, loadEnv(mode, "../..", ""));
	const nuvem = process.env.DECIDAS_ALVO === "nuvem";
	return {
		define: { __VERSAO_SITE__: JSON.stringify(versaoDoSite()) },
		resolve: {
			tsconfigPaths: true,
			alias: nuvem
				? [
						{
							find: /^\.\/plataforma\.server$/,
							replacement: fileURLToPath(
								new URL(
									"./src/server/plataforma-nuvem.server.ts",
									import.meta.url,
								),
							),
						},
					]
				: [],
		},
		// Só localhost até existir login (fase 1.3); com DATABASE_URL a Central
		// mostra dados reais. DECIDAS_HOST=0.0.0.0 abre para a rede.
		server: { host: process.env.DECIDAS_HOST ?? "127.0.0.1", port: 3000 },
		// Keychain é módulo nativo: fica fora do bundle (ver nitro.config.ts).
		ssr: { external: ["@napi-rs/keyring"] },
		optimizeDeps: { exclude: ["@napi-rs/keyring"] },
		plugins: [
			nuvem && modulosDaCloudflare,
			nitro(),
			tailwindcss(),
			tanstackStart(),
			viteReact(),
		],
	};
});
