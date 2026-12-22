import { describe, expect, it } from "vitest";
import { prefiltrar } from "../triagem/prefiltro.ts";
import {
	type ChatTg,
	filtrarVarredura,
	lerCursorTg,
	linkTelegram,
	type MensagemTg,
	normalizarTg,
} from "./index.ts";

const dm: ChatTg = { id: "111", tipo: "usuario", titulo: "Ana", bot: false };
const grupo: ChatTg = {
	id: "-100222",
	tipo: "grupo",
	titulo: "Time",
	bot: false,
};

const msg = (o: Partial<MensagemTg> = {}): MensagemTg => ({
	id: 10,
	data: new Date("2026-12-20T12:00:00Z"),
	texto: "consegue revisar o contrato até sexta?",
	saida: false,
	mencionado: false,
	remetenteId: "111",
	remetenteNome: "Ana Souza",
	remetenteBot: false,
	...o,
});

const vazio = {
	conversasComPendencia: new Set<string>(),
	conversasIgnoradas: new Set<string>(),
};

describe("normalizarTg", () => {
	it("DM de outra pessoa passa no pré-filtro com id prefixado pelo chat", () => {
		const m = normalizarTg(dm, msg());
		expect(m).toMatchObject({
			id: "111:10",
			origem: { fonte: "telegram", conversaId: "111", mensagemId: "111:10" },
			de: "Ana Souza",
			deId: "111",
			emGrupo: false,
			mencionaUsuario: true,
		});
		expect(m && prefiltrar(m, vazio)).toEqual({ passa: true });
	});

	it("grupo só passa quando menciona o usuário", () => {
		const sem = normalizarTg(grupo, msg({ remetenteId: "333" }));
		const com = normalizarTg(grupo, msg({ mencionado: true }));
		expect(sem?.assunto).toBe("Time");
		expect(sem && prefiltrar(sem, vazio)).toEqual({
			passa: false,
			motivo: "grupo-sem-mencao",
		});
		expect(com && prefiltrar(com, vazio)).toEqual({ passa: true });
	});

	it("canal é ignorado e bot conta como automática", () => {
		expect(normalizarTg({ ...grupo, tipo: "canal" }, msg())).toBeNull();
		const doBot = normalizarTg({ ...dm, bot: true }, msg());
		expect(doBot?.automatica).toBe(true);
	});

	it("mensagem do usuário não leva deId", () => {
		const m = normalizarTg(dm, msg({ saida: true, remetenteId: "999" }));
		expect(m?.doUsuario).toBe(true);
		expect(m?.de).toBe("usuário");
		expect(m?.interlocutor).toEqual({ id: "111", nome: "Ana" });
		expect(m && "deId" in m).toBe(false);
	});
});

describe("filtrarVarredura", () => {
	it("descarta o que os outros mandaram antes da sua última resposta", () => {
		const ms = [
			msg({ id: 1 }),
			msg({ id: 2, saida: true }),
			msg({ id: 3 }),
			msg({ id: 4, saida: true }),
			msg({ id: 5 }),
		];
		expect(filtrarVarredura(ms).map((m) => m.id)).toEqual([2, 4, 5]);
	});

	it("sem resposta sua, mantém tudo", () => {
		expect(filtrarVarredura([msg({ id: 1 }), msg({ id: 2 })])).toHaveLength(2);
	});
});

describe("linkTelegram e cursor", () => {
	it("monta o link certo por tipo de chat", () => {
		expect(linkTelegram("111", "111:10")).toBe(
			"tg://openmessage?user_id=111&message_id=10",
		);
		expect(linkTelegram("-100222", "-100222:7")).toBe(
			"tg://privatepost?channel=222&post=7",
		);
		expect(linkTelegram("-333", "-333:5")).toBe(
			"tg://openmessage?chat_id=333&message_id=5",
		);
	});

	it("cursor inválido vira vazio", () => {
		expect(lerCursorTg(null)).toEqual({});
		expect(lerCursorTg("lixo")).toEqual({});
		expect(lerCursorTg('{"1":5,"2":"x"}')).toEqual({ "1": 5 });
	});
});
