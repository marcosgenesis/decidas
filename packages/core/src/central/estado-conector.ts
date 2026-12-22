import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { conector } from "../db/schema.ts";
import type { TipoFonte } from "../dominio.ts";
import type { ComandoConector } from "./conectores.ts";
import type { Tx } from "./vida.ts";

/*
 * O estado de cada conta conectada: pausa, pedido de leitura, problema e até
 * onde já foi lido. A Central pede; o worker lê e presta contas.
 *
 * `lidoAte` só avança em `concluirLeitura`, na mesma transação que grava as
 * mensagens. Então o que se perdeu com o Mac dormindo, o worker parado ou o
 * banco fora do ar é lido na próxima vez.
 */

export type ContaConector = typeof conector.$inferSelect;
export interface AlvoConta {
	fonte: TipoFonte;
	contaId: string;
}

export interface Problema {
	motivo: string;
	/** Token ou login expirado: tentar de novo não resolve. */
	precisaDeVoce: boolean;
}

/** Leitura em andamento, com o que valia quando ela começou. */
export interface Leitura extends AlvoConta {
	varredura: boolean;
	/** Último ponto gravado; null na Varredura Inicial. */
	desde: Date | null;
	/** Fim da Varredura Inicial: o que veio antes já foi decidido nela. */
	varreduraEm: Date | null;
	/**
	 * Ficou tempo demais sem ler: o que o usuário já respondeu por fora não
	 * vira Pendência. Perto do tempo real isso é papel da Resolução Suspeita.
	 */
	ignorarRespondidas: boolean;
	cursor: string | null;
	inicio: Date;
	/** Pedido da Central que esta leitura atende. */
	pedido: Date | null;
	criadoEm: Date;
}

const MIN_MS = 60_000;
const ESPERA_MAX_MS = 15 * MIN_MS;
/** Mais que isso sem ler conta como ausência, não como intervalo normal. */
const AUSENCIA_MS = 60 * MIN_MS;
const LIMITE_ERRO = 500;

const daConta = (a: AlvoConta) =>
	and(eq(conector.fonte, a.fonte), eq(conector.contaId, a.contaId));

export function listarContas(
	db: Db,
	fonte?: TipoFonte,
): Promise<ContaConector[]> {
	return db
		.select()
		.from(conector)
		.where(fonte ? eq(conector.fonte, fonte) : undefined)
		.orderBy(asc(conector.criadoEm));
}

// --- A Central pede ---------------------------------------------------------

export async function executarComando(
	db: Db,
	cmd: ComandoConector,
	agora: Date,
): Promise<void> {
	// Sem conta, vale para todas da Fonte.
	const alvo = cmd.contaId
		? daConta({ fonte: cmd.fonte, contaId: cmd.contaId })
		: eq(conector.fonte, cmd.fonte);
	switch (cmd.tipo) {
		case "sincronizar":
			await db.update(conector).set({ sincronizarPedidoEm: agora }).where(alvo);
			return;
		case "pausar":
			// Ao retomar, pede uma leitura pra buscar o que chegou na pausa.
			await db
				.update(conector)
				.set({
					pausada: cmd.pausado,
					sincronizarPedidoEm: cmd.pausado ? null : agora,
				})
				.where(alvo);
			return;
		case "remover_conta":
			await db.delete(conector).where(alvo);
			return;
		case "registrar_conta": {
			const valores = {
				nome: cmd.nome,
				detalhe: cmd.detalhe,
				conectada: false,
				erro: null,
				precisaDeVoce: false,
				avisadoEm: null,
				pausada: false,
				falhas: 0,
				proximaTentativaEm: null,
				// Reconectar: lê o que chegou enquanto o token estava ruim.
				sincronizarPedidoEm: agora,
			};
			await db
				.insert(conector)
				.values({ fonte: cmd.fonte, contaId: cmd.contaId, ...valores })
				.onConflictDoUpdate({
					target: [conector.fonte, conector.contaId],
					set: valores,
				});
			return;
		}
	}
}

// --- O worker abre as contas ------------------------------------------------

/**
 * Garante a linha da conta, sem mexer no estado se ela já existe. `unica`: a
 * Fonte só tem uma conta, então entrar com outra substitui a anterior.
 */
export function abrirConta(
	db: Db,
	alvo: AlvoConta,
	dados: { nome: string | null; detalhe?: string | null; unica?: boolean },
): Promise<ContaConector> {
	return db.transaction(async (tx) => {
		if (dados.unica)
			await tx
				.delete(conector)
				.where(
					and(
						eq(conector.fonte, alvo.fonte),
						ne(conector.contaId, alvo.contaId),
					),
				);
		const valores = { nome: dados.nome, detalhe: dados.detalhe ?? null };
		const [c] = await tx
			.insert(conector)
			.values({ ...alvo, ...valores })
			.onConflictDoUpdate({
				target: [conector.fonte, conector.contaId],
				set: valores,
			})
			.returning();
		if (!c) throw new Error("falha ao abrir a conta do Conector");
		return c;
	});
}

// --- O worker lê ------------------------------------------------------------

/**
 * A leitura que a conta precisa agora, ou null. Um pedido da Central passa na
 * frente de tudo; `jaPrecisa` ignora o intervalo (a conexão acabou de voltar),
 * mas respeita a espera depois de falhas; `semEspera` ignora também a espera
 * (o login foi refeito).
 */
