import {
	and,
	desc,
	eq,
	gte,
	inArray,
	isNotNull,
	isNull,
	ne,
	or,
	sql,
} from "drizzle-orm";
import type { Db } from "../db/index.ts";
import {
	acao,
	conector,
	conversaIgnorada,
	evento,
	pendencia,
	pessoa,
	pessoaContato,
} from "../db/schema.ts";
import type { TipoFonte } from "../dominio.ts";
import { montarCentral, type RegistroPendencia } from "./memoria.ts";
import type { ComandoPessoas, PessoasVM, RepoPessoas } from "./pessoas.ts";
import {
	AcaoNaoDesfeita,
	type CentralVM,
	type Comando,
	PendenciaNaoEncontrada,
	type Preferencia,
	type RepoCentral,
	type ResultadoComando,
	SemContato,
} from "./tipos.ts";
import { transicao } from "./transicao.ts";

/** Repositório da Central no Supabase. O worker executa as ações pendentes. */
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Marca (ou desmarca) como VIP a Pessoa dona de um contato, criando-a se
 * preciso, e liga a ela as Pendências daquele contato.
 */
async function vipPorContato(
	tx: Tx,
	fonte: TipoFonte,
	contato: string,
	nome: string,
	vip: boolean,
	pessoaAtual: string | null = null,
): Promise<{ pessoaId: string; nome: string }> {
	let pessoaId = pessoaAtual;
	if (!pessoaId) {
		const [c] = await tx
			.select({ pessoaId: pessoaContato.pessoaId })
			.from(pessoaContato)
			.where(
				and(
					eq(pessoaContato.fonte, fonte),
					eq(pessoaContato.identificador, contato),
				),
			);
		pessoaId = c?.pessoaId ?? null;
	}
	if (!pessoaId) {
		const [nova] = await tx
			.insert(pessoa)
			.values({ nome, vip })
			.returning({ id: pessoa.id });
		if (!nova) throw new Error("falha ao criar a Pessoa");
		pessoaId = nova.id;
	}
	await tx
		.insert(pessoaContato)
		.values({ pessoaId, fonte, identificador: contato })
		.onConflictDoNothing();
	const [pes] = await tx
		.update(pessoa)
		.set({ vip })
		.where(eq(pessoa.id, pessoaId))
		.returning({ nome: pessoa.nome });
	await tx
		.update(pendencia)
		.set({ pessoaId })
		.where(
			and(
				eq(pendencia.fonte, fonte),
				eq(pendencia.contatoId, contato),
				isNull(pendencia.pessoaId),
			),
		);
	return { pessoaId, nome: pes?.nome ?? nome };
}

async function silenciar(
	tx: Tx,
	fonte: TipoFonte,
	conversaId: string,
	nome: string,
	ativo: boolean,
) {
	if (ativo)
		await tx
			.insert(conversaIgnorada)
			.values({ fonte, conversaId, nome })
			.onConflictDoNothing();
	else
		await tx
			.delete(conversaIgnorada)
			.where(
				and(
					eq(conversaIgnorada.fonte, fonte),
					eq(conversaIgnorada.conversaId, conversaId),
				),
			);
}

export class RepoDrizzle implements RepoCentral, RepoPessoas {
	private readonly db: Db;

	constructor(db: Db) {
		this.db = db;
	}

