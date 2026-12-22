import type { RepoCentral, RepoPessoas } from "@decidas/core/central";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigeLogin } from "./auth";

/*
 * Server functions da Central. Sem DATABASE_URL, roda com dados de
 * demonstração em memória (somem ao reiniciar o servidor).
 */

type Repo = RepoCentral & RepoPessoas;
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

const fonte = z.enum(["telegram", "gmail"]);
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
