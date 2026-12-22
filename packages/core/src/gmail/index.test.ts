import { describe, expect, it } from "vitest";
import { prefiltrar } from "../triagem/prefiltro.ts";
import {
	destinatarioResposta,
	filtrarVarreduraPorConversa,
	limparCitacao,
	type MensagemGmail,
	montarRespostaRaw,
	normalizarGmail,
	parseLista,
} from "./index.ts";

const EU = "eu@gmail.com";
const b64 = (s: string) => Buffer.from(s).toString("base64url");

const msg = (
	headers: Record<string, string>,
	corpo = "Consegue me mandar o orçamento até sexta?",
	o: Partial<MensagemGmail> = {},
): MensagemGmail => ({
	id: "m1",
	threadId: "t1",
	labelIds: ["INBOX"],
	internalDate: String(Date.UTC(2026, 11, 21, 12)),
	payload: {
		mimeType: "multipart/alternative",
		headers: Object.entries({
			From: '"Ana Souza" <Ana@Empresa.com>',
			To: EU,
			Subject: "Orçamento",
			...headers,
		}).map(([name, value]) => ({ name, value })),
		parts: [
			{ mimeType: "text/plain", body: { data: b64(corpo) } },
			{ mimeType: "text/html", body: { data: b64(`<p>${corpo}</p>`) } },
			{ mimeType: "application/pdf", filename: "a.pdf", body: {} },
		],
	},
	...o,
});

const vazio = {
	conversasComPendencia: new Set<string>(),
	conversasIgnoradas: new Set<string>(),
};

describe("normalizarGmail", () => {
	it("e-mail direto vira mensagem que passa no pré-filtro", () => {
		const m = normalizarGmail(msg({}), EU);
		expect(m).toMatchObject({
			id: "m1",
			origem: { fonte: "gmail", conversaId: "t1", mensagemId: "m1" },
			de: "Ana Souza",
			deId: "ana@empresa.com",
			doUsuario: false,
			assunto: "Orçamento",
			texto: "Consegue me mandar o orçamento até sexta?",
			emGrupo: false,
			mencionaUsuario: true,
			automatica: false,
		});
		expect(prefiltrar(m, vazio)).toEqual({ passa: true });
	});

	it("newsletter, no-reply e categoria Promoções são automáticas", () => {
		expect(
			normalizarGmail(msg({ "List-Unsubscribe": "<mailto:x>" }), EU).automatica,
		).toBe(true);
		expect(
			normalizarGmail(msg({ From: "Loja <no-reply@loja.com>" }), EU).automatica,
		).toBe(true);
		expect(
			normalizarGmail(
				msg({ From: "TestFlight <testflight_no_reply@email.apple.com>" }),
				EU,
			).automatica,
		).toBe(true);
		expect(
			normalizarGmail(
				msg({}, undefined, { labelIds: ["CATEGORY_PROMOTIONS"] }),
				EU,
			).automatica,
		).toBe(true);
	});

	it("lista de discussão sem você no To/Cc fica de fora", () => {
		const m = normalizarGmail(
			msg({ "List-Id": "<time.lista>", To: "time@lista.com" }),
			EU,
		);
		expect(prefiltrar(m, vazio)).toEqual({
			passa: false,
			motivo: "grupo-sem-mencao",
		});
	});

	it("mensagem enviada por você leva o destinatário como interlocutor", () => {
		const m = normalizarGmail(
			msg(
				{ From: EU, To: '"Ana Souza" <ana@empresa.com>' },
				"Te mando amanhã cedo",
				{ labelIds: ["SENT"] },
			),
			EU,
		);
		expect(m.doUsuario).toBe(true);
		expect(m.interlocutor).toEqual({
			id: "ana@empresa.com",
			nome: "Ana Souza",
		});
		expect(prefiltrar(m, vazio)).toEqual({ passa: true });
	});
});

describe("texto", () => {
	it("corta a citação da resposta e a assinatura", () => {
		expect(
			limparCitacao(
				"Pode ser terça.\n\n-- \nAna\n\nEm seg., 21 de dez. de 2026 às 10:00, Eu <eu@gmail.com> escreveu:\n> antes",
			),
		).toBe("Pode ser terça.");
		expect(limparCitacao("Ok!\n\nOn Mon, Dec 21, 2026 Bob wrote:\n> x")).toBe(
			"Ok!",
		);
	});

	it("lista de endereços respeita vírgula entre aspas", () => {
		expect(
			parseLista('"Souza, Ana" <ana@x.com>, bob@y.com').map((e) => e.email),
		).toEqual(["ana@x.com", "bob@y.com"]);
	});
});

describe("varredura e resposta", () => {
	it("descarta o que chegou antes da sua última resposta na conversa", () => {
		const base = normalizarGmail(msg({}), EU);
		const em = (h: number, doUsuario: boolean, conversa = "t1") => ({
			...base,
			id: `${conversa}-${h}`,
			doUsuario,
			enviadaEm: new Date(Date.UTC(2026, 11, 21, h)),
			origem: { ...base.origem, conversaId: conversa },
		});
		const r = filtrarVarreduraPorConversa([
			em(9, false),
			em(10, true),
			em(11, false),
			em(9, false, "t2"),
		]);
		expect(r.map((m) => m.id)).toEqual(["t1-10", "t1-11", "t2-9"]);
	});

	it("responde para Reply-To/From, ou para o To quando a original é sua", () => {
		expect(destinatarioResposta(msg({}), EU)).toBe("ana@empresa.com");
		expect(
			destinatarioResposta(msg({ "Reply-To": "vendas@empresa.com" }), EU),
		).toBe("vendas@empresa.com");
		expect(destinatarioResposta(msg({ From: EU, To: "bob@y.com" }), EU)).toBe(
			"bob@y.com",
		);
		expect(destinatarioResposta(msg({ From: EU, To: EU }), EU)).toBe(EU);
	});

	it("monta o raw com Re:, threading e UTF-8", () => {
		const raw = montarRespostaRaw({
			para: "ana@empresa.com",
			assunto: "Orçamento",
			inReplyTo: "<abc@mail>",
			references: "<zzz@mail> <abc@mail>",
			texto: "Mando até sexta, combinado.",
		});
		const txt = Buffer.from(raw, "base64url").toString("utf8");
		expect(txt).toContain("To: ana@empresa.com");
		expect(txt).toContain("Subject: =?UTF-8?B?");
		expect(txt).toContain("In-Reply-To: <abc@mail>");
		expect(txt).toContain("References: <zzz@mail> <abc@mail>\r\n");
		const corpo = txt.split("\r\n\r\n")[1] ?? "";
		expect(Buffer.from(corpo.replace(/\r\n/g, ""), "base64").toString()).toBe(
			"Mando até sexta, combinado.",
		);
	});
});
