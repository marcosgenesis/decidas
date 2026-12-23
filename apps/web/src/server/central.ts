import { FONTES, temVariasContas } from "@decidas/core";
import {
	type ConectoresVM,
	TIPOS_TOQUE,
	type Toque,
	type ToqueTela,
} from "@decidas/core/central";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { VERSAO_SITE } from "#/lib/versao";
import { exigeLogin } from "./auth";
import { abrirRepo, dadosReais, keychain, origem } from "./plataforma.server";

/*
 * Server functions da Central. De onde vêm os dados, e o que só existe no
 * Mac, fica em plataforma.server.ts (Mac) e plataforma-nuvem.server.ts.
 */

const SO_NO_MAC = "Isso só dá pra fazer na Central aberta no Mac.";

const id = z.string().min(1).max(64);

const curto = z.string().max(300);

const toqueSchema = z.object({
	id: z.uuid(),
	em: z.iso.datetime(),
	dispositivo: z.enum(["computador", "celular"]).nullable(),
	versao: curto.nullable(),
	tela: z
		.object({
			status: z.enum(["aberta", "adiada", "suspeita", "feita", "descartada"]),
			versao: z.int(),
			em: z.iso.datetime(),
		})
		.nullable(),
});

/**
 * O toque vai junto do pedido. Se vier errado ou não vier (aba aberta desde uma
 * versão antiga), a ação vale do mesmo jeito.
 */
const comToque = z.object({
	toque: toqueSchema.optional().catch(undefined),
});

const doServidor = () => ({ origem, versaoServidor: VERSAO_SITE });

function receber(t: ToqueTela | undefined): Toque {
	const recebidoEm = new Date();
	const vazio: ToqueTela = {
		id: crypto.randomUUID(),
		em: recebidoEm.toISOString(),
		dispositivo: null,
		versao: null,
		tela: null,
	};
	return { ...(t ?? vazio), ...doServidor(), recebidoEm };
}

const comandoSchema = z.discriminatedUnion("tipo", [
	z.object({
		tipo: z.literal("responder"),
		pendenciaId: id,
		texto: z.string().trim().min(1).max(4000),
	}),
	z.object({
		tipo: z.literal("adiar"),
		pendenciaId: id,
		ate: z.iso.datetime(),
	}),
	z.object({ tipo: z.literal("feito"), pendenciaId: id }),
	z.object({ tipo: z.literal("descartar"), pendenciaId: id }),
	z.object({ tipo: z.literal("confirmar_resolucao"), pendenciaId: id }),
	z.object({ tipo: z.literal("reabrir"), pendenciaId: id }),
]);

export const carregarCentral = createServerFn({ method: "GET" })
	.middleware([exigeLogin])
	.handler(async () => (await abrirRepo()).carregar(new Date()));

export const agir = createServerFn({ method: "POST" })
	.middleware([exigeLogin])
	.validator(comandoSchema.and(comToque))
	.handler(async ({ data: { toque, ...cmd } }) => {
		const t = receber(toque);
		const r = await (await abrirRepo()).executar(cmd, t.recebidoEm, t);
		return { ...r, em: new Date().toISOString() };
	});

export const preferir = createServerFn({ method: "POST" })
	.middleware([exigeLogin])
	.validator(
		z
			.object({
				tipo: z.enum(["vip", "silenciar"]),
				pendenciaId: id,
				ativo: z.boolean(),
			})
			.and(comToque),
	)
	.handler(async ({ data: { toque, ...pref } }) =>
		(await abrirRepo()).preferir(pref, receber(toque)),
	);

export const desfazer = createServerFn({ method: "POST" })
	.middleware([exigeLogin])
	.validator(z.object({ acaoId: id }).and(comToque))
	.handler(async ({ data }) => {
		const t = receber(data.toque);
		await (await abrirRepo()).desfazer(data.acaoId, t.recebidoEm, t);
		return { em: new Date().toISOString() };
	});

export const carregarPessoas = createServerFn({ method: "GET" })
	.middleware([exigeLogin])
	.handler(async () => (await abrirRepo()).carregarPessoas());

const fonte = z.enum(FONTES);
const texto = z.string().trim().min(1).max(300);

export const agirPessoas = createServerFn({ method: "POST" })
	.middleware([exigeLogin])
	.validator(
		z
			.discriminatedUnion("tipo", [
				z.object({
					tipo: z.literal("vip_contato"),
					fonte,
					contatoId: texto,
					nome: texto,
					vip: z.boolean().optional(),
				}),
				z.object({
					tipo: z.literal("vip_pessoa"),
					pessoaId: id,
					vip: z.boolean(),
				}),
				z.object({
					tipo: z.literal("silenciar"),
					fonte,
					conversaId: texto,
					nome: texto,
					ativo: z.boolean(),
				}),
			])
			.and(comToque),
	)
	.handler(async ({ data: { toque, ...cmd } }) =>
		(await abrirRepo()).executarPessoas(cmd, receber(toque)),
	);

export const carregarConectores = createServerFn({ method: "GET" })
	.middleware([exigeLogin])
	.handler(async (): Promise<ConectoresVM> => {
		const vm = await (await abrirRepo()).carregarConectores(new Date());
		if (vm.demonstracao)
			return { ...vm, noMac: true, bot: { configurado: true } };
		// Fora do Mac não dá pra saber do Bot; a tela não mostra o estado dele.
		const configurado = !!(await keychain?.ler("telegram.bot_token"));
		return { ...vm, noMac: !!keychain, bot: { configurado } };
	});

const contaId = z.string().trim().min(1).max(64);

