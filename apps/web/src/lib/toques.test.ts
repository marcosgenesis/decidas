import type { Relato, ToqueTela } from "@decidas/core/central";
import { beforeEach, expect, it, vi } from "vitest";
import { criarRegistroDeToques } from "./toques";

let guardado: string | null;
let contados: Relato[];
let semRede: boolean;
const gaveta = {
	ler: () => guardado,
	gravar: (v: string) => {
		guardado = v;
	},
};
const criar = () =>
	criarRegistroDeToques(gaveta, async (r) => {
		if (semRede) throw new TypeError("Failed to fetch");
		contados.push(...r);
	});
const toque = (id: string, em = new Date()): ToqueTela => ({
	id,
	em: em.toISOString(),
	dispositivo: "celular",
	versao: "x",
	tela: null,
});
const alvo = { tipo: "feito", pendenciaId: "p" } as const;
const quantos = () => JSON.parse(guardado ?? "[]").length;

beforeEach(() => {
	guardado = null;
	contados = [];
	semRede = false;
});

it("o que deu certo não fica guardado nem é contado", async () => {
	await criar().tocar(toque("a"), alvo, async () => "ok");
	expect(quantos()).toBe(0);
	expect(contados).toEqual([]);
});

it("sem rede guarda, repassa o erro e conta quando a rede volta", async () => {
	semRede = true;
	const r = criar();
	const falhar = () => Promise.reject(new TypeError("Failed to fetch"));
	await expect(r.tocar(toque("a"), alvo, falhar)).rejects.toThrow();
	await vi.waitFor(() => expect(quantos()).toBe(1));
	semRede = false;
	// Outra aba, depois de reabrir o site.
	await criar().relatar();
	expect(contados).toMatchObject([
		{ toque: { id: "a" }, erro: { rede: true, mensagem: "Failed to fetch" } },
	]);
	expect(quantos()).toBe(0);
});

it("recusa do servidor não conta como falta de rede", async () => {
	const recusar = () => Promise.reject(new Error("Sessão expirada"));
	await criar()
		.tocar(toque("a"), alvo, recusar)
		.catch(() => {});
	await vi.waitFor(() => expect(contados[0]?.erro.rede).toBe(false));
});

it("só conta pedido sem resposta depois de um minuto", async () => {
	const pendente = (id: string, haMs: number) => ({
		toque: toque(id, new Date(Date.now() - haMs)),
		alvo,
		erro: null,
	});
	guardado = JSON.stringify([
		pendente("velho", 90_000),
		pendente("saindo", 1_000),
	]);
	await criar().relatar();
	expect(contados.map((r) => r.toque.id)).toEqual(["velho"]);
	expect(quantos()).toBe(1);
});

it("gaveta quebrada não atrapalha a ação", async () => {
	guardado = "{não é json";
	const r = criarRegistroDeToques(
		{
			ler: gaveta.ler,
			gravar: () => {
				throw new Error("cheia");
			},
		},
		async () => {},
	);
	expect(await r.tocar(toque("a"), alvo, async () => 1)).toBe(1);
});
