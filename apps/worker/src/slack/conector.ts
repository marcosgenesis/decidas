import type { MensagemRecebida } from "@decidas/core";
import type { Db } from "@decidas/core/db";
import { tabelas as t } from "@decidas/core/db";
import {
	chaveFio,
	type EquipeSlack,
	escaparSlack,
	filtrarVarreduraSlack,
	fioDaResposta,
	idMensagemSlack,
	interessa,
	type MensagemSlack,
	mencionaUsuario,
	normalizarSlack,
	separarConversaSlack,
	separarIdMensagemSlack,
	type TipoCanalSlack,
} from "@decidas/core/slack";
import { equipesSlack } from "@decidas/core/slack/conta";
import { and, eq, gt, like, lte } from "drizzle-orm";
import {
	type Enviador,
	EnvioImpossivel,
	EnvioNaoSaiu,
	nemConectou,
} from "../acoes.ts";
import { ingerir } from "../ingestao.ts";
import { log } from "../log.ts";
import { lerSegredo } from "../segredos.ts";
import { ApiSlack, ErroSlack, SessaoSlackInvalida } from "./api.ts";
import { type EventoSlack, SocketSlack } from "./socket.ts";

/*
 * Conector Slack (ADR 0005). Um app interno por workspace: o Socket Mode
 * traz as mensagens na hora; a Varredura Inicial lê 14 dias (DMs pelo
 * histórico, menções pela busca e os threads em que você escreveu); se o
 * Mac dormiu e a conexão caiu, recupera o intervalo do mesmo jeito.
 */

const DIA_MS = 24 * 60 * 60 * 1000;
const PARALELO = 3;
const MAX_FIOS = 60;
const LIMITE_SLACK = new Set(["ratelimited", "rate_limited", "http_429"]);
/** O Slack avisa que, nesses erros, parte da operação pode ter acontecido. */
const DUVIDOSO_SLACK =
	/^(http_(?!4)|internal_error|fatal_error|service_unavailable|request_timeout)/;
const MAX_POR_CONVERSA = 400;
/** Queda menor que isso não precisa de recuperação (o Slack reenvia). */
const QUEDA_TOLERADA_MS = 60_000;

const diasVarredura = () =>
	Number(process.env.DECIDAS_VARREDURA_DIAS ?? 14) || 14;

/** Mensagem crua (histórico, busca ou evento) + o canal onde estava. */
interface Crua {
	channel: string;
	user?: string;
	bot_id?: string;
	text?: string;
	ts: string;
	thread_ts?: string;
	subtype?: string;
}

interface InfoCanal {
	tipo: TipoCanalSlack;
	nome?: string;
	/** Na DM, a outra pessoa. */
	usuario?: string;
}

interface EstadoEquipe {
	varredura?: string;
	/** DMs com movimento recente: as únicas lidas na recuperação. */
	ims?: string[];
}

interface CanalApi {
	id: string;
	name?: string;
	user?: string;
	is_im?: boolean;
	is_mpim?: boolean;
	is_private?: boolean;
	is_channel?: boolean;
	is_group?: boolean;
}

interface Resultado {
	channel: CanalApi;
	ts: string;
	user?: string;
	text?: string;
	permalink?: string;
}

async function emParalelo<T>(xs: T[], n: number, f: (x: T) => Promise<void>) {
	for (let i = 0; i < xs.length; i += n)
		await Promise.all(xs.slice(i, i + n).map(f));
}

const tipoDe = (c: CanalApi): TipoCanalSlack =>
	c.is_im
		? "im"
		: c.is_mpim
			? "mpim"
			: c.is_private || c.is_group
				? "group"
				: "channel";

/** search.messages não devolve thread_ts; vem no permalink. */
const fioDoLink = (link?: string) =>
	link ? (/[?&]thread_ts=(\d+\.\d+)/.exec(link)?.[1] ?? undefined) : undefined;

/** "after:" do Slack é por dia e exclusivo: pega o dia anterior. */
const diaAntes = (d: Date) =>
	new Date(d.getTime() - DIA_MS).toISOString().slice(0, 10);

