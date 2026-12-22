import { describe, expect, it } from "vitest";
import { verificarTokensSlack } from "./conta.ts";

const ok = async (metodo: string) =>
	metodo === "auth.test"
		? {
				ok: true,
				team_id: "T1",
				team: "Acme",
				user_id: "U1",
				user: "voce",
				url: "https://acme-hq.slack.com/",
			}
		: { ok: true, url: "wss://x" };

describe("verificarTokensSlack", () => {
	it("devolve o workspace com o domínio", async () => {
		const e = await verificarTokensSlack("xapp-1", "xoxp-1", ok);
		expect(e).toMatchObject({
			id: "T1",
			nome: "Acme",
			dominio: "acme-hq",
			eu: "U1",
		});
	});

	it("recusa token com prefixo errado antes de chamar o Slack", async () => {
		await expect(verificarTokensSlack("xoxb-1", "xoxp-1", ok)).rejects.toThrow(
			"xapp-",
		);
		await expect(verificarTokensSlack("xapp-1", "xoxb-1", ok)).rejects.toThrow(
			"xoxp-",
		);
	});

	it("explica em português quando o Slack recusa", async () => {
		const revogado = async () => ({ ok: false, error: "token_revoked" });
		await expect(
			verificarTokensSlack("xapp-1", "xoxp-1", revogado),
		).rejects.toThrow("token revogado");
	});
});
