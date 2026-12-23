import type {
	OrigemToque,
	RepoCentral,
	RepoConectores,
	RepoHistorico,
	RepoMilagre,
	RepoPessoas,
} from "@decidas/core/central";
import type { NomeSegredo } from "@decidas/core/segredos";

/*
 * Onde a Central roda. Esta é a do Mac; o build da Cloudflare troca este
 * arquivo por plataforma-nuvem.server.ts (ver vite.config.ts).
 */

export type Repo = RepoCentral &
	RepoPessoas &
	RepoConectores &
	RepoHistorico &
	RepoMilagre;

export const origem: OrigemToque = "mac";

export interface Keychain {
	ler(nome: NomeSegredo): Promise<string | null>;
	slack(): Promise<typeof import("@decidas/core/slack/conta")>;
}

/** false: demonstração em memória, sem login. */
export const dadosReais = (): boolean => Boolean(process.env.DATABASE_URL);

let repo: Promise<Repo> | undefined;

/** Sem DATABASE_URL, dados de demonstração (somem ao reiniciar o servidor). */
export function abrirRepo(): Promise<Repo> {
	repo ??= (async () => {
		if (dadosReais()) {
			const [{ criarDb }, { RepoDrizzle }] = await Promise.all([
				import("@decidas/core/db"),
				import("@decidas/core/central/drizzle"),
			]);
			return new RepoDrizzle(criarDb());
		}
		const { RepoMemoria, historicoDemo, pendenciasDemo } = await import(
			"@decidas/core/central"
		);
		const agora = new Date();
		return new RepoMemoria(pendenciasDemo(agora), true, historicoDemo(agora));
	})();
	return repo;
}

export const keychain: Keychain | null = {
	ler: async (nome) =>
		(await import("@decidas/core/segredos")).lerSegredo(nome),
	slack: () => import("@decidas/core/slack/conta"),
};