class Equipe {
	equipe: EquipeSlack;
	api: ApiSlack;
	socket: SocketSlack | null = null;
	nomes = new Map<string, string>();
	canais = new Map<string, InfoCanal>();
	fios = new Set<string>();
	fiosNovos = new Map<string, Date>();
	ims = new Set<string>();
	buffer: MensagemRecebida[] = [];
	processando = new Set<Promise<void>>();
	trabalho: Promise<void> | null = null;
	recuperadoAte: Date | null = null;
	/** Fim da Varredura, guardado aqui até ir pro cursor no banco. */
	varreduraEm: string | null = null;

	tokenUsuario: string;
	tokenApp: string;
	/** Token do usuário recusado: fica parado até trocar o token. */
	erro: string | null = null;
	/** Fim da última leitura feita a pedido (vai pra sincronizada_em). */
	lidoEm: Date | null = null;

	constructor(equipe: EquipeSlack, tokenUsuario: string, tokenApp: string) {
		this.equipe = equipe;
		this.tokenUsuario = tokenUsuario;
		this.tokenApp = tokenApp;
		this.api = new ApiSlack(tokenUsuario);
	}

	async nome(usuario: string): Promise<string> {
		const salvo = this.nomes.get(usuario);
		if (salvo) return salvo;
		try {
			const r = await this.api.chamar<{
				user: {
					name: string;
					real_name?: string;
					profile?: { display_name?: string; real_name?: string };
				};
			}>("users.info", { user: usuario });
			const p = r.user.profile;
			const nome =
				p?.real_name || p?.display_name || r.user.real_name || r.user.name;
			this.nomes.set(usuario, nome);
			return nome;
		} catch {
			return usuario;
		}
	}

	async canal(id: string, dica?: string): Promise<InfoCanal> {
		const salvo = this.canais.get(id);
		if (salvo) return salvo;
		let info: InfoCanal = {
			tipo: (dica as TipoCanalSlack) ?? (id.startsWith("D") ? "im" : "channel"),
		};
		try {
			const r = await this.api.chamar<{ channel: CanalApi }>(
				"conversations.info",
				{ channel: id },
			);
			info = {
				tipo: tipoDe(r.channel),
				nome: r.channel.name,
				usuario: r.channel.user,
			};
		} catch (e) {
			if (e instanceof SessaoSlackInvalida) throw e;
		}
		this.canais.set(id, info);
		return info;
	}

	registrarFio(canal: string, fio: string, em: Date) {
		const k = chaveFio(canal, fio);
		if (!this.fios.has(k)) this.fiosNovos.set(k, em);
		this.fios.add(k);
	}

	/** Crua → MensagemRecebida, se interessar. Registra threads em que você escreveu. */
	async processar(
		c: Crua,
		dicaTipo?: string,
	): Promise<MensagemRecebida | null> {
		const info = await this.canal(c.channel, dicaTipo);
		const eu = this.equipe.eu;
		const m: MensagemSlack = {
			canal: c.channel,
			tipoCanal: info.tipo,
			canalNome: info.nome,
			ts: c.ts,
			fio: c.thread_ts,
			usuario: c.user,
			texto: c.text ?? "",
			subtipo: c.subtype,
			bot: !!c.bot_id && !c.user,
		};
		const emCanal = m.tipoCanal === "channel" || m.tipoCanal === "group";
		if (m.usuario === eu && emCanal)
			this.registrarFio(m.canal, m.fio ?? m.ts, new Date(Number(m.ts) * 1000));
		if (!interessa(m, this.equipe, this.fios)) return null;

		if (m.usuario) m.usuarioNome = await this.nome(m.usuario);
		if (m.tipoCanal === "im" && info.usuario)
			m.interlocutor = {
				id: info.usuario,
				nome: await this.nome(info.usuario),
			};
		const nomes: Record<string, string> = {};
		for (const [, id] of m.texto.matchAll(/<@([UW][A-Z0-9]+)>/g))
			if (id) nomes[id] = await this.nome(id);
		if (m.tipoCanal === "im" || m.tipoCanal === "mpim") this.ims.add(m.canal);
		return normalizarSlack(m, this.equipe, {
			nomes,
			participo:
				!!m.fio &&
				this.fios.has(chaveFio(m.canal, m.fio)) &&
				!mencionaUsuario(m.texto, eu),
		});
	}