export const agirConectores = createServerFn({ method: "POST" })
	.middleware([exigeLogin])
	.validator(
		z
			.discriminatedUnion("tipo", [
				z.object({
					tipo: z.literal("sincronizar"),
					fonte,
					contaId: contaId.optional(),
				}),
				z.object({
					tipo: z.literal("pausar"),
					fonte,
					contaId: contaId.optional(),
					pausado: z.boolean(),
				}),
				z.object({ tipo: z.literal("remover_conta"), fonte, contaId }),
			])
			.and(comToque),
	)
	.handler(async ({ data: { toque, ...data } }) => {
		const t = receber(toque);
		const repo = await abrirRepo();
		if (data.tipo === "remover_conta" && dadosReais()) {
			if (!temVariasContas(data.fonte)) throw new Error("Só workspaces");
			// O login do Linear é do Milagre: não há token pra apagar.
			if (data.fonte === "slack") {
				if (!keychain) throw new Error(SO_NO_MAC);
				const { removerEquipeSlack } = await keychain.slack();
				removerEquipeSlack(data.contaId);
			}
		}
		await repo.executarConector(data, t.recebidoEm, t);
	});

/** Quem fala com o Milagre é o worker, no Mac; daqui só sai o pedido. */
export const agirMilagre = createServerFn({ method: "POST" })
	.middleware([exigeLogin])
	.validator(
		z
			.discriminatedUnion("tipo", [
				z.object({ tipo: z.literal("ligar"), ligado: z.boolean() }),
				z.object({ tipo: z.literal("ler_workspace"), id: contaId }),
				z.object({ tipo: z.literal("abrir_chat"), pendenciaId: id }),
			])
			.and(comToque),
	)
	.handler(async ({ data: { toque, ...cmd } }) => {
		const t = receber(toque);
		await (await abrirRepo()).executarMilagre(cmd, t.recebidoEm, t);
	});

export const carregarHistorico = createServerFn({ method: "GET" })
	.middleware([exigeLogin])
	.handler(async () => (await abrirRepo()).carregarHistorico(new Date()));

const relatoSchema = z.object({
	toque: toqueSchema,
	alvo: z.object({
		tipo: z.enum(TIPOS_TOQUE),
		pendenciaId: id.nullish(),
		acaoId: id.nullish(),
		fonte: fonte.nullish(),
		nome: curto.nullish(),
		texto: z.string().max(4000).nullish(),
	}),
	erro: z.object({
		mensagem: curto,
		em: z.iso.datetime(),
		rede: z.boolean(),
	}),
});

/**
 * O navegador conta os cliques que deram erro na tela (`lib/toques.ts`). Um
 * relato estragado é descartado, pra não prender os outros na fila.
 */
export const relatarToques = createServerFn({ method: "POST" })
	.middleware([exigeLogin])
	.validator(z.array(relatoSchema.nullable().catch(null)).max(50))
	.handler(async ({ data }) =>
		(await abrirRepo()).relatar(
			data.filter((r) => r !== null),
			doServidor(),
		),
	);

/** Tokens do Slack: validados no Slack e gravados só no Keychain deste Mac. */
export const conectarSlack = createServerFn({ method: "POST" })
	.middleware([exigeLogin])
	.validator(
		z.object({
			app: z.string().trim().min(10).max(300),
			usuario: z.string().trim().min(10).max(300),
		}),
	)
	.handler(async ({ data }) => {
		if (!keychain) return { ok: false as const, erro: SO_NO_MAC };
		const repo = await abrirRepo();
		const agora = new Date();
		const { ErroConexaoSlack, verificarTokensSlack, salvarEquipeSlack } =
			await keychain.slack();
		try {
			if (!dadosReais()) {
				// Demonstração: confere só os prefixos e inventa o workspace.
				if (!data.app.startsWith("xapp-") || !data.usuario.startsWith("xoxp-"))
					throw new ErroConexaoSlack("Os tokens começam com xapp- e xoxp-.");
				await repo.executarConector(
					{
						tipo: "registrar_conta",
						fonte: "slack",
						contaId: "T0DEMO3",
						nome: "Workspace de teste",
						detalhe: "teste",
					},
					agora,
				);
				return { ok: true as const, nome: "Workspace de teste" };
			}
			const equipe = await verificarTokensSlack(data.app, data.usuario);
			salvarEquipeSlack(equipe, data);
			await repo.executarConector(
				{
					tipo: "registrar_conta",
					fonte: "slack",
					contaId: equipe.id,
					nome: equipe.nome,
					detalhe: equipe.dominio,
				},
				agora,
			);
			return { ok: true as const, nome: equipe.nome };
		} catch (e) {
			// Erro esperado (token errado) volta como dado; nunca ecoa o token.
			if (e instanceof ErroConexaoSlack)
				return { ok: false as const, erro: e.message };
			throw new Error("Não consegui falar com o Slack. Tente de novo.");
		}
	});

/** Manda uma mensagem de teste pelo Bot pra você. */
export const testarBot = createServerFn({ method: "POST" })
	.middleware([exigeLogin])
	.handler(async () => {
		if (!dadosReais()) return;
		if (!keychain) throw new Error(SO_NO_MAC);
		const repo = await abrirRepo();
		const token = await keychain.ler("telegram.bot_token");
		const dono = await repo.idTelegram();
		if (!token || !dono) throw new Error("O Bot ainda não está configurado.");
		const res = await fetch(
			`https://api.telegram.org/bot${token}/sendMessage`,
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					chat_id: dono,
					text: "Teste da Central: tudo certo por aqui. ✓",
				}),
				signal: AbortSignal.timeout(10_000),
			},
		);
		if (!res.ok)
			throw new Error(
				res.status === 403
					? "O Bot não consegue te escrever. Mande /start pra ele no Telegram."
					: `O Telegram respondeu ${res.status}.`,
			);
	});
