import { desc, eq, gte, inArray, like, or, sql } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { acao, evento, pendencia, pessoa, toque } from "../db/schema.ts";
import type { LinhasHistorico } from "./historico.ts";
import type { AlvoToque, Relato, Retrato, Toque } from "./toque.ts";
import type { Tx } from "./vida.ts";

/*
 * Grava e lê os toques (`toque.ts`). O aceito entra na mesma transação da ação;
 * o recusado entra depois, porque a transação dele foi desfeita.
 */

type LinhaToque = typeof toque.$inferInsert;

const linhaDe = (
	t: Toque,
	a: AlvoToque,
): Omit<LinhaToque, "resultado" | "banco"> => ({
	id: t.id,
	tipo: a.tipo,
	pendenciaId: a.pendenciaId,
	acaoId: a.acaoId,
	fonte: a.fonte,
	nome: a.nome,
	texto: a.texto,
	origem: t.origem,
	dispositivo: t.dispositivo,
	versaoTela: t.versao,
	versaoServidor: t.versaoServidor,
	tela: t.tela,
	tocadoEm: new Date(t.em),
	recebidoEm: t.recebidoEm,
	terminadoEm: new Date(),
});

export async function gravarAceito(
	tx: Tx | Db,
	t: Toque,
	alvo: AlvoToque,
	banco: Retrato | null = null,
): Promise<void> {
	const linha = { ...linhaDe(t, alvo), banco, resultado: "aceita" as const };
	await tx
		.insert(toque)
		.values(linha)
		// A tela desistiu e contou o erro antes de o pedido terminar.
		.onConflictDoUpdate({
			target: toque.id,
			set: { ...linha, erro: null, respostaPerdida: true },
		});
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Ids que ainda existem, pra um clique em algo apagado também ficar gravado. */
async function conferir(db: Db, a: AlvoToque) {
	const [[p], [ac]] = await Promise.all([
		a.pendenciaId && UUID.test(a.pendenciaId)
			? db
					.select({ status: pendencia.status, versao: pendencia.versao })
					.from(pendencia)
					.where(eq(pendencia.id, a.pendenciaId))
			: [],
		a.acaoId && UUID.test(a.acaoId)
			? db
					.select({ pendenciaId: acao.pendenciaId })
					.from(acao)
					.where(eq(acao.id, a.acaoId))
			: [],
	]);
	return {
		alvo: {
			...a,
			pendenciaId: p ? a.pendenciaId : (ac?.pendenciaId ?? null),
			acaoId: ac ? a.acaoId : null,
		},
		banco: p ?? null,
	};
}

/** Erro do banco cita os parâmetros, que têm texto de mensagem: fica só o código. */
export function resumirErro(e: unknown): {
	nome: string;
	mensagem: string;
	tecnico: boolean;
} {
	if (!(e instanceof Error))
		return { nome: "Erro", mensagem: String(e).slice(0, 300), tecnico: true };
	const causa = e.cause instanceof Error ? e.cause : e;
	const codigo = (causa as { code?: unknown }).code;
	const consulta = e.message.startsWith("Failed query");
	if (consulta || typeof codigo === "string")
		return {
			nome: typeof codigo === "string" ? codigo : causa.name,
			mensagem:
				consulta && causa === e
					? "consulta falhou"
					: causa.message.slice(0, 300),
			tecnico: true,
		};
	return { nome: e.name, mensagem: e.message.slice(0, 300), tecnico: false };
}

export async function gravarRecusa(
	db: Db,
	t: Toque,
	alvo: AlvoToque,
	e: unknown,
): Promise<void> {
	const c = await conferir(db, alvo);
	const { tecnico, ...erro } = resumirErro(e);
	await db
		.insert(toque)
		.values({
			...linhaDe(t, c.alvo),
			banco: c.banco,
			resultado: tecnico ? "erro" : "recusada",
			erro,
		})
		.onConflictDoNothing();
}

/**
 * Roda `f` e grava o toque: o porquê, se ela recusar, e o aceito, se `f` não
 * grava sozinha na própria transação. Falhar ao gravar o toque nunca muda o
 * resultado da ação; se foi erro, o navegador ainda conta depois.
 */
export async function comRastro<R>(
	db: Db,
	t: Toque | undefined,
	alvo: AlvoToque,
	f: () => Promise<R>,
	quemGravaAceito: "aqui" | "f" = "aqui",
): Promise<R> {
	let r: R;
	try {
		r = await f();
	} catch (e) {
		if (t) await gravarRecusa(db, t, alvo, e).catch(() => {});
		throw e;
	}
	if (t && quemGravaAceito === "aqui")
		await gravarAceito(db, t, alvo).catch(() => {});
	return r;
}

/**
 * O navegador conta os cliques que deram erro na tela. Se o servidor já sabia
 * do clique, só falta marcar que a confirmação não voltou.
 */
export async function relatar(
	db: Db,
	relatos: Relato[],
	servidor: Pick<Toque, "origem" | "versaoServidor">,
): Promise<void> {
	for (const r of relatos) {
		const c = await conferir(db, r.alvo);
		await db
			.insert(toque)
			.values({
				...linhaDe({ ...r.toque, ...servidor, recebidoEm: new Date() }, c.alvo),
				recebidoEm: null,
				terminadoEm: new Date(r.erro.em),
				banco: c.banco,
				resultado: r.erro.rede ? "nao_chegou" : "erro",
				erro: {
					nome: r.erro.rede ? "SemResposta" : "ErroNaTela",
					mensagem: r.erro.mensagem,
				},
			})
			.onConflictDoUpdate({
				target: toque.id,
				set: { respostaPerdida: true },
				setWhere: eq(toque.resultado, "aceita"),
			});
	}
}

const LIMITE = 200;
const DIAS = 14;

/**
 * As ações das últimas duas semanas, ou só a de um código (começo do id), com
 * o que aconteceu em volta. Quem dá sentido às linhas é `montarHistorico`.
 */
export async function lerHistorico(
	db: Db,
	agora: Date,
	codigo?: string,
): Promise<LinhasHistorico> {
	const desde = new Date(agora.getTime() - DIAS * 24 * 60 * 60 * 1000);
	const comeca = `${codigo ?? ""}%`;
	let [toques, acoes] = await Promise.all([
		db
			.select()
			.from(toque)
			.where(
				codigo
					? or(
							like(sql`${toque.id}::text`, comeca),
							like(sql`${toque.acaoId}::text`, comeca),
						)
					: gte(toque.tocadoEm, desde),
			)
			.orderBy(desc(toque.tocadoEm))
			.limit(LIMITE),
		db
			.select()
			.from(acao)
			.where(
				codigo
					? like(sql`${acao.id}::text`, comeca)
					: gte(acao.criadoEm, desde),
			)
			.orderBy(desc(acao.criadoEm))
			.limit(LIMITE),
	]);

	// Um toque puxa a ação dele, e a ação puxa o clique e o Desfazer.
	const faltam = toques.flatMap((t) =>
		t.acaoId && !acoes.some((a) => a.id === t.acaoId) ? [t.acaoId] : [],
	);
	if (faltam.length)
		acoes = acoes.concat(
			await db.select().from(acao).where(inArray(acao.id, faltam)),
		);
	if (codigo && acoes.length) {
		const irmaos = await db
			.select()
			.from(toque)
			.where(
				inArray(
					toque.acaoId,
					acoes.map((a) => a.id),
				),
			);
		toques = toques.concat(
			irmaos.filter((i) => !toques.some((t) => t.id === i.id)),
		);
	}
	// Com a lista cheia, ação mais velha que o último toque perdeu o clique dela.
	const corte = toques.length >= LIMITE ? toques.at(-1)?.tocadoEm : undefined;
	if (corte && !codigo) acoes = acoes.filter((a) => a.criadoEm >= corte);

	const ids = [
		...new Set(
			[...toques, ...acoes].flatMap((x) =>
				x.pendenciaId ? [x.pendenciaId] : [],
			),
		),
	];
	if (!ids.length) return { toques, acoes, eventos: [], pendencias: [] };
	const [pendencias, eventos] = await Promise.all([
		db
			.select({ p: pendencia, pessoa: pessoa.nome })
			.from(pendencia)
			.leftJoin(pessoa, eq(pessoa.id, pendencia.pessoaId))
			.where(inArray(pendencia.id, ids)),
		db
			.select()
			.from(evento)
			.where(inArray(evento.pendenciaId, ids))
			.orderBy(evento.criadoEm),
	]);
	return {
		toques,
		acoes,
		eventos,
		pendencias: pendencias.map(({ p, pessoa }) => ({
			...p,
			pessoa: pessoa ?? p.remetente ?? "Desconhecido",
		})),
	};
}