	async carregar(agora: Date): Promise<CentralVM> {
		const meiaNoite = new Date(agora);
		meiaNoite.setHours(0, 0, 0, 0);

		const linhas = await this.db
			.select({
				p: pendencia,
				nome: pessoa.nome,
				vip: pessoa.vip,
				silenciada: sql<boolean>`${conversaIgnorada.conversaId} is not null`,
			})
			.from(pendencia)
			.leftJoin(pessoa, eq(pessoa.id, pendencia.pessoaId))
			.leftJoin(
				conversaIgnorada,
				and(
					eq(conversaIgnorada.fonte, pendencia.fonte),
					eq(conversaIgnorada.conversaId, pendencia.conversaId),
				),
			)
			.where(
				or(
					inArray(pendencia.status, ["aberta", "adiada", "suspeita"]),
					and(
						isNotNull(pendencia.resolvidaEm),
						gte(pendencia.resolvidaEm, meiaNoite),
					),
				),
			);

		const cobradas = linhas.filter((l) => l.p.cobrancas > 0).map((l) => l.p.id);
		const ultimas = new Map<string, { trecho: string; em: Date }>();
		if (cobradas.length > 0) {
			const evs = await this.db
				.select()
				.from(evento)
				.where(
					and(
						eq(evento.tipo, "cobranca"),
						inArray(evento.pendenciaId, cobradas),
					),
				)
				.orderBy(desc(evento.criadoEm));
			for (const e of evs) {
				if (e.pendenciaId && !ultimas.has(e.pendenciaId)) {
					ultimas.set(e.pendenciaId, {
						trecho: String(e.dados?.trecho ?? ""),
						em: e.criadoEm,
					});
				}
			}
		}

		// Só vale a falha se ela for a ação mais recente da Pendência.
		const abertas = linhas
			.filter((l) => l.p.status === "aberta")
			.map((l) => l.p.id);
		const falhas = new Map<string, string>();
		if (abertas.length > 0) {
			const acoes = await this.db
				.select({
					pendenciaId: acao.pendenciaId,
					status: acao.status,
					erro: acao.erro,
				})
				.from(acao)
				.where(inArray(acao.pendenciaId, abertas))
				.orderBy(desc(acao.criadoEm));
			const vistas = new Set<string>();
			for (const a of acoes) {
				if (vistas.has(a.pendenciaId)) continue;
				vistas.add(a.pendenciaId);
				if (a.status === "falhou")
					falhas.set(a.pendenciaId, a.erro ?? "erro desconhecido");
			}
		}

		const registros: RegistroPendencia[] = linhas.map(
			({ p, nome, vip, silenciada }) => ({
				id: p.id,
				tipo: p.tipo,
				status: p.status,
				titulo: p.titulo,
				trecho: p.trecho,
				fonte: p.fonte,
				conversaId: p.conversaId,
				mensagemId: p.mensagemId,
				canal: p.canal,
				pessoa: nome ?? p.remetente ?? "Desconhecido",
				vip: vip ?? false,
				prazo: p.prazo,
				adiadaAte: p.adiadaAte,
				cobrancas: p.cobrancas,
				ultimaCobranca: ultimas.get(p.id) ?? null,
				rascunhos: p.rascunhos,
				respostaSuspeita: p.respostaSuspeita,
				falhaEnvio: falhas.get(p.id) ?? null,
				contatoId: p.contatoId,
				emGrupo: p.emGrupo,
				silenciada,
				criadaEm: p.criadaEm,
				resolvidaEm: p.resolvidaEm,
			}),
		);

		const fontes = await this.db.select().from(conector);
		return montarCentral(registros, agora, {
			demonstracao: false,
			fontes: fontes.map((c) => ({
				fonte: c.fonte,
				ativo: c.ativo,
				ultimaSincronizacao: c.ultimaSincronizacao?.toISOString() ?? null,
				erro: c.ultimoErro,
			})),
		});
	}

