import { afterEach, describe, expect, it } from "vitest";
import {
	BackendFalso,
	type ServidorFalso,
	subirBackendFalso,
} from "./backend-falso.ts";
import { ALFABETO, codigoValido, gerarCodigo } from "./codigo.ts";
import {
	type AbrirEntrada,
	CofreKeychain,
	CofreNaMemoria,
	SERVICO_DO_APP,
} from "./cofre.ts";
import { Ligacao } from "./ligacao.ts";

describe("código de conferência", () => {
	it("tem o formato do design, sem letras que confundem", () => {
		for (let i = 0; i < 200; i++) {
			const c = gerarCodigo();
			expect(c).toMatch(/^[A-Z2-9]{3}-[A-Z2-9]{3}$/);
			expect(c).not.toMatch(/[ILO01]/);
			expect(codigoValido(c)).toBe(true);
		}
		expect(codigoValido("R7K-Q2M")).toBe(true);
		expect(codigoValido("R7K-Q2O")).toBe(false);
	});

	it("descarta bytes do resto pra não viciar o sorteio", () => {
		// 255 cai fora do múltiplo de 31; 0 vira a primeira letra.
		const bytes = [255, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
		const c = gerarCodigo((n) => Buffer.from(bytes.slice(0, n)));
		expect(c).toBe(`${ALFABETO.slice(0, 3)}-${ALFABETO.slice(3, 6)}`);
	});
});

describe("cofre no Keychain", () => {
	it("usa o serviço do app e trata Keychain com erro como vazio", () => {
		const guardado = new Map<string, string>();
		const abertas: string[] = [];
		const abrir: AbrirEntrada = (servico, conta) => {
			abertas.push(`${servico}/${conta}`);
			const chave = `${servico}/${conta}`;
			return {
				getPassword: () => guardado.get(chave) ?? null,
				setPassword: (v) => void guardado.set(chave, v),
				deletePassword: () => guardado.delete(chave),
			};
		};
		const cofre = new CofreKeychain(abrir);
		expect(cofre.ler("credencial-do-mac")).toBeNull();
		cofre.gravar("credencial-do-mac", "valor-falso");
		expect(cofre.ler("credencial-do-mac")).toBe("valor-falso");
		expect(abertas[0]).toBe(`${SERVICO_DO_APP}/credencial-do-mac`);
		expect(cofre.apagar("credencial-do-mac")).toBe(true);
		expect(cofre.apagar("credencial-do-mac")).toBe(false);

		const quebrado = new CofreKeychain(() => {
			throw new Error("Keychain trancado");
		});
		expect(quebrado.ler("credencial-do-mac")).toBeNull();
		expect(quebrado.apagar("credencial-do-mac")).toBe(false);
	});
});

describe("ligar este Mac (backend falso)", () => {
	let servidor: ServidorFalso | null = null;
	afterEach(async () => {
		await servidor?.fechar();
		servidor = null;
	});

	it("o link leva só o id; o código fica de fora", async () => {
		const b = new BackendFalso("http://127.0.0.1:1");
		const p = await b.pedirLigacao({ nome: "Mac de Teste" });
		expect(p.urlConfirmacao).toBe(`http://127.0.0.1:1/ligar/${p.id}`);
		expect(p.urlConfirmacao).not.toContain(p.codigo);
		expect(p.urlConfirmacao).not.toContain(p.codigo.replace("-", ""));
	});

	it("fluxo inteiro pelo navegador: página mostra o código, aprovar guarda a credencial", async () => {
		servidor = await subirBackendFalso();
		const cofre = new CofreNaMemoria();
		const l = new Ligacao(servidor.backend, cofre, { intervaloMs: 20 });
		expect(l.ligado()).toBeNull();
		const pedido = await l.pedir("Mac de Teste");
		const esperando = l.aguardar(pedido);

		const pagina = await (await fetch(pedido.urlConfirmacao)).text();
		expect(pagina).toContain("Ligar o Mac de Teste?");
		expect(pagina).toContain(pedido.codigo);
		expect(pagina).toContain("Ligar este Mac");
		expect(pagina).toContain("Não fui eu");

		// Abrir a página não aprova nada.
		await new Promise((r) => setTimeout(r, 60));
		expect(l.ligado()).toBeNull();

		const formulario = pagina.match(/name="formulario" value="([^"]+)"/)?.[1];
		const r = await fetch(`${pedido.urlConfirmacao}/aprovar`, {
			method: "POST",
			body: new URLSearchParams({ formulario: formulario ?? "" }),
		});
		expect(r.status).toBe(200);
		expect(await esperando).toEqual({
			tipo: "ligado",
			conta: { nome: "Pessoa de Teste", email: "pessoa@exemplo.com" },
		});
		const ligado = l.ligado();
		expect(ligado?.credencial).toMatch(/^falsa_/);
		expect(ligado?.conta.email).toBe("pessoa@exemplo.com");

		// A credencial sai uma vez só.
		expect(await servidor.backend.consultar(pedido.id)).toEqual({
			tipo: "expirado",
		});
	});

	it("aprovar sem o formulário da página, ou de outro site, não liga", async () => {
		servidor = await subirBackendFalso();
		const p = await servidor.backend.pedirLigacao({ nome: "Mac" });
		const semFormulario = await fetch(`${p.urlConfirmacao}/aprovar`, {
			method: "POST",
			body: new URLSearchParams({ formulario: "chute" }),
		});
		expect(semFormulario.status).toBe(409);
		const deFora = await fetch(`${p.urlConfirmacao}/aprovar`, {
			method: "POST",
			headers: { origin: "https://site-malicioso.example" },
			body: new URLSearchParams({ formulario: "x" }),
		});
		expect(deFora.status).toBe(403);
		const get = await fetch(`${p.urlConfirmacao}/aprovar`);
		expect(get.status).toBe(405);
		expect(await servidor.backend.consultar(p.id)).toEqual({
			tipo: "esperando",
		});
	});

	it("'Não fui eu' recusa e nada vai pro cofre", async () => {
		const b = new BackendFalso("http://x");
		const cofre = new CofreNaMemoria();
		const l = new Ligacao(b, cofre, { intervaloMs: 10 });
		const p = await l.pedir("Mac");
		const fim = l.aguardar(p);
		const v = b.verPedido(p.id);
		expect(b.responder(p.id, v?.formulario ?? "", false)).toBe(true);
		expect(await fim).toEqual({ tipo: "recusado" });
		expect(cofre.ler("credencial-do-mac")).toBeNull();
	});

	it("pedido expira em 10 minutos", async () => {
		let agora = new Date("2026-12-24T12:00:00Z");
		const b = new BackendFalso("http://x", { agora: () => agora });
		const l = new Ligacao(b, new CofreNaMemoria(), {
			intervaloMs: 5,
			agora: () => agora,
		});
		const p = await l.pedir("Mac");
		agora = new Date(agora.getTime() + 10 * 60_000);
		expect(await l.aguardar(p)).toEqual({ tipo: "expirado" });
		expect(b.verPedido(p.id)).toBeNull();
	});

	it("cancelar para de esperar; desligar revoga e esquece", async () => {
		const b = new BackendFalso("http://x");
		const cofre = new CofreNaMemoria();
		const l = new Ligacao(b, cofre, { intervaloMs: 1_000 });
		const p = await l.pedir("Mac");
		const ctrl = new AbortController();
		const fim = l.aguardar(p, ctrl.signal);
		ctrl.abort();
		expect(await fim).toEqual({ tipo: "cancelado" });

		const p2 = await l.pedir("Mac");
		b.responder(p2.id, b.verPedido(p2.id)?.formulario ?? "", true);
		await l.aguardar(p2);
		const credencial = l.ligado()?.credencial ?? "";
		await l.desligar();
		expect(b.revogada(credencial)).toBe(true);
		expect(l.ligado()).toBeNull();
	});
});
