import type { Sql } from "postgres";

/*
 * Cliente Postgres que sobrevive ao Mac dormir. Dormindo, as conexões abertas
 * morrem sem avisar, e cada uma só descobre isso no próximo uso: sem este
 * módulo, os primeiros cliques depois de acordar se perdem um a um.
 *
 * - Dormiu (o relógio pulou): troca todas as conexões antes de usar.
 * - Caiu mesmo assim: troca e repete, mas só o que com certeza não gravou
 *   nada (SELECT, ou transação que nem começou). O resto sobe o erro.
 */

const TIQUE_MS = 5_000;
const SALTO_MS = 20_000;
const ESPERAS_MS = [0, 500, 2_000];

const CODIGOS_DE_CONEXAO = new Set([
	"CONNECTION_CLOSED",
	"CONNECTION_ENDED",
	"CONNECTION_DESTROYED",
	"CONNECT_TIMEOUT",
	"ECONNRESET",
	"ECONNREFUSED",
	"EPIPE",
	"ETIMEDOUT",
	"ENOTFOUND",
	"EAI_AGAIN",
	"ENETDOWN",
	"ENETUNREACH",
	"EHOSTUNREACH",
	"EADDRNOTAVAIL",
]);

/** O erro (ou a causa dele) é de conexão, não do SQL? */
export function erroDeConexao(e: unknown): boolean {
	for (let x = e; x instanceof Error; x = x.cause) {
		const { code } = x as { code?: unknown };
		if (typeof code === "string" && CODIGOS_DE_CONEXAO.has(code)) return true;
	}
	return false;
}

/**
 * Na Cloudflare quem mantém as conexões é o Hyperdrive, que só funciona bem
 * com prepared statements; o drizzle pede sem, então isto liga em tudo.
 */
export function sempreComPrepare<T extends Sql>(sql: T): T {
	const { unsafe, begin } = sql as unknown as {
		unsafe: (q: string, p?: unknown[], o?: object) => unknown;
		begin?: (...a: unknown[]) => unknown;
	};
	return Object.assign(sql, {
		unsafe: (q: string, p: unknown[] = [], o?: object) =>
			unsafe(q, p, { ...o, prepare: true }),
		...(begin && {
			begin: (...args: unknown[]) => {
				const corpo = args.pop() as (tx: Sql) => unknown;
				return begin(...args, (tx: Sql) => corpo(sempreComPrepare(tx)));
			},
		}),
	});
}

/**
 * Abre já todas as conexões do cliente. Cada conexão nova com o Supabase leva
 * mais de 1 s (TLS + login, longe daqui); sem isto, esse tempo cai no primeiro
 * clique depois de iniciar ou de o Mac acordar.
 */
function aquecer(sql: Sql) {
	const n = Number(sql.options.max) || 1;
	for (let i = 0; i < n; i++) sql.unsafe("select 1").catch(() => {});
}

export function clienteResistente(
	criar: () => Sql,
	{
		agora = Date.now,
		esperas = ESPERAS_MS,
		/** Abrir as conexões antes de precisar delas (ver aquecer). */
		aquecido = false,
	} = {},
): Sql {
	let atual = criar();
	if (aquecido) aquecer(atual);
	let ultimoTique = agora();

	function trocar(usado: Sql) {
		if (usado !== atual) return; // outra consulta já trocou
		atual = criar();
		if (aquecido) aquecer(atual);
		// O drizzle ajusta os conversores de tipo no cliente que recebeu.
		Object.assign(atual.options.parsers, usado.options.parsers);
		Object.assign(atual.options.serializers, usado.options.serializers);
		usado.end({ timeout: 5 }).catch(() => {});
	}

	function conferirSono() {
		const t = agora();
		if (t - ultimoTique > SALTO_MS) trocar(atual);
		ultimoTique = t;
	}
	setInterval(conferirSono, TIQUE_MS).unref();

	async function tentar<T>(
		rodar: (sql: Sql) => PromiseLike<T>,
		podeRepetir: () => boolean,
	): Promise<T> {
		conferirSono();
		for (let i = 0; ; i++) {
			const sql = atual;
			try {
				return await rodar(sql);
			} catch (e) {
				if (!erroDeConexao(e)) throw e;
				trocar(sql);
				const espera = esperas[i];
				if (espera === undefined || !podeRepetir()) throw e;
				await new Promise((r) => setTimeout(r, espera));
			}
		}
	}

	// Só o que o drizzle usa do cliente: options, unsafe (e .values()) e begin.
	const cliente = {
		options: atual.options,
		unsafe(query: string, params?: never[], opcoes?: object) {
			let valores = false;
			const leitura = /^\s*select\b/i.test(query);
			const resultado = Promise.resolve().then(() =>
				tentar<unknown>(
					(sql) => {
						const q = sql.unsafe(query, params, opcoes);
						return valores ? q.values() : q;
					},
					() => leitura,
				),
			);
			return Object.assign(resultado, {
				values() {
					valores = true;
					return resultado;
				},
			});
		},
		begin(...args: unknown[]) {
			const corpo = args.pop() as (tx: unknown) => unknown;
			let comecou = false;
			return tentar<unknown>(
				(sql) =>
					(sql.begin as (...a: unknown[]) => Promise<unknown>)(
						...args,
						(tx: unknown) => {
							comecou = true;
							return corpo(tx);
						},
					),
				() => !comecou,
			);
		},
		end: (o?: { timeout?: number }) => atual.end(o),
	};
	return cliente as unknown as Sql;
}
