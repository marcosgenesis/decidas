import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
	// O .env fica na raiz do monorepo e é compartilhado com o worker.
	Object.assign(process.env, loadEnv(mode, "../..", ""));
	return {
		resolve: { tsconfigPaths: true },
		// Só localhost até existir login (fase 1.3); com DATABASE_URL a Central
		// mostra dados reais. DECIDAS_HOST=0.0.0.0 abre para a rede.
		server: { host: process.env.DECIDAS_HOST ?? "127.0.0.1", port: 3000 },
		// Keychain é módulo nativo: fica fora do bundle (ver nitro.config.ts).
		ssr: { external: ["@napi-rs/keyring"] },
		plugins: [nitro(), tailwindcss(), tanstackStart(), viteReact()],
	};
});
