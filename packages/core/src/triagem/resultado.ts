import { z } from "zod";

const ligacao = z.object({
	mensagem_id: z.string(),
	pendencia_id: z.string(),
});

export const resultadoTriagemSchema = z.object({
	novas: z.array(
		z.object({
			mensagem_id: z.string(),
			tipo: z.enum(["pedido", "decisao", "promessa"]),
			titulo: z.string().min(1),
			prazo: z.string().nullable().describe("Data/hora ISO 8601 ou null"),
			trecho: z.string(),
			rascunhos: z.array(z.string()).min(1).max(3),
		}),
	),
	cobrancas: z.array(ligacao),
	resolucoes_suspeitas: z.array(ligacao),
});

export type ResultadoTriagem = z.infer<typeof resultadoTriagemSchema>;

/** JSON Schema passado ao `claude -p --json-schema`. */
export const resultadoTriagemJsonSchema = z.toJSONSchema(
	resultadoTriagemSchema,
	{ target: "draft-7" },
);
