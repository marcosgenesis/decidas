import { describe, expect, it } from "vitest";
import type { MensagemRecebida } from "../dominio.ts";
import { type ContextoPrefiltro, prefiltrar } from "./prefiltro.ts";

const base: MensagemRecebida = {
	id: "m",
	origem: { fonte: "telegram", conversaId: "c1", mensagemId: "m" },
	de: "Ana",
	doUsuario: false,
	enviadaEm: new Date(),
	texto: "Consegue me mandar o relatório?",
	emGrupo: false,
	mencionaUsuario: false,
	automatica: false,
};
const ctx: ContextoPrefiltro = {
	conversasComPendencia: new Set(),
	conversasIgnoradas: new Set(),
};
const m = (o: Partial<MensagemRecebida>): MensagemRecebida => ({
	...base,
	...o,
});

describe("prefiltrar", () => {
	it("passa conversa privada", () =>
		expect(prefiltrar(base, ctx).passa).toBe(true));

	it("barra grupo sem menção e passa grupo com menção", () => {
		expect(prefiltrar(m({ emGrupo: true }), ctx)).toEqual({
			passa: false,
			motivo: "grupo-sem-mencao",
		});
		expect(
			prefiltrar(m({ emGrupo: true, mencionaUsuario: true }), ctx).passa,
		).toBe(true);
	});

	it("barra automáticas, vazias e ignoradas", () => {
		expect(prefiltrar(m({ automatica: true }), ctx).passa).toBe(false);
		expect(prefiltrar(m({ texto: "  " }), ctx).passa).toBe(false);
		const ign = { ...ctx, conversasIgnoradas: new Set(["telegram:c1"]) };
		expect(prefiltrar(base, ign)).toEqual({ passa: false, motivo: "ignorada" });
	});

	it("mensagem do usuário só passa com compromisso ou em conversa com Pendência aberta", () => {
		const eu = (texto: string) => m({ doUsuario: true, de: "usuário", texto });
		expect(prefiltrar(eu("kkkkk boa"), ctx).passa).toBe(false);
		expect(prefiltrar(eu("amanhã te mando o link do curso"), ctx).passa).toBe(
			true,
		);
		expect(prefiltrar(eu("pode deixar"), ctx).passa).toBe(true);
		const comPend = { ...ctx, conversasComPendencia: new Set(["telegram:c1"]) };
		expect(prefiltrar(eu("vou ver isso amanhã cedo"), comPend).passa).toBe(
			true,
		);
		expect(prefiltrar(eu("ok"), comPend).passa).toBe(true);
	});
});
