import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.ts";

export * as tabelas from "./schema.ts";

/** Conexão servidor-a-servidor com o Postgres do Supabase (ignora RLS). */
export function criarDb(url = process.env.DATABASE_URL) {
	if (!url) throw new Error("DATABASE_URL não configurada (veja .env.example)");
	const cliente = postgres(url, { prepare: false, max: 5 });
	return drizzle(cliente, { schema });
}

export type Db = ReturnType<typeof criarDb>;