	async executar(cmd: Comando, agora: Date): Promise<ResultadoComando> {
		return this.db.transaction(async (tx) => {
			const [p] = await tx
				.select()
				.from(pendencia)
				.where(eq(pendencia.id, cmd.pendenciaId))
				.for("update");
			if (!p) throw new PendenciaNaoEncontrada(cmd.pendenciaId);
			const t = transicao(cmd, p.status, agora);

			await tx
				.update(pendencia)
				.set({
					status: t.novoStatus,
					adiadaAte: t.adiadaAte,
					resolvidaEm: t.resolvida ? agora : null,
				})
				.where(eq(pendencia.id, p.id));

			// Só "responder" tem efeito na Fonte; as demais já nascem executadas.
			const [a] = await tx
				.insert(acao)
				.values({
					pendenciaId: p.id,
					tipo: cmd.tipo,
					status: cmd.tipo === "responder" ? "pendente" : "executada",
					texto: cmd.tipo === "responder" ? cmd.texto : null,
					adiarAte: t.adiadaAte,
					statusAnterior: p.status,
					executarApos: t.executarApos,
					executadaEm: cmd.tipo === "responder" ? null : agora,
				})
				.returning({ id: acao.id });
			if (!a) throw new Error("falha ao registrar a ação");

			await tx
				.insert(evento)
				.values({ pendenciaId: p.id, tipo: cmd.tipo, dados: { acaoId: a.id } });
			return { acaoId: a.id, desfazerAte: t.executarApos.toISOString() };
		});
	}

	async desfazer(acaoId: string, agora: Date): Promise<void> {
		await this.db.transaction(async (tx) => {
			const [a] = await tx
				.select()
				.from(acao)
				.where(eq(acao.id, acaoId))
				.for("update");
			if (!a || a.status === "desfeita")
				throw new AcaoNaoDesfeita("Ação não encontrada");
			if (
				a.tipo === "responder" &&
				(a.status !== "pendente" || a.executarApos <= agora)
			) {
				throw new AcaoNaoDesfeita("A resposta já foi enviada");
			}
			const [antes] = await tx
				.select({ adiarAte: acao.adiarAte })
				.from(acao)
				.where(
					and(
						eq(acao.pendenciaId, a.pendenciaId),
						eq(acao.tipo, "adiar"),
						eq(acao.status, "executada"),
						ne(acao.id, a.id),
					),
				)
				.orderBy(desc(acao.criadoEm))
				.limit(1);
			await tx
				.update(pendencia)
				.set({
					status: a.statusAnterior,
					adiadaAte:
						a.statusAnterior === "adiada" ? (antes?.adiarAte ?? null) : null,
					resolvidaEm: null,
				})
				.where(eq(pendencia.id, a.pendenciaId));
			await tx
				.update(acao)
				.set({ status: "desfeita" })
				.where(eq(acao.id, a.id));
			await tx.insert(evento).values({
				pendenciaId: a.pendenciaId,
				tipo: "desfeito",
				dados: { acaoId: a.id },
			});
		});
	}

	async preferir(pref: Preferencia): Promise<{ alvo: string }> {
		return this.db.transaction(async (tx) => {
			const [p] = await tx
				.select()
				.from(pendencia)
				.where(eq(pendencia.id, pref.pendenciaId));
			if (!p) throw new PendenciaNaoEncontrada(pref.pendenciaId);

			if (pref.tipo === "silenciar") {
				const alvo = p.canal ?? p.remetente ?? "Conversa";
				await silenciar(tx, p.fonte, p.conversaId, alvo, pref.ativo);
				await tx.insert(evento).values({
					pendenciaId: p.id,
					tipo: pref.ativo ? "silenciada" : "dessilenciada",
					dados: { conversaId: p.conversaId },
				});
				return { alvo };
			}

			if (!p.contatoId) throw new SemContato();
			const r = await vipPorContato(
				tx,
				p.fonte,
				p.contatoId,
				p.remetente ?? p.contatoId,
				pref.ativo,
				p.pessoaId,
			);
			await tx.insert(evento).values({
				pendenciaId: p.id,
				tipo: pref.ativo ? "vip" : "vip_removido",
				dados: { pessoaId: r.pessoaId },
			});
			return { alvo: r.nome };
		});
	}

