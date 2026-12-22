import { FONTES } from "@decidas/core";
import type {
	ConectoresVM,
	RepoCentral,
	RepoConectores,
	RepoPessoas,
} from "@decidas/core/central";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigeLogin } from "./auth";

/*
 * Server functions da Central. Sem DATABASE_URL, roda com dados de
 * demonstração em memória (somem ao reiniciar o servidor).
 */

type Repo = RepoCentral & RepoPessoas & RepoConectores;
let repo: Promise<Repo> | undefined;

function obterRepo(): Promise<Repo> {
	repo ??= (async () => {
		if (process.env.DATABASE_URL) {
			const [{ criarDb }, { RepoDrizzle }] = await Promise.all([
				import("@decidas/core/db"),
				import("@decidas/core/central/drizzle"),
			]);
			return new RepoDrizzle(criarDb());
		}
		const { RepoMemoria, pendenciasDemo } = await import(
			"@decidas/core/central"
		);
		return new RepoMemoria(pendenciasDemo(new Date()));
	})();
	return repo;
}

const id = z.string().min(1).max(64);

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
	.handler(async () => (await obterRepo()).carregar(new Date()));

export const agir = createServerFn({ method: "POST" })
	.middleware([exigeLogin])
	.validator(comandoSchema)
	.handler(async ({ data }) => (await obterRepo()).executar(data, new Date()));

export const preferir = createServerFn({ method: "POST" })
	.middleware([exigeLogin])
	.validator(
		z.object({
			tipo: z.enum(["vip", "silenciar"]),
			pendenciaId: id,
			ativo: z.boolean(),
		}),
	)
	.handler(async ({ data }) => (await obterRepo()).preferir(data));

export const desfazer = createServerFn({ method: "POST" })
	.middleware([exigeLogin])
	.validator(z.object({ acaoId: id }))
	.handler(async ({ data }) =>
		(await obterRepo()).desfazer(data.acaoId, new Date()),
	);

export const carregarPessoas = createServerFn({ method: "GET" })
	.middleware([exigeLogin])
	.handler(async () => (await obterRepo()).carregarPessoas());

const fonte = z.enum(FONTES);
const texto = z.string().trim().min(1).max(300);

export const agirPessoas = createServerFn({ method: "POST" })
	.middleware([exigeLogin])
	.validator(
		z.discriminatedUnion("tipo", [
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
		]),
	)
	.handler(async ({ data }) => (await obterRepo()).executarPessoas(data));

export const carregarConectores = createServerFn({ method: "GET" })
	.middleware([exigeLogin])
	.handler(async (): Promise<ConectoresVM> => {
		const vm = await (await obterRepo()).carregarConectores(new Date());
		if (vm.demonstracao) return { ...vm, bot: { configurado: true } };
		const { lerSegredo } = await import("@decidas/core/segredos");
		return { ...vm, bot: { configurado: !!lerSegredo("telegram.bot_token") } };
	});

const contaId = z.string().trim().min(1).max(64);

export const agirConectores = createServerFn({ method: "POST" })
	.middleware([exigeLogin])
	.validator(
		z.discriminatedUnion("tipo", [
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
		]),
	)
	.handler(async ({ data }) => {
		const repo = await obterRepo();
		if (data.tipo === "remover_conta" && process.env.DATABASE_URL) {
			if (data.fonte !== "slack") throw new Error("Só workspaces do Slack");
			const { removerEquipeSlack } = await import("@decidas/core/slack/conta");
			removerEquipeSlack(data.contaId);
		}
		await repo.executarConector(data, new Date());
	});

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
		const repo = await obterRepo();
		const agora = new Date();
		const { ErroConexaoSlack, verificarTokensSlack, salvarEquipeSlack } =
			await import("@decidas/core/slack/conta");
		try {
			if (!process.env.DATABASE_URL) {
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
		const repo = await obterRepo();
		if (!process.env.DATABASE_URL) return;
		const { lerSegredo } = await import("@decidas/core/segredos");
		const token = lerSegredo("telegram.bot_token");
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
