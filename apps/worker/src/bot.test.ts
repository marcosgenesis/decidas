import { codificarAcao } from "@decidas/core/bot";
import { ATRASO_ENVIO_MS } from "@decidas/core/central";
import type { Db } from "@decidas/core/db";
import { tabelas as t } from "@decidas/core/db";
import { criarDbTeste } from "@decidas/core/db/teste";
import { eq } from "drizzle-orm";
import type { Context } from "grammy";
import type { InlineKeyboardButton } from "grammy/types";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { cicloAcoes, EnvioImpossivel } from "./acoes.ts";
import { BotDecidas } from "./bot.ts";

let db: Db;
let ids: string[];
let bot: BotDecidas;
let teclado: InlineKeyboardButton[][];

beforeAll(async () => {
	db = await criarDbTeste();
});
beforeEach(async () => {
	await db.delete(t.pendencia);
	const linhas = await db
		.insert(t.pendencia)
		.values(
			["1", "2"].map((n) => ({
				tipo: "pedido" as const,
				titulo: n,
				trecho: n,
				fonte: "slack" as const,
				conversaId: "T:C",
				mensagemId: n,
				rascunhos: ["oi"],
				criadaEm: new Date(),
			})),
		)
		.returning({ id: t.pendencia.id });
	ids = linhas.map((l) => l.id);
	bot = new BotDecidas("1:x", db);
	teclado = ids.map((id) => [
		{
			text: "Enviar",
			callback_data: codificarAcao({
				tipo: "responder",
				pendenciaId: id,
				rascunho: 0,
			}),
		},
	]);
	bot.bot.api.editMessageReplyMarkup = vi.fn(async (_c, _m, o) => {
		teclado = o?.reply_markup?.inline_keyboard ?? [];
		return true as const;
	});
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => vi.useRealTimers());

const tocar = (data: string) =>
	bot.botao({
		callbackQuery: {
			data,
			message: {
				chat: { id: 1 },
				message_id: 1,
				reply_markup: { inline_keyboard: teclado },
			},
		},
		answerCallbackQuery: async () => true,
	} as unknown as Context);

const textos = () => teclado.map((l) => l[0]?.text);

/** Avança o relógio e espera o banco responder. */
async function passar(ms: number, esperado: (string | undefined)[]) {
	vi.advanceTimersByTime(ms);
	for (let i = 0; i < 200 && textos().join() !== esperado.join(); i++)
		await new Promise((r) => setImmediate(r));
	expect(textos()).toEqual(esperado);
}

it("mostra Enviando e só depois o que aconteceu, sem mexer nas outras", async () => {
	const enviar = (id: string) =>
		codificarAcao({ tipo: "responder", pendenciaId: id, rascunho: 0 });
	await tocar(enviar(ids[0] as string));
	// Age na outra Pendência do mesmo Resumo antes de a primeira sair.
	await tocar(codificarAcao({ tipo: "feito", pendenciaId: ids[1] as string }));
	const outra = "✓ Feito · Desfazer";
	await passar(ATRASO_ENVIO_MS + 2000, ["⏳ Enviando…", outra]);

	const slack = {
		enviar: () => Promise.reject(new EnvioImpossivel("bloqueado")),
	};
	await cicloAcoes(db, { slack }, new Date(Date.now() + ATRASO_ENVIO_MS));
	// O próximo olhar é agendado depois da edição anterior.
	await new Promise((r) => setImmediate(r));
	await passar(5000, ["⚠️ Não saiu · Ver", outra]);
});

it("responde pelo botão mesmo se a triagem marcou suspeita depois", async () => {
	const id = ids[0] as string;
	await db
		.update(t.pendencia)
		.set({ status: "suspeita" })
		.where(eq(t.pendencia.id, id));
	await tocar(
		codificarAcao({ tipo: "responder", pendenciaId: id, rascunho: 0 }),
	);
	const acoes = await db.select().from(t.acao);
	expect(acoes).toMatchObject([{ status: "pendente", texto: "oi" }]);
});

it("o toque no Bot entra no Histórico, valendo ou não", async () => {
	const id = ids[0] as string;
	const feito = codificarAcao({ tipo: "feito", pendenciaId: id });
	await tocar(feito);
	await tocar(feito);
	const { acoes } = await bot.repo.carregarHistorico(new Date());
	expect(acoes.map((a) => `${a.origem}:${a.resultado}`).sort()).toEqual([
		"Bot:recusada",
		"Bot:salva",
	]);
});
