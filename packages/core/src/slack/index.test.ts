import { describe, expect, it } from "vitest";
import {
	type EquipeSlack,
	escaparSlack,
	filtrarVarreduraSlack,
	fioDaResposta,
	idMensagemSlack,
	interessa,
	linkSlack,
	type MensagemSlack,
	normalizarSlack,
	separarIdMensagemSlack,
	textoSlack,
} from "./index.ts";

const equipe: EquipeSlack = {
	id: "T1",
	nome: "Acme",
	dominio: "acme",
	eu: "UEU",
};
const msg = (o: Partial<MensagemSlack> = {}): MensagemSlack => ({
	canal: "C1",
	tipoCanal: "channel",
	canalNome: "produto",
	ts: "1766300000.000100",
	usuario: "UANA",
	usuarioNome: "Ana",
	texto: "oi",
	...o,
});

describe("Slack", () => {
	it("id carrega o thread só quando é diferente da mensagem", () => {
		expect(idMensagemSlack("T1", "C1", "1.1")).toBe("T1:C1:1.1");
		expect(idMensagemSlack("T1", "C1", "1.1", "1.1")).toBe("T1:C1:1.1");
		const id = idMensagemSlack("T1", "C1", "2.2", "1.1");
		expect(separarIdMensagemSlack(id)).toEqual({
			equipe: "T1",
			canal: "C1",
			ts: "2.2",
			fio: "1.1",
		});
	});

	it("resposta: no thread; em canal abre thread; em DM responde direto", () => {
		expect(fioDaResposta("C1", "2.2", "1.1")).toBe("1.1");
		expect(fioDaResposta("C1", "2.2")).toBe("2.2");
		expect(fioDaResposta("D1", "2.2")).toBeUndefined();
	});

	it("link da mensagem e do thread", () => {
		expect(linkSlack("acme", "C1", "1766300000.000100")).toBe(
			"https://acme.slack.com/archives/C1/p1766300000000100",
		);
		expect(linkSlack("acme", "C1", "2.2", "1.1")).toContain(
			"?thread_ts=1.1&cid=C1",
		);
	});

	it("mrkdwn vira texto legível e o envio escapa", () => {
		expect(
			textoSlack(
				"<@UEU> olha <#C9|geral> e <https://x.com|isso> &amp; <!here> <@UANA|ana>",
				{ UEU: "Marcos" },
			),
		).toBe("@Marcos olha #geral e isso (https://x.com) & @here @ana");
		expect(escaparSlack("a < b & c")).toBe("a &lt; b &amp; c");
	});

	it("interessa: DM sempre; canal só com menção, thread meu ou mensagem minha", () => {
		const fios = new Set(["C1:1.1"]);
		expect(interessa(msg({ tipoCanal: "im", canal: "D1" }), equipe, fios)).toBe(
			true,
		);
		expect(interessa(msg(), equipe, fios)).toBe(false);
		expect(interessa(msg({ texto: "<@UEU> pode ver?" }), equipe, fios)).toBe(
			true,
		);
		expect(interessa(msg({ fio: "1.1", ts: "2.2" }), equipe, fios)).toBe(true);
		expect(interessa(msg({ usuario: "UEU" }), equipe, fios)).toBe(true);
	});

	it("normaliza canal, DM e ignora eventos de sistema", () => {
		const canal = normalizarSlack(msg({ texto: "<@UEU> revisa?" }), equipe, {
			nomes: { UEU: "Marcos" },
		});
		expect(canal).toMatchObject({
			de: "Ana",
			deId: "T1:UANA",
			emGrupo: true,
			mencionaUsuario: true,
			assunto: "#produto · Acme",
			texto: "@Marcos revisa?",
			origem: { fonte: "slack", conversaId: "T1:C1" },
		});

		const dm = normalizarSlack(
			msg({
				canal: "D1",
				tipoCanal: "im",
				usuario: "UEU",
				interlocutor: { id: "UANA", nome: "Ana" },
			}),
			equipe,
		);
		expect(dm).toMatchObject({
			doUsuario: true,
			emGrupo: false,
			mencionaUsuario: true,
			interlocutor: { id: "T1:UANA", nome: "Ana" },
			assunto: "DM · Acme",
		});

		expect(
			normalizarSlack(msg({ subtipo: "channel_join" }), equipe),
		).toBeNull();
		expect(
			normalizarSlack(msg({ usuario: undefined, bot: true }), equipe)
				?.automatica,
		).toBe(true);
	});

	it("Varredura descarta o que veio antes da sua última resposta no thread", () => {
		const n = (o: Partial<MensagemSlack>) =>
			normalizarSlack(msg(o), equipe) as NonNullable<
				ReturnType<typeof normalizarSlack>
			>;
		const ms = [
			n({ ts: "100.0", fio: "100.0", texto: "<@UEU> 1" }),
			n({ ts: "200.0", fio: "100.0", usuario: "UEU" }),
			n({ ts: "300.0", fio: "100.0", texto: "<@UEU> 2" }),
			n({ ts: "150.0", texto: "<@UEU> outro thread" }),
		];
		expect(filtrarVarreduraSlack(ms).map((m) => m.texto)).toEqual([
			"oi",
			"@UEU 2",
			"@UEU outro thread",
		]);
	});
});
