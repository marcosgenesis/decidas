import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { donoDaTrava, pegarTrava } from "./trava.ts";

let pasta: string;
let caminho: string;
beforeEach(() => {
	pasta = mkdtempSync(join(tmpdir(), "trava-"));
	caminho = join(pasta, "sub", "worker.pid");
});
afterEach(() => rmSync(pasta, { recursive: true, force: true }));

const vivos = (...pids: number[]) => ({
	vivo: (p: number) => pids.includes(p),
});

describe("trava do worker", () => {
	it("o segundo worker não pega enquanto o primeiro está vivo", () => {
		const a = pegarTrava(caminho, { pid: 100, ...vivos(100, 200) });
		const b = pegarTrava(caminho, { pid: 200, ...vivos(100, 200) });
		expect(a.ok).toBe(true);
		expect(b).toEqual({ ok: false, pid: 100 });
	});

	it("depois de soltar, outro worker pega", () => {
		const a = pegarTrava(caminho, { pid: 100, ...vivos(100, 200) });
		if (!a.ok) throw new Error("devia pegar");
		a.trava.soltar();
		const b = pegarTrava(caminho, { pid: 200, ...vivos(100, 200) });
		expect(b.ok).toBe(true);
		expect(readFileSync(caminho, "utf8").trim()).toBe("200");
	});

	it("dono que morreu sem soltar não segura a trava", () => {
		writeFileSync(join(pasta, "worker.pid"), "100\n");
		const b = pegarTrava(join(pasta, "worker.pid"), {
			pid: 200,
			...vivos(200),
		});
		expect(b.ok).toBe(true);
	});

	it("soltar não apaga a trava de outro", () => {
		const a = pegarTrava(caminho, { pid: 100, ...vivos(200) });
		if (!a.ok) throw new Error("devia pegar");
		// 100 morreu e 200 assumiu.
		const b = pegarTrava(caminho, { pid: 200, ...vivos(200) });
		expect(b.ok).toBe(true);
		a.trava.soltar();
		expect(readFileSync(caminho, "utf8").trim()).toBe("200");
	});

	it("donoDaTrava mostra só dono vivo", () => {
		pegarTrava(caminho, { pid: process.pid });
		expect(donoDaTrava(caminho)).toBe(process.pid);
		writeFileSync(caminho, "999999999\n");
		expect(donoDaTrava(caminho)).toBeNull();
	});
});
