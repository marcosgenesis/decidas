import { describe, expect, it } from "vitest";
import type { CentralVM, PendenciaVM } from "../central/tipos.ts";
import {
	botaoEnvio,
	codificarAcao,
	decodificarAcao,
	horarioSilencioso,
	mereceAlerta,
	montarCartao,
	montarResumo,
	resumoDaVez,
	ultimoResumo,
} from "./index.ts";

const ID = "6da95295-8eb4-4179-9ad8-bca9b08fea7b";
// Segunda, 21/12/2026.
const seg = (h: number, m = 0) => new Date(2026, 11, 21, h, m);

const pend = (o: Partial<PendenciaVM> = {}): PendenciaVM => ({
	id: ID,
	tipo: "pedido",
	status: "aberta",
	titulo: "Revisar <contrato> & proposta",
	trecho: "consegue revisar até sexta?",
	fonte: "telegram",
	canal: null,
	pessoa: "Ana",
	vip: false,
	prazo: null,
	criadaEm: seg(8).toISOString(),
	cobrancas: 0,
	ultimaCobranca: null,
	rascunhos: ["Vejo hoje à tarde", "Só consigo na quinta"],
	respostaSuspeita: null,
	falhaEnvio: null,
	versao: 0,
	link: null,
	podeVip: true,
	emGrupo: false,
	silenciada: false,
	chat: null,
	...o,
});

const vm = (fila: PendenciaVM[], suspeitas: PendenciaVM[] = []): CentralVM => ({
	fila,
	suspeitas,
	adiadas: 0,
	resolvidasHoje: 0,
	fontes: [],
	milagre: false,
	proximoResumo: seg(13).toISOString(),
	opcoesAdiamento: [],
	agora: seg(13).toISOString(),
	demonstracao: false,
});

describe("agenda do Resumo", () => {
	it("pega o último horário que já passou", () => {
		expect(ultimoResumo(seg(13, 5))).toEqual(seg(13));
		expect(ultimoResumo(seg(9))).toEqual(seg(9));
		// Segunda 8h → sexta 17:30.
		expect(ultimoResumo(seg(8))).toEqual(new Date(2026, 11, 18, 17, 30));
	});

	it("manda atrasado até 3h; depois disso pula", () => {
		expect(resumoDaVez(seg(11, 30))).toEqual(seg(9));
		expect(resumoDaVez(seg(12, 30))).toBeNull();
		expect(resumoDaVez(seg(8))).toBeNull();
	});
});

describe("códigos dos botões", () => {
	it("ida e volta, dentro de 64 bytes", () => {
		for (const a of [
			{ tipo: "ver", pendenciaId: ID },
			{ tipo: "feito", pendenciaId: ID },
			{ tipo: "amanha", pendenciaId: ID },
			{ tipo: "descartar", pendenciaId: ID },
			{ tipo: "responder", pendenciaId: ID, rascunho: 2 },
			{ tipo: "desfazer", acaoId: ID },
			{ tipo: "vip", pendenciaId: ID, ativo: true },
			{ tipo: "vip", pendenciaId: ID, ativo: false },
			{ tipo: "silenciar", pendenciaId: ID, ativo: true },
			{ tipo: "silenciar", pendenciaId: ID, ativo: false },
		] as const) {
			const c = codificarAcao(a);
			expect(c.length).toBeLessThanOrEqual(64);
			expect(decodificarAcao(c)).toEqual(a);
		}
		expect(decodificarAcao("x:lixo")).toBeNull();
	});
});

describe("montarResumo", () => {
	it("vazio não manda nada", () => {
		expect(montarResumo(vm([]), seg(13), seg(13))).toBeNull();
	});

	it("top 3, total, escapa HTML e um botão por linha", () => {
		const fila = [1, 2, 3, 4, 5].map((n) => pend({ id: ID, titulo: `T${n}` }));
		fila[0] = pend();
		const r = montarResumo(vm(fila, [pend()]), seg(13), seg(13));
		expect(r?.html).toContain("Resumo das 13:00</b> · 5 pendências");
		expect(r?.html).toContain("Revisar &lt;contrato&gt; &amp; proposta");
		expect(r?.html).toContain("+2 na Central");
		expect(r?.html).toContain("1 resposta sua pra confirmar");
		expect(r?.botoes).toHaveLength(3);
		expect(r?.botoes[0]?.map((b) => b.texto)).toEqual([
			"1 · Responder",
			"1 · Já fiz",
			"1 · Amanhã",
		]);
	});
});

describe("cartão e Alerta", () => {
	it("lista rascunhos e vira botões de envio", () => {
		const c = montarCartao(pend(), seg(13), { alerta: true });
		expect(c.html.startsWith("⚡ ")).toBe(true);
		expect(c.html).toContain("2. Só consigo na quinta");
		expect(c.botoes).toHaveLength(4);
		expect(c.botoes[3]?.map((b) => decodificarAcao(b.dados)?.tipo)).toEqual([
			"vip",
			"silenciar",
		]);
		expect(decodificarAcao(c.botoes[1]?.[0]?.dados ?? "")).toEqual({
			tipo: "responder",
			pendenciaId: ID,
			rascunho: 1,
		});
	});

	it("sem contato não oferece VIP; botões refletem o estado", () => {
		const c = montarCartao(pend({ podeVip: false, silenciada: true }), seg(13));
		const ultima = c.botoes.at(-1) ?? [];
		expect(ultima).toHaveLength(1);
		expect(decodificarAcao(ultima[0]?.dados ?? "")).toEqual({
			tipo: "silenciar",
			pendenciaId: ID,
			ativo: false,
		});
	});

	it("Alerta para VIP ou Prazo até hoje; silêncio de madrugada", () => {
		const agora = seg(10);
		expect(mereceAlerta(pend({ vip: true }), agora)).toBe(true);
		expect(mereceAlerta(pend({ prazo: seg(18).toISOString() }), agora)).toBe(
			true,
		);
		expect(
			mereceAlerta(
				pend({ prazo: new Date(2026, 11, 22, 9).toISOString() }),
				agora,
			),
		).toBe(false);
		expect(mereceAlerta(pend(), agora)).toBe(false);
		expect(horarioSilencioso(seg(23))).toBe(true);
		expect(horarioSilencioso(seg(7, 59))).toBe(true);
		expect(horarioSilencioso(seg(8))).toBe(false);
	});
});

describe("resposta que não saiu", () => {
	it("o botão só diz Enviada quando saiu; falha abre o cartão", () => {
		const b = (s: Parameters<typeof botaoEnvio>[0]) => botaoEnvio(s, ID, ID);
		expect(b("executada")).toMatchObject({ texto: "📤 Enviada", final: true });
		expect(b("pendente").final).toBe(false);
		expect(b("enviando").final).toBe(false);
		expect(decodificarAcao(b("executada").dados)).toBeNull();
		for (const s of ["falhou", "incerta"] as const)
			expect(decodificarAcao(b(s).dados)).toEqual({
				tipo: "ver",
				pendenciaId: ID,
			});
	});

	it("o cartão mostra o motivo e o texto", () => {
		const { html } = montarCartao(
			pend({
				falhaEnvio: { motivo: "bloqueado", incerta: false, texto: "vai <já>" },
			}),
			seg(13),
		);
		expect(html).toContain("Não consegui enviar sua resposta (bloqueado)");
		expect(html).toContain("vai &lt;já&gt;");
	});
});