	evento(e: EventoSlack) {
		if (e.type !== "message" || !e.channel || !e.ts) return;
		const p = this.processar(
			{
				channel: e.channel,
				user: e.user,
				bot_id: e.bot_id,
				text: e.text,
				ts: e.ts,
				thread_ts: e.thread_ts,
				subtype: e.subtype,
			},
			e.channel_type === "private_channel" ? "group" : e.channel_type,
		)
			.then((m) => {
				if (m) this.buffer.push(m);
			})
			.catch((erro) =>
				log("slack.evento_erro", { erro: String(erro).slice(0, 200) }),
			)
			.finally(() => this.processando.delete(p));
		this.processando.add(p);
	}

	/** Busca paginada (search.messages), limitada. */
	async buscar(q: string, paginas = 3): Promise<Resultado[]> {
		const r: Resultado[] = [];
		for (let page = 1; page <= paginas; page++) {
			const res = await this.api.chamar<{
				messages: { matches: Resultado[]; paging?: { pages?: number } };
			}>("search.messages", { query: q, count: 100, page, sort: "timestamp" });
			r.push(...res.messages.matches);
			if (page >= (res.messages.paging?.pages ?? 1)) break;
		}
		return r;
	}

	/** Lê DMs, menções e threads seus desde `desde`. `ims`: só essas DMs (recuperação). */
	async ler(desde: Date, ims?: string[]): Promise<MensagemRecebida[]> {
		const oldest = (desde.getTime() / 1000).toFixed(6);
		const cruas: { c: Crua; tipo?: string }[] = [];
		const eu = this.equipe.eu;

		// 1. DMs e grupos de DM.
		let dms: CanalApi[];
		if (ims) {
			dms = ims.map((id) => ({ id }));
		} else {
			dms = await this.api.paginar<CanalApi>(
				"users.conversations",
				"channels",
				{
					types: "im,mpim",
					exclude_archived: "true",
					limit: 200,
				},
			);
			for (const d of dms)
				this.canais.set(d.id, {
					tipo: d.is_mpim ? "mpim" : "im",
					nome: d.name,
					usuario: d.user,
				});
		}
		await emParalelo(dms, PARALELO, async (d) => {
			const ms = await this.api
				.paginar<Crua>(
					"conversations.history",
					"messages",
					{ channel: d.id, oldest, limit: 200 },
					MAX_POR_CONVERSA,
				)
				.catch((e) => {
					if (e instanceof SessaoSlackInvalida) throw e;
					return [] as Crua[];
				});
			for (const m of ms) cruas.push({ c: { ...m, channel: d.id } });
		});

		// 2. Menções em canais e 3. threads em que você escreveu.
		const depois = diaAntes(desde);
		const [mencoes, minhas] = await Promise.all([
			this.buscar(`<@${eu}> after:${depois}`),
			this.buscar(`from:<@${eu}> after:${depois}`),
		]);
		const fios = new Map<string, { canal: CanalApi; fio: string }>();
		for (const r of [...mencoes, ...minhas]) {
			if (r.channel.is_im || r.channel.is_mpim) continue;
			if (Number(r.ts) * 1000 < desde.getTime()) continue;
			if (!this.canais.has(r.channel.id))
				this.canais.set(r.channel.id, {
					tipo: tipoDe(r.channel),
					nome: r.channel.name,
				});
			const fio = fioDoLink(r.permalink);
			if (r.user === eu)
				fios.set(chaveFio(r.channel.id, fio ?? r.ts), {
					canal: r.channel,
					fio: fio ?? r.ts,
				});
			else
				cruas.push({
					c: {
						channel: r.channel.id,
						user: r.user,
						text: r.text,
						ts: r.ts,
						thread_ts: fio,
					},
				});
		}
		// Threads já conhecidos também (respostas que chegaram com a conexão caída).
		for (const k of this.fios) {
			const [canal = "", fio = ""] = k.split(":");
			if (Number(fio) * 1000 > desde.getTime() - diasVarredura() * DIA_MS)
				fios.set(k, { canal: { id: canal }, fio });
		}
		await emParalelo(
			[...fios.values()].slice(0, MAX_FIOS),
			PARALELO,
			async (f) => {
				const ms = await this.api
					.paginar<Crua>(
						"conversations.replies",
						"messages",
						{ channel: f.canal.id, ts: f.fio, oldest, limit: 200 },
						MAX_POR_CONVERSA,
					)
					.catch((e) => {
						if (e instanceof SessaoSlackInvalida) throw e;
						return [] as Crua[];
					});
				for (const m of ms)
					cruas.push({
						c: { ...m, channel: f.canal.id, thread_ts: m.thread_ts ?? f.fio },
					});
			},
		);

		// Ordem cronológica: as suas mensagens marcam os threads antes das respostas.
		cruas.sort((a, b) => Number(a.c.ts) - Number(b.c.ts));
		const vistos = new Set<string>();
		const r: MensagemRecebida[] = [];
		for (const { c, tipo } of cruas) {
			const id = idMensagemSlack(this.equipe.id, c.channel, c.ts, c.thread_ts);
			if (vistos.has(id)) continue;
			vistos.add(id);
			const m = await this.processar(c, tipo);
			if (m) r.push(m);
		}
		return r;
	}
}

