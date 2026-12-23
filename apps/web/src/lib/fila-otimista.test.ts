import type { CentralVM, PendenciaVM } from "@decidas/core/central";
import { describe, expect, it } from "vitest";
import { criarFilaOtimista, projetar } from "./fila-otimista";

const p = (id: string) => ({ id, titulo: id }) as PendenciaVM;
const central = (agora: string, fila: string[], x: Partial<CentralVM> = {}) =>
	({
		agora,
		fila: fila.map(p),
		suspeitas: [],
		adiadas: 0,
		resolvidasHoje: 0,
		...x,
	}) as unknown as CentralVM;
const ids = (ps: PendenciaVM[]) => ps.map((x) => x.id);

function pendente<T>() {
	let resolver!: (v: T) => void;
	let recusar!: (e: Error) => void;
	const promessa = new Promise<T>((a, b) => {
		resolver = a;
		recusar = b;
	});
	return { promessa, resolver, recusar };
}

describe("projetar", () => {
	it("tira da fila e conta uma vez só", () => {
		const m = new Map([
			["a", { p: p("a"), destino: "resolvida" as const, em: "10" }],
		]);
		const antes = projetar(central("05", ["a", "b"]), m);
		expect(ids(antes.fila)).toEqual(["b"]);
		expect(antes.resolvidasHoje).toBe(1);
		const depois = projetar(central("11", ["b"], { resolvidasHoje: 1 }), m);
		expect(depois.resolvidasHoje).toBe(1);
	});

	it("depois de confirmada, a Pendência que voltou pra fila aparece", () => {
		const m = new Map([
			["a", { p: p("a"), destino: "resolvida" as const, em: "10" }],
		]);
		expect(ids(projetar(central("20", ["a"]), m).fila)).toEqual(["a"]);
	});

	it("Desfazer devolve na hora e desconta", () => {
		const m = new Map([
			[
				"a",
				{ p: p("a"), destino: "fila" as const, antes: "resolvida" as const },
			],
		]);
		const r = projetar(central("11", ["b"], { resolvidasHoje: 1 }), m);
		expect(ids(r.fila)).toEqual(["b", "a"]);
		expect(r.resolvidasHoje).toBe(0);
		// A Central ainda nem tinha contado: não desconta.
		expect(projetar(central("05", ["a", "b"]), m).resolvidasHoje).toBe(0);
	});
});

describe("criarFilaOtimista", () => {
	it("carga que começou antes da segunda ação não a traz de volta", async () => {
		const carga = pendente<CentralVM>();
		let cargas = 0;
		const f = criarFilaOtimista(() => {
			cargas++;
			return cargas === 1
				? carga.promessa
				: Promise.resolve(central("40", ["c"]));
		});
		const tela = () => {
			const { central: c, mudancas } = f.ler();
			return ids(projetar(c ?? central("00", ["a", "b", "c"]), mudancas).fila);
		};
		await f.aplicar({ p: p("a"), destino: "resolvida" }, async () => ({
			em: "10",
		}));
		const b = pendente<{ em: string }>();
		const acaoB = f.aplicar(
			{ p: p("b"), destino: "resolvida" },
			() => b.promessa,
		);
		expect(tela()).toEqual(["c"]);
		b.resolver({ em: "30" });
		await acaoB;
		carga.resolver(central("20", ["b", "c"])); // ainda tinha o "b"
		await new Promise((r) => setTimeout(r));
		expect(tela()).toEqual(["c"]);
	});

	it("várias ações juntas recarregam uma vez, e a que falhou volta", async () => {
		let cargas = 0;
		const f = criarFilaOtimista(async () => {
			cargas++;
			throw new Error("sem rede");
		});
		const a = pendente<{ em: string }>();
		const b = pendente<{ em: string }>();
		const pa = f.aplicar({ p: p("a"), destino: "resolvida" }, () => a.promessa);
		const pb = f.aplicar({ p: p("b"), destino: "adiada" }, () => b.promessa);
		expect(f.salvando()).toBe(true);
		a.recusar(new Error("não salvou"));
		await expect(pa).rejects.toThrow("não salvou");
		expect(cargas).toBe(0);
		b.resolver({ em: "10" });
		await pb;
		await new Promise((r) => setTimeout(r));
		expect(cargas).toBe(1);
		const r = projetar(central("00", ["a", "b"]), f.ler().mudancas);
		expect(ids(r.fila)).toEqual(["a"]);
	});
});
