import type { OrigemToque } from "@decidas/core/central";
import { RepoDrizzle } from "@decidas/core/central/drizzle";
import { criarDbNuvem } from "@decidas/core/db";
import type { Keychain, Repo } from "./plataforma.server";

/** A Central na Cloudflare (ADR 0007). Os tokens das Fontes não existem aqui. */

export const origem: OrigemToque = "nuvem";

/** Nunca demonstração: sem login configurado, recusa em vez de abrir. */
export const dadosReais = (): boolean => true;

/** O nitro guarda aqui os bindings do wrangler (nitro.config.ts). */
const bindings = () => (globalThis as unknown as { __env__: Bindings }).__env__;

interface Bindings {
	HYPERDRIVE: { connectionString: string };
}

/** Conexão não passa de uma requisição pra outra na Cloudflare: uma por pedido. */
export const abrirRepo = async (): Promise<Repo> =>
	new RepoDrizzle(criarDbNuvem(bindings().HYPERDRIVE.connectionString));

export const keychain: Keychain | null = null;
