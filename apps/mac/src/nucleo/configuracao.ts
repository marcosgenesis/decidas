/*
 * Configuração do app. Vem do ambiente (dev e testes) e do build.json que o
 * build-dmg.sh grava dentro do app (o app aberto pelo Finder não recebe
 * variáveis de ambiente).
 */

export interface Configuracao {
	/** Onde "Abrir o Decidas" leva. */
	centralUrl: string;
	/** Só existe o falso por enquanto (TODO: backend remoto). */
	backend: "falso";
	/** Com o backend falso, memória: nada de valor falso no Keychain. */
	cofre: "memoria" | "keychain";
	/** "real" (o worker empacotado), "falso" ou o caminho de um script. */
	worker: string;
	/** Node que roda o worker; null = o embutido no app. */
	node: string | null;
	rotuloLaunchd: string;
	/** Caminho da trava; null = o padrão em Application Support. */
	trava: string | null;
	/** Pasta pra salvar screenshots das telas (só desenvolvimento). */
	capturas: string | null;
	/** Feed de atualização; null = desligada. */
	atualizacaoUrl: string | null;
}

export interface DoBuild {
	atualizacaoUrl?: string | null;
	centralUrl?: string | null;
}

export const CENTRAL_PADRAO = "https://decidas.app/inicio";

export function lerConfiguracao(
	env: Record<string, string | undefined>,
	build: DoBuild = {},
): Configuracao {
	const backend = env.DECIDAS_MAC_BACKEND ?? "falso";
	if (backend !== "falso")
		// TODO(backend): ligar ao Decidas remoto quando a arquitetura for decidida.
		throw new Error(`backend "${backend}" ainda não existe; use "falso"`);
	const cofre = env.DECIDAS_MAC_COFRE === "keychain" ? "keychain" : "memoria";
	return {
		centralUrl: env.DECIDAS_CENTRAL_URL || build.centralUrl || CENTRAL_PADRAO,
		backend,
		cofre,
		worker: env.DECIDAS_MAC_WORKER || "real",
		node: env.DECIDAS_MAC_NODE || null,
		rotuloLaunchd: env.DECIDAS_MAC_LAUNCHD_ROTULO || "com.decidas.worker",
		trava: env.DECIDAS_MAC_TRAVA || null,
		capturas: env.DECIDAS_MAC_CAPTURAS || null,
		atualizacaoUrl: build.atualizacaoUrl || null,
	};
}