/** Erros do Slack em português, pra tela Conectores. */
const ERRO_LEGIVEL: Record<string, string> = {
	invalid_auth: "Token inválido",
	not_authed: "Token vazio",
	token_revoked: "O token foi revogado no Slack",
	token_expired: "O token expirou",
	account_inactive: "A conta foi desativada",
	missing_scope: "Falta permissão no app",
};
const legivel = (codigo: string) => ERRO_LEGIVEL[codigo] ?? codigo;

export class ConectorSlack implements Enviador {
	#equipes = new Map<string, Equipe>();
	#avisouSemEquipe = false;

	/**
	 * Relê os workspaces do Keychain a cada ciclo: liga os novos, desliga os
	 * removidos e reinicia os que trocaram de token (Reconectar na Central).
	 */
	async #sincronizarEquipes(db: Db) {
		const lista = equipesSlack();
		const ids = new Set(lista.map((e) => e.id));
		for (const [id, e] of this.#equipes)
			if (!ids.has(id) && !e.trabalho) {
				e.socket?.parar();
				this.#equipes.delete(id);
				log("slack.equipe_removida", { equipe: e.equipe.nome });
			}
		for (const info of lista) {
			const usuario = lerSegredo(`slack.${info.id}.usuario`);
			const app = lerSegredo(`slack.${info.id}.app`);
			if (!usuario || !app) continue;
			const atual = this.#equipes.get(info.id);
			if (atual?.tokenUsuario === usuario && atual.tokenApp === app) {
				atual.equipe = info;
				continue;
			}
			// Token trocado: espera o trabalho em andamento acabar.
			if (atual?.trabalho) continue;
			atual?.socket?.parar();
			const e = new Equipe(info, usuario, app);
			if (atual) {
				e.fios = atual.fios;
				e.ims = atual.ims;
				e.varreduraEm = atual.varreduraEm;
			} else {
				const fios = await db
					.select()
					.from(t.fioParticipado)
					.where(
						and(
							eq(t.fioParticipado.fonte, "slack"),
							like(t.fioParticipado.conversaId, `${info.id}:%`),
							gt(t.fioParticipado.ultimaEm, new Date(Date.now() - 30 * DIA_MS)),
						),
					);
				for (const f of fios)
					e.fios.add(chaveFio(separarConversaSlack(f.conversaId).canal, f.fio));
			}
			e.socket = new SocketSlack(app, info.nome, (ev) => e.evento(ev));
			void e.socket.iniciar();
			this.#equipes.set(info.id, e);
			log(atual ? "slack.equipe_reconectada" : "slack.equipe_carregada", {
				equipe: info.nome,
			});
		}
	}

