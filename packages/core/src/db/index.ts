import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { clienteResistente, sempreComPrepare } from "./conexao.ts";
import * as schema from "./schema.ts";

export { erroDeConexao } from "./conexao.ts";
export * as tabelas from "./schema.ts";

/** Conexão servidor-a-servidor com o Postgres do Supabase (ignora RLS). */
export function criarDb(url = process.env.DATABASE_URL) {
	if (!url) throw new Error("DATABASE_URL não configurada (veja .env.example)");
	const cliente = clienteResistente(
		() =>
			postgres(url, {
				prepare: false,
				max: 5,
				connect_timeout: 10,
				// Reabrir custa mais de 1 s; o padrão recicla cada conexão a cada
				// 30–60 min. Conexão morta é trocada pelo clienteResistente.
				max_lifetime: null,
				ssl: "require",
			}),
		{ aquecido: true },
	);
	return drizzle(cliente, { schema });
}

/** Na Cloudflare: um cliente por requisição, atrás do Hyperdrive. */
export function criarDbNuvem(url: string): Db {
	const cliente = postgres(url, { max: 5, fetch_types: false });
	return drizzle(sempreComPrepare(cliente), { schema });
}

export type Db = ReturnType<typeof criarDb>;
