import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { Db } from "./index.ts";
import * as schema from "./schema.ts";

const MIGRATIONS = new URL("../../drizzle/", import.meta.url);

/** Só para testes: Postgres embutido, vazio, com as migrations de verdade. */
export async function criarDbTeste(): Promise<Db> {
	const pg = new PGlite();
	for (const f of readdirSync(MIGRATIONS)
		.filter((f) => f.endsWith(".sql"))
		.sort())
		await pg.exec(readFileSync(new URL(f, MIGRATIONS), "utf8"));
	return drizzle(pg, { schema }) as unknown as Db;
}