	async ciclo(db: Db, agora = new Date()) {
		await this.#sincronizarEquipes(db);
		if (this.#equipes.size === 0) {
			if (!this.#avisouSemEquipe)
				log("slack.sem_equipes", {
					dica: "Conecte um workspace na Central, em Conectores",
				});
			this.#avisouSemEquipe = true;
			await db.delete(t.conector).where(eq(t.conector.fonte, "slack"));
			return;
		}
		this.#avisouSemEquipe = false;
		const [[linha], contas] = await Promise.all([
			db.select().from(t.conector).where(eq(t.conector.fonte, "slack")),
			db
				.select()
				.from(t.contaConector)
				.where(eq(t.contaConector.fonte, "slack")),
		]);
		const cursor = JSON.parse(linha?.cursor ?? "{}") as Record<
			string,
			EstadoEquipe
		>;
		for (const e of this.#equipes.values()) cursor[e.equipe.id] ??= {};

		for (const e of this.#equipes.values()) {
			const estado = cursor[e.equipe.id] as EstadoEquipe;
			const conta = contas.find((c) => c.contaId === e.equipe.id);
			for (const id of estado.ims ?? []) e.ims.add(id);
			if (e.varreduraEm) estado.varredura ??= e.varreduraEm;
			if (e.erro || e.trabalho) continue;

			if (!estado.varredura) {
				// Varredura pode levar minutos: roda por fora do tick.
				const pedido = conta?.sincronizarPedidoEm ?? null;
				e.trabalho = this.#trabalho(db, e, "varredura", async () => {
					const desde = new Date(agora.getTime() - diasVarredura() * DIA_MS);
					const ms = filtrarVarreduraSlack(await e.ler(desde));
					const r = await ingerir(db, "slack", ms, { imediata: true });
					e.varreduraEm = new Date().toISOString();
					e.lidoEm = new Date();
					await this.#atenderPedido(db, e, pedido);
					log("slack.varredura_inicial", {
						equipe: e.equipe.nome,
						lidas: ms.length,
						...r,
					});
				});
				continue;
			}

			if (conta?.pausada) {
				// Pausado: o que chega é descartado; ao retomar, a Central pede leitura.
				e.buffer.splice(0);
				continue;
			}

			if (conta?.sincronizarPedidoEm) {
				const pedido = conta.sincronizarPedidoEm;
				const desde = new Date(
					(conta.sincronizadaEm?.getTime() ?? agora.getTime() - DIA_MS) -
						5 * 60_000,
				);
				e.trabalho = this.#trabalho(db, e, "sincronizar", async () => {
					const ms = await e.ler(desde, [...e.ims]);
					const r = await ingerir(db, "slack", ms);
					e.lidoEm = new Date();
					await this.#atenderPedido(db, e, pedido);
					log("slack.sincronizado", {
						equipe: e.equipe.nome,
						desde: desde.toISOString(),
						...r,
					});
				});
				continue;
			}