	async carregarPessoas(): Promise<PessoasVM> {
		const [vips, contatos, abertas, silenciadas, recentes] = await Promise.all([
			this.db.select().from(pessoa).where(eq(pessoa.vip, true)),
			this.db
				.select()
				.from(pessoaContato)
				.innerJoin(pessoa, eq(pessoa.id, pessoaContato.pessoaId)),
			this.db
				.select({ pessoaId: pendencia.pessoaId, n: sql<number>`count(*)::int` })
				.from(pendencia)
				.where(
					and(
						isNotNull(pendencia.pessoaId),
						inArray(pendencia.status, ["aberta", "adiada", "suspeita"]),
					),
				)
				.groupBy(pendencia.pessoaId),
			this.db
				.select()
				.from(conversaIgnorada)
				.orderBy(desc(conversaIgnorada.criadoEm)),
			// Último nome e data de cada contato que já gerou Pendência.
			this.db
				.selectDistinctOn([pendencia.fonte, pendencia.contatoId], {
					fonte: pendencia.fonte,
					contatoId: pendencia.contatoId,
					nome: pendencia.remetente,
					criadaEm: pendencia.criadaEm,
				})
				.from(pendencia)
				.where(isNotNull(pendencia.contatoId))
				.orderBy(
					pendencia.fonte,
					pendencia.contatoId,
					desc(pendencia.criadaEm),
				),
		]);
		const nAbertas = new Map(abertas.map((a) => [a.pessoaId, a.n]));
		const contatosVip = new Set(
			contatos
				.filter((c) => c.pessoa.vip)
				.map(
					(c) => `${c.pessoa_contato.fonte}:${c.pessoa_contato.identificador}`,
				),
		);
		return {
			vips: vips
				.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
				.map((p) => ({
					id: p.id,
					nome: p.nome,
					contatos: contatos
						.filter((c) => c.pessoa_contato.pessoaId === p.id)
						.map((c) => ({
							fonte: c.pessoa_contato.fonte,
							identificador: c.pessoa_contato.identificador,
						})),
					abertas: nAbertas.get(p.id) ?? 0,
				})),
			silenciadas: silenciadas.map((c) => ({
				fonte: c.fonte,
				conversaId: c.conversaId,
				nome: c.nome ?? c.conversaId,
				desde: c.criadoEm.toISOString(),
			})),
			candidatos: recentes
				.filter(
					(r) => r.contatoId && !contatosVip.has(`${r.fonte}:${r.contatoId}`),
				)
				.sort((a, b) => b.criadaEm.getTime() - a.criadaEm.getTime())
				.slice(0, 50)
				.map((r) => ({
					fonte: r.fonte,
					contatoId: r.contatoId as string,
					nome: r.nome ?? (r.contatoId as string),
					ultima: r.criadaEm.toISOString(),
				})),
		};
	}

	async executarPessoas(
		cmd: ComandoPessoas,
	): Promise<{ pessoaId: string | null }> {
		return this.db.transaction(async (tx) => {
			if (cmd.tipo === "vip_contato") {
				const r = await vipPorContato(
					tx,
					cmd.fonte,
					cmd.contatoId,
					cmd.nome,
					cmd.vip ?? true,
				);
				await tx.insert(evento).values({
					tipo: (cmd.vip ?? true) ? "vip" : "vip_removido",
					dados: { pessoaId: r.pessoaId },
				});
				return { pessoaId: r.pessoaId };
			}
			if (cmd.tipo === "vip_pessoa") {
				await tx
					.update(pessoa)
					.set({ vip: cmd.vip })
					.where(eq(pessoa.id, cmd.pessoaId));
				await tx.insert(evento).values({
					tipo: cmd.vip ? "vip" : "vip_removido",
					dados: { pessoaId: cmd.pessoaId },
				});
				return { pessoaId: cmd.pessoaId };
			}
			await silenciar(tx, cmd.fonte, cmd.conversaId, cmd.nome, cmd.ativo);
			await tx.insert(evento).values({
				tipo: cmd.ativo ? "silenciada" : "dessilenciada",
				dados: { fonte: cmd.fonte, conversaId: cmd.conversaId },
			});
			return { pessoaId: null };
		});
	}
}
