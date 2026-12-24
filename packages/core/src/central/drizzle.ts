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
	conversaIgnorada,
	evento,
	pendencia,
	pessoa,
	pessoaContato,
} from "../db/schema.ts";
import { FONTES, type TipoFonte, temVariasContas } from "../dominio.ts";
import { inicioDoDia } from "../fuso.ts";
import {
	type ComandoConector,
	type ConectoresVM,
	type ConectorVM,
	contaVisivel,
	type RepoConectores,
} from "./conectores.ts";
import {
	type ContaConector,
	executarComando,
	listarContas,
} from "./estado-conector.ts";
import {
	type HistoricoVM,
	montarHistorico,
	type RepoHistorico,
} from "./historico.ts";
import { montarCentral, type RegistroPendencia } from "./memoria.ts";
import {
	chatsDas,
	type EstadoMilagre,
	executarMilagre,
	lerMilagre,
} from "./milagre.ts";
import type { ComandoMilagre, RepoMilagre } from "./milagre-tipos.ts";
import type { ComandoPessoas, PessoasVM, RepoPessoas } from "./pessoas.ts";
import { comRastro, lerHistorico, relatar } from "./rastro.ts";
import {
	type CentralVM,
	type Comando,
	type FalhaEnvioVM,
	type FonteVM,
	PendenciaNaoEncontrada,
	type Preferencia,
	type RepoCentral,
	type ResultadoComando,
	SemContato,
} from "./tipos.ts";
import {
	alvoDaPreferencia,
	alvoDePessoas,
	alvoDoComando,
	alvoDoConector,
	alvoDoMilagre,
	type Relato,
	type Toque,
} from "./toque.ts";
import { agir, desfazer, type Tx } from "./vida.ts";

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

/** Uma linha por Fonte, pro indicador do Trilho. */
function resumirFontes(
	contas: ContaConector[],
	milagre: EstadoMilagre,
): FonteVM[] {
	return FONTES.flatMap((fonte) => {
		// Com o Milagre desligado, o Linear não é lido nem conta como problema.
		if (fonte === "linear" && !milagre.ligado) return [];
		const suas = contas.filter((c) => c.fonte === fonte);
		if (suas.length === 0) return [];
		const ruins = suas.filter((c) => c.erro && !c.pausada);
		const lidas = suas.flatMap((c) => c.lidoAte?.getTime() ?? []);
		return {
			fonte,
			ativo: true,
			ultimaSincronizacao: lidas.length
				? new Date(Math.min(...lidas)).toISOString()
				: null,
			erro: ruins.length
				? ruins
						.map((c) =>
							temVariasContas(fonte) ? `${c.nome}: ${c.erro}` : c.erro,
						)
						.join("; ")
				: null,
		};
	});
}