			const s = e.socket;
			if (
				s?.caiuEm &&
				s.conectadoDesde &&
				s.conectadoDesde.getTime() - s.caiuEm.getTime() > QUEDA_TOLERADA_MS &&
				(!e.recuperadoAte || e.recuperadoAte < s.conectadoDesde)
			) {
				const desde = new Date(s.caiuEm.getTime() - 5 * 60_000);
				const ate = s.conectadoDesde;
				e.trabalho = this.#trabalho(db, e, "recuperacao", async () => {
					const ms = await e.ler(desde, [...e.ims]);
					const r = await ingerir(db, "slack", ms);
					e.recuperadoAte = ate;
					log("slack.recuperado", {
						equipe: e.equipe.nome,
						desde: desde.toISOString(),
						...r,
					});
				});
			}
		}

		// Mensagens que chegaram pelo Socket Mode.
		const novas: MensagemRecebida[] = [];
		for (const e of this.#equipes.values()) {
			await Promise.allSettled([...e.processando]);
			const pausada = contas.find((c) => c.contaId === e.equipe.id)?.pausada;
			const chegaram = e.buffer.splice(0);
			if (!pausada) novas.push(...chegaram);
		}
		if (novas.length) {
			const r = await ingerir(db, "slack", novas);
			log("slack.ciclo", { lidas: novas.length, ...r });
		}
		await this.#salvarFios(db);
		await this.#salvarContas(db, contas, agora);

		for (const e of this.#equipes.values())
			(cursor[e.equipe.id] as EstadoEquipe).ims = [...e.ims].slice(-200);
		const equipes = [...this.#equipes.values()];
		const fora = equipes.filter((e) => e.erro || !e.socket?.conectadoDesde);
		const valores = {
			conta: equipes.map((e) => e.equipe.nome).join(", "),
			cursor: JSON.stringify(cursor),
			ultimaSincronizacao: agora,
			varreduraInicialEm: linha?.varreduraInicialEm ?? agora,
			ativo: fora.length < equipes.length,
			ultimoErro: fora.length
				? `Sem conexão com ${fora.map((e) => e.equipe.nome).join(", ")}`
				: null,
		};
		await db
			.insert(t.conector)
			.values({ fonte: "slack", ...valores })
			.onConflictDoUpdate({ target: t.conector.fonte, set: valores });
	}

	/** Estado de cada workspace pra tela Conectores (pausa e pedido são da Central). */
	async #salvarContas(
		db: Db,
		contas: (typeof t.contaConector.$inferSelect)[],
		agora: Date,
	) {
		for (const e of this.#equipes.values()) {
			const conta = contas.find((c) => c.contaId === e.equipe.id);
			const conectada = !e.erro && !!e.socket?.conectadoDesde;
			const emDia = conectada && !conta?.pausada && !conta?.sincronizarPedidoEm;
			const valores = {
				nome: e.equipe.nome,
				detalhe: e.equipe.dominio,
				conectada,
				erro: e.erro ?? (e.socket?.erro ? legivel(e.socket.erro) : null),
				sincronizadaEm: emDia
					? agora
					: (e.lidoEm ?? conta?.sincronizadaEm ?? null),
			};
			await db
				.insert(t.contaConector)
				.values({ fonte: "slack", contaId: e.equipe.id, ...valores })
				.onConflictDoUpdate({
					target: [t.contaConector.fonte, t.contaConector.contaId],
					set: valores,
				});
			e.lidoEm = null;
		}
	}

	/** Limpa o "Sincronizar agora" atendido, se a Central não pediu de novo depois. */
	async #atenderPedido(db: Db, e: Equipe, pedido: Date | null) {
		if (!pedido) return;
		await db
			.update(t.contaConector)
			.set({ sincronizarPedidoEm: null })
			.where(
				and(
					eq(t.contaConector.fonte, "slack"),
					eq(t.contaConector.contaId, e.equipe.id),
					// +1 ms: o banco guarda microssegundos, o Date só milissegundos.
					lte(
						t.contaConector.sincronizarPedidoEm,
						new Date(pedido.getTime() + 1),
					),
				),
			);
	}

	#trabalho(db: Db, e: Equipe, nome: string, f: () => Promise<void>) {
		return f()
			.catch(async (erro) => {
				const msg = erro instanceof Error ? erro.message : String(erro);
				log("slack.erro", {
					equipe: e.equipe.nome,
					etapa: nome,
					erro: msg.slice(0, 300),
				});
				await db
					.update(t.conector)
					.set({ ultimoErro: `${e.equipe.nome}: ${msg}`.slice(0, 500) })
					.where(eq(t.conector.fonte, "slack"))
					.catch(() => {});
				// Token do usuário inválido: para até a Central trocar o token.
				if (erro instanceof SessaoSlackInvalida) {
					e.erro = legivel(erro.codigo);
					e.socket?.parar();
				}
			})
			.finally(() => {
				e.trabalho = null;
			});
	}

	async #salvarFios(db: Db) {
		const linhas = [...this.#equipes.values()].flatMap((e) =>
			[...e.fiosNovos.entries()].map(([k, em]) => {
				const [canal = "", fio = ""] = k.split(":");
				return {
					fonte: "slack" as const,
					conversaId: `${e.equipe.id}:${canal}`,
					fio,
					ultimaEm: em,
				};
			}),
		);
		if (!linhas.length) return;
		await db.insert(t.fioParticipado).values(linhas).onConflictDoNothing();
		for (const e of this.#equipes.values()) e.fiosNovos.clear();
	}

	/** Responde como você: no thread da mensagem (ou direto, na DM). */
	async enviar(
		conversaId: string,
		mensagemId: string,
		texto: string,
	): Promise<{ mensagemId: string }> {
		const { equipe, canal, ts, fio } = separarIdMensagemSlack(mensagemId);
		const e = this.#equipes.get(equipe);
		if (!e || e.erro || conversaId !== `${equipe}:${canal}`)
			throw new EnvioImpossivel("workspace do Slack não está conectado");
		const thread = fioDaResposta(canal, ts, fio);
		try {
			const r = await e.api.chamar<{ ts: string }>(
				"chat.postMessage",
				{ channel: canal, text: escaparSlack(texto), thread_ts: thread },
				{ post: true, umaVez: true },
			);
			return { mensagemId: idMensagemSlack(equipe, canal, r.ts, thread) };
		} catch (erro) {
			const codigo = erro instanceof ErroSlack ? erro.codigo : null;
			if (nemConectou(erro) || (codigo && LIMITE_SLACK.has(codigo)))
				throw new EnvioNaoSaiu("sem conexão ou no limite de uso do Slack");
			if (codigo && !DUVIDOSO_SLACK.test(codigo))
				throw new EnvioImpossivel(codigo);
			throw erro;
		}
	}

	parar() {
		for (const e of this.#equipes.values()) e.socket?.parar();
	}
}
