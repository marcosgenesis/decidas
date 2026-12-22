import { and, desc, eq, gte, inArray, isNotNull, ne, or } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { acao, conector, evento, pendencia, pessoa } from "../db/schema.ts";
import { montarCentral, type RegistroPendencia } from "./memoria.ts";
import {
	AcaoNaoDesfeita,
	type CentralVM,
	type Comando,
	PendenciaNaoEncontrada,
	type RepoCentral,
	type ResultadoComando,
} from "./tipos.ts";
import { transicao } from "./transicao.ts";

/** Repositório da Central no Supabase. O worker executa as ações pendentes. */
export class RepoDrizzle implements RepoCentral {
	private readonly db: Db;

	constructor(db: Db) {
		this.db = db;
	}

	async carregar(agora: Date): Promise<CentralVM> {
		const meiaNoite = new Date(agora);
		meiaNoite.setHours(0, 0, 0, 0);

		const linhas = await this.db
			.select({ p: pendencia, nome: pessoa.nome, vip: pessoa.vip })
			.from(pendencia)
			.leftJoin(pessoa, eq(pessoa.id, pendencia.pessoaId))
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

		const registros: RegistroPendencia[] = linhas.map(({ p, nome, vip }) => ({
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
			criadaEm: p.criadaEm,
			resolvidaEm: p.resolvidaEm,
		}));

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
}