/** Repositório da Central no Supabase. O worker executa as ações pendentes. */
export class RepoDrizzle
	implements
		RepoCentral,
		RepoPessoas,
		RepoConectores,
		RepoHistorico,
		RepoMilagre
{
	private readonly db: Db;

	constructor(db: Db) {
		this.db = db;
	}

	async carregar(agora: Date): Promise<CentralVM> {
		const meiaNoite = inicioDoDia(agora);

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

		// Depois das Pendências, o resto sai de uma vez: cada ida ao banco custa.
		const cobradas = linhas.filter((l) => l.p.cobrancas > 0).map((l) => l.p.id);
		// Só vale a falha se ela for a última ação da Pendência (fora as desfeitas).
		const abertas = linhas
			.filter((l) => l.p.status === "aberta")
			.map((l) => l.p.id);
		const [evs, acoes, contas, milagre, chats] = await Promise.all([
			cobradas.length > 0
				? this.db
						.select()
						.from(evento)
						.where(
							and(
								eq(evento.tipo, "cobranca"),
								inArray(evento.pendenciaId, cobradas),
							),
						)
						.orderBy(desc(evento.criadoEm))
				: [],
			abertas.length > 0
				? this.db
						.select({
							pendenciaId: acao.pendenciaId,
							status: acao.status,
							erro: acao.erro,
							texto: acao.texto,
						})
						.from(acao)
						.where(
							and(
								inArray(acao.pendenciaId, abertas),
								ne(acao.status, "desfeita"),
							),
						)
						.orderBy(desc(acao.criadoEm), desc(acao.versao))
				: [],
			listarContas(this.db),
			lerMilagre(this.db),
			chatsDas(
				this.db,
				linhas.filter((l) => !l.p.resolvidaEm).map((l) => l.p.id),
			),
		]);

		const ultimas = new Map<string, { trecho: string; em: Date }>();
		for (const e of evs) {
			if (e.pendenciaId && !ultimas.has(e.pendenciaId)) {
				ultimas.set(e.pendenciaId, {
					trecho: String(e.dados?.trecho ?? ""),
					em: e.criadoEm,
				});
			}
		}

		const falhas = new Map<string, FalhaEnvioVM>();
		const vistas = new Set<string>();
		for (const a of acoes) {
			if (vistas.has(a.pendenciaId)) continue;
			vistas.add(a.pendenciaId);
			if (a.status === "falhou" || a.status === "incerta")
				falhas.set(a.pendenciaId, {
					motivo: a.erro ?? "erro desconhecido",
					incerta: a.status === "incerta",
					texto: a.texto ?? "",
				});
		}

		const registros: RegistroPendencia[] = linhas.map(
			({ p, nome, vip, silenciada }) => ({
				id: p.id,
				tipo: p.tipo,
				status: p.status,
				versao: p.versao,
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
				link: p.link,
				contatoId: p.contatoId,
				emGrupo: p.emGrupo,
				silenciada,
				chat: chats.get(p.id) ?? null,
				criadaEm: p.criadaEm,
				resolvidaEm: p.resolvidaEm,
			}),
		);

		return montarCentral(registros, agora, {
			demonstracao: false,
			fontes: resumirFontes(contas, milagre),
			milagre: milagre.ligado,
		});
	}

	executar(
		cmd: Comando,
		agora: Date,
		toque?: Toque,
	): Promise<ResultadoComando> {
		return comRastro(
			this.db,
			toque,
			alvoDoComando(cmd),
			() => agir(this.db, cmd, agora, toque),
			"f",
		);
	}

	desfazer(acaoId: string, agora: Date, toque?: Toque): Promise<void> {
		return comRastro(
			this.db,
			toque,
			{ tipo: "desfazer", acaoId },
			() => desfazer(this.db, acaoId, agora, toque),
			"f",
		);
	}

	async carregarHistorico(agora: Date, codigo?: string): Promise<HistoricoVM> {
		const linhas = await lerHistorico(this.db, agora, codigo);
		return {
			acoes: montarHistorico(linhas, agora),
			agora: agora.toISOString(),
			demonstracao: false,
		};
	}

	relatar(
		relatos: Relato[],
		servidor: Pick<Toque, "origem" | "versaoServidor">,
	): Promise<void> {
		return relatar(this.db, relatos, servidor);
	}

	preferir(pref: Preferencia, toque?: Toque): Promise<{ alvo: string }> {
		return comRastro(this.db, toque, alvoDaPreferencia(pref), () =>
			this.#preferir(pref),
		);
	}

	#preferir(pref: Preferencia): Promise<{ alvo: string }> {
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

	async carregarConectores(
		agora: Date,
	): Promise<Omit<ConectoresVM, "bot" | "noMac">> {
		const semana = new Date(agora.getTime() - 7 * 24 * 60 * 60 * 1000);
		const [contas, milagre, contagens] = await Promise.all([
			listarContas(this.db),
			lerMilagre(this.db),
			this.db
				.select({
					fonte: pendencia.fonte,
					// No Slack e no Linear a conversa começa pela conta: conta por workspace.
					conta: sql<string>`split_part(${pendencia.conversaId}, ':', 1)`,
					n: sql<number>`count(*)::int`,
				})
				.from(pendencia)
				.where(gte(pendencia.criadaEm, semana))
				.groupBy(sql`1, 2`),
		]);
		const total = (f: TipoFonte) =>
			contagens.filter((c) => c.fonte === f).reduce((a, c) => a + c.n, 0);
		const iso = (d: Date | null) => d?.toISOString() ?? null;
		const conectores: ConectorVM[] = FONTES.map((fonte) => {
			const suas = contas.filter((c) => c.fonte === fonte);
			const varias = temVariasContas(fonte);
			// Com várias contas, o estado aparece em cada uma.
			const c = varias ? undefined : suas[0];
			return {
				fonte,
				conectado: suas.length > 0,
				conta: contaVisivel(fonte, c?.contaId ?? null),
				erro: c?.erro ?? null,
				sincronizadoEm: iso(c?.lidoAte ?? null),
				pausado: c?.pausada ?? false,
				sincronizando: !!c?.sincronizarPedidoEm,
				pendencias7d: total(fonte),
				contas: (varias ? suas : []).map((x) => ({
					id: x.contaId,
					nome: x.nome ?? x.contaId,
					detalhe: x.detalhe,
					conectada: x.conectada,
					erro: x.erro,
					sincronizadaEm: iso(x.lidoAte),
					pausada: x.pausada,
					sincronizando: !!x.sincronizarPedidoEm,
					pendencias7d:
						contagens.find((n) => n.fonte === fonte && n.conta === x.contaId)
							?.n ?? 0,
				})),
			};
		});
		return {
			conectores,
			milagre: {
				ligado: milagre.ligado,
				conferindo: milagre.ligado && !milagre.conferidoEm,
				erro: milagre.erro,
				disponiveis: milagre.workspaces.filter(
					(w) =>
						!contas.some((c) => c.fonte === "linear" && c.contaId === w.id),
				),
			},
			agora: agora.toISOString(),
			demonstracao: false,
		};
	}

	executarMilagre(
		cmd: ComandoMilagre,
		agora: Date,
		toque?: Toque,
	): Promise<void> {
		return comRastro(this.db, toque, alvoDoMilagre(cmd), () =>
			executarMilagre(this.db, cmd, agora, toque?.id ?? crypto.randomUUID()),
		);
	}

	async idTelegram(): Promise<string | null> {
		const [c] = await listarContas(this.db, "telegram");
		return c?.contaId ?? null;
	}

	async executarConector(
		cmd: ComandoConector,
		agora: Date,
		toque?: Toque,
	): Promise<void> {
		if (cmd.tipo === "registrar_conta" || !toque)
			return executarComando(this.db, cmd, agora);
		const alvo = alvoDoConector(cmd);
		// Antes de rodar: remover apaga o nome da conta.
		const conta = cmd.contaId
			? (await listarContas(this.db, cmd.fonte)).find(
					(c) => c.contaId === cmd.contaId,
				)
			: undefined;
		alvo.nome = conta?.nome ?? null;
		return comRastro(this.db, toque, alvo, () =>
			executarComando(this.db, cmd, agora),
		);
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
		toque?: Toque,
	): Promise<{ pessoaId: string | null }> {
		const alvo = alvoDePessoas(cmd);
		if (toque && cmd.tipo === "vip_pessoa") {
			const [p] = await this.db
				.select({ nome: pessoa.nome })
				.from(pessoa)
				.where(eq(pessoa.id, cmd.pessoaId));
			alvo.nome = p?.nome ?? null;
		}
		return comRastro(this.db, toque, alvo, () => this.#executarPessoas(cmd));
	}

	#executarPessoas(cmd: ComandoPessoas): Promise<{ pessoaId: string | null }> {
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