export function leituraDevida(
	c: ContaConector,
	opcoes: { intervaloMs: number; jaPrecisa?: boolean; semEspera?: boolean },
	agora: Date,
): Leitura | null {
	if (c.pausada) return null;
	const varredura = !c.varreduraInicialEm || !c.lidoAte;
	const venceu =
		varredura ||
		!!opcoes.jaPrecisa ||
		agora.getTime() - (c.lidoAte?.getTime() ?? 0) >= opcoes.intervaloMs;
	const esperando =
		!opcoes.semEspera && !!c.proximaTentativaEm && c.proximaTentativaEm > agora;
	if (!c.sincronizarPedidoEm && (esperando || !venceu)) return null;
	return {
		fonte: c.fonte,
		contaId: c.contaId,
		varredura,
		desde: varredura ? null : c.lidoAte,
		varreduraEm: varredura ? null : c.varreduraInicialEm,
		ignorarRespondidas:
			!c.lidoAte ||
			varredura ||
			agora.getTime() - c.lidoAte.getTime() > AUSENCIA_MS,
		cursor: varredura ? null : c.cursor,
		inicio: agora,
		pedido: c.sincronizarPedidoEm,
		criadoEm: c.criadoEm,
	};
}

/** Trava a conta; null se foi removida (ou removida e conectada de novo). */
async function travar(
	tx: Tx,
	alvo: AlvoConta & { criadoEm?: Date },
): Promise<ContaConector | null> {
	const [c] = await tx
		.select()
		.from(conector)
		.where(daConta(alvo))
		.for("update");
	if (!c) return null;
	if (alvo.criadoEm && c.criadoEm.getTime() !== alvo.criadoEm.getTime())
		return null;
	return c;
}

/** Limpa o pedido atendido, a não ser que a Central tenha pedido de novo depois. */
const pedidoRestante = (c: ContaConector, l: Leitura) =>
	c.sincronizarPedidoEm &&
	l.pedido &&
	c.sincronizarPedidoEm.getTime() <= l.pedido.getTime()
		? null
		: c.sincronizarPedidoEm;

export interface Conexao {
	conectada: boolean;
	problema: Problema | null;
}

/** Quem já foi avisado só volta a ser avisado depois de tudo ficar bem. */
const situacao = (c: ContaConector, { conectada, problema }: Conexao) => ({
	conectada,
	erro: problema?.motivo.slice(0, LIMITE_ERRO) ?? null,
	precisaDeVoce: problema?.precisaDeVoce ?? false,
	avisadoEm: conectada && !problema ? null : c.avisadoEm,
});

/**
 * Grava o que foi lido e avança `lidoAte`, tudo ou nada. Se a conta foi
 * removida durante a leitura, não grava e devolve null.
 */
export function concluirLeitura<R>(
	db: Db,
	leitura: Leitura,
	fim: { cursor?: string; conexao?: Conexao },
	gravar: (tx: Tx) => Promise<R>,
): Promise<R | null> {
	return db.transaction(async (tx) => {
		const c = await travar(tx, leitura);
		if (!c) return null;
		const r = await gravar(tx);
		const { inicio } = leitura;
		await tx
			.update(conector)
			.set({
				...situacao(c, fim.conexao ?? { conectada: true, problema: null }),
				cursor: fim.cursor ?? c.cursor,
				lidoAte: c.lidoAte && c.lidoAte > inicio ? c.lidoAte : inicio,
				varreduraInicialEm: c.varreduraInicialEm ?? inicio,
				sincronizarPedidoEm: pedidoRestante(c, leitura),
				falhas: 0,
				proximaTentativaEm: null,
			})
			.where(daConta(leitura));
		return r;
	});
}

/** A leitura não deu certo: guarda o motivo e espaça a próxima tentativa. */
export function falharLeitura(
	db: Db,
	leitura: Leitura,
	problema: Problema,
	agora: Date,
): Promise<void> {
	return db.transaction(async (tx) => {
		const c = await travar(tx, leitura);
		if (!c) return;
		const espera = Math.min(
			ESPERA_MAX_MS,
			MIN_MS * 2 ** Math.min(c.falhas, 10),
		);
		await tx
			.update(conector)
			.set({
				...situacao(c, { conectada: false, problema }),
				sincronizarPedidoEm: pedidoRestante(c, leitura),
				falhas: c.falhas + 1,
				proximaTentativaEm: new Date(agora.getTime() + espera),
			})
			.where(daConta(leitura));
	});
}

/**
 * Mensagens que chegaram em tempo real. Não avança `lidoAte`: a conexão pode
 * ter perdido alguma, e quem confere é a leitura. Null se a conta está pausada
 * ou foi removida; aí as mensagens podem ser jogadas fora.
 */
export function gravarAoVivo<R>(
	db: Db,
	alvo: AlvoConta,
	gravar: (tx: Tx) => Promise<R>,
): Promise<R | null> {
	return db.transaction(async (tx) => {
		const c = await travar(tx, alvo);
		return !c || c.pausada ? null : gravar(tx);
	});
}

/** Como está a conexão em tempo real. Não esconde o erro de uma leitura que falhou. */
export function informarConexao(
	db: Db,
	alvo: AlvoConta,
	conexao: Conexao,
): Promise<void> {
	return db.transaction(async (tx) => {
		const c = await travar(tx, alvo);
		if (!c || c.falhas > 0) return;
		await tx.update(conector).set(situacao(c, conexao)).where(daConta(alvo));
	});
}

// --- O Bot avisa ------------------------------------------------------------

/** Contas paradas esperando o usuário, que ele ainda não sabe. */
export function contasParaAvisar(db: Db): Promise<ContaConector[]> {
	return db
		.select()
		.from(conector)
		.where(
			and(
				eq(conector.precisaDeVoce, true),
				eq(conector.pausada, false),
				isNull(conector.avisadoEm),
			),
		);
}

export async function marcarAvisada(db: Db, alvo: AlvoConta): Promise<void> {
	await db.update(conector).set({ avisadoEm: sql`now()` }).where(daConta(alvo));
}
