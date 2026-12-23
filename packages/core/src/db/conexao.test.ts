import type { Sql } from "postgres";
import { describe, expect, it } from "vitest";
import { clienteResistente, erroDeConexao } from "./conexao.ts";

const caiu = () =>
	Object.assign(new Error("write CONNECTION_CLOSED"), {
		code: "CONNECTION_CLOSED",
	});

/** Pools falsos: os `mortos` primeiros falham antes de executar qualquer coisa. */
function cenario(mortos: number) {
	const executadas: string[] = [];
	let criados = 0;
	let relogio = 0;
	const criar = () => {
		const n = ++criados;
		const usar = (oque: string) => {
			if (n <= mortos) throw caiu();
			executadas.push(`${n}:${oque}`);
		};
		return {
			options: { parsers: {}, serializers: {} },
			unsafe: (q: string) => {
				const p = (async () => {
					usar(q);
					return [q];
				})();
				return Object.assign(p, { values: () => p.then((r) => [r]) });
			},
			begin: async (corpo: (tx: string) => unknown) => {
				usar("begin");
				return corpo("tx");
			},
			end: async () => {},
		} as unknown as Sql;
	};
	const sql = clienteResistente(criar, {
		agora: () => relogio,
		esperas: [0, 0],
	});
	return {
		sql,
		executadas,
		criados: () => criados,
		passar: (ms: number) => {
			relogio += ms;
		},
	};
}

describe("clienteResistente", () => {
	it("repete leitura e transação que nem começou", async () => {
		const a = cenario(1);
		expect(await a.sql.unsafe("select 1")).toEqual(["select 1"]);
		const b = cenario(2);
		expect(await b.sql.begin(async () => "ok")).toBe("ok");
		expect(b.executadas).toEqual(["3:begin"]);
	});

	it("nunca repete escrita solta, mas a próxima usa conexão nova", async () => {
		const { sql, executadas } = cenario(1);
		await expect(sql.unsafe("update x set y = 1")).rejects.toThrow("CLOSED");
		expect(executadas).toEqual([]);
		await sql.unsafe("update x set y = 2");
		expect(executadas).toEqual(["2:update x set y = 2"]);
	});

	it("nunca repete transação que já começou", async () => {
		const { sql } = cenario(0);
		let vezes = 0;
		const p = sql.begin(async () => {
			vezes++;
			throw caiu();
		});
		await expect(p).rejects.toThrow("CLOSED");
		expect(vezes).toBe(1);
	});

	it("não repete erro de SQL e desiste depois das tentativas", async () => {
		const { sql, criados } = cenario(0);
		await expect(
			sql.begin(async () => {
				throw new Error("chave duplicada");
			}),
		).rejects.toThrow("duplicada");
		expect(criados()).toBe(1);
		await expect(cenario(9).sql.unsafe("select 1")).rejects.toThrow("CLOSED");
	});

	it("troca as conexões antes de usar quando o relógio pula", async () => {
		const { sql, executadas, passar } = cenario(0);
		await sql.unsafe("update a");
		passar(60 * 60_000);
		await Promise.all([sql.unsafe("update b"), sql.unsafe("update c")]);
		expect(executadas).toEqual(["1:update a", "2:update b", "2:update c"]);
	});

	it("acha o erro de conexão na causa", () => {
		expect(erroDeConexao(new Error("Failed query", { cause: caiu() }))).toBe(
			true,
		);
		expect(erroDeConexao(new Error("outro"))).toBe(false);
	});
});
