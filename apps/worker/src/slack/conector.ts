import type { MensagemRecebida } from "@decidas/core";
import {
	abrirConta,
	type Conexao,
	concluirLeitura,
	falharLeitura,
	gravarAoVivo,
	informarConexao,
	type Leitura,
	leituraDevida,
	listarContas,
	type Problema,
} from "@decidas/core/central/estado-conector";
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
import { and, eq, gt, like } from "drizzle-orm";
import {
	type Enviador,
	EnvioImpossivel,
	EnvioNaoSaiu,
	nemConectou,
} from "../acoes.ts";
import { ingerir } from "../ingestao.ts";
import { log } from "../log.ts";
import { lerSegredo } from "../segredos.ts";
import {
	ApiSlack,
	ERROS_DE_SESSAO,
	ErroSlack,
	SessaoSlackInvalida,
} from "./api.ts";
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
const MAX_POR_CONVERSA = 2000;
const MAX_POR_CONVERSA_VARREDURA = 400;
/**
 * O tempo real pode perder mensagem sem avisar; de tempos em tempos o Conector
 * relê e confere. Sem conexão em tempo real, é a leitura que traz tudo.
 */
const INTERVALO_CONFERIR_MS = 30 * 60_000;
const INTERVALO_SEM_CONEXAO_MS = 5 * 60_000;
/** Ciclo parado por mais que isso: o Mac dormiu, e a conexão pode ter caído. */
const DORMIU_MS = 3 * 60_000;
/** A busca do Slack demora um pouco pra indexar. */
const MARGEM_MS = 15 * 60_000;
/** Conversas que não dá mais pra ler: pula, em vez de repetir a leitura toda. */
const SEM_ACESSO = new Set([
	"channel_not_found",
	"not_in_channel",
	"thread_not_found",
	"no_permission",
	"access_denied",
	"channel_is_limited_access",
	"method_not_supported_for_channel_type",
]);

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

const semAcesso = (e: unknown) =>
	e instanceof ErroSlack && SEM_ACESSO.has(e.codigo);
const vaziaSeSemAcesso = (e: unknown): Crua[] => {
	if (semAcesso(e)) return [];
	throw e;
};

class Equipe {
	equipe: EquipeSlack;
	api: ApiSlack;
	socket: SocketSlack | null = null;
	nomes = new Map<string, string>();
	canais = new Map<string, InfoCanal>();
	fios = new Set<string>();
	fiosNovos = new Map<string, Date>();
	buffer: MensagemRecebida[] = [];
	processando = new Set<Promise<void>>();
	trabalho: Promise<void> | null = null;
	/** Conexão cujo intervalo anterior já foi lido. */
	conexaoConferida = 0;

	tokenUsuario: string;
	tokenApp: string;
	/** Token do usuário recusado: fica parado até trocar o token. */
	erro: string | null = null;

	constructor(equipe: EquipeSlack, tokenUsuario: string, tokenApp: string) {
		this.equipe = equipe;
		this.tokenUsuario = tokenUsuario;
		this.tokenApp = tokenApp;
		this.api = new ApiSlack(tokenUsuario);
	}

	get alvo() {
		return { fonte: "slack" as const, contaId: this.equipe.id };
	}

	get conexao(): Conexao {
		const conectada = !!this.socket?.conectado && !this.erro;
		return { conectada, problema: this.#problema() };
	}

	/** O que há de errado com os tokens ou com a conexão em tempo real. */
	#problema(): Problema | null {
		if (this.erro) return { motivo: this.erro, precisaDeVoce: true };
		const erro = this.socket?.erro;
		if (!erro) return null;
		return ERROS_DE_SESSAO.has(erro)
			? { motivo: legivel(erro), precisaDeVoce: true }
			: { motivo: "Sem conexão com o Slack", precisaDeVoce: false };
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
			if (!semAcesso(e)) throw e;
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
	async buscar(q: string, paginas: number): Promise<Resultado[]> {
		const r: Resultado[] = [];
		for (let page = 1; page <= paginas; page++) {
			const res = await this.api.chamar<{
				messages: { matches: Resultado[]; paging?: { pages?: number } };
			}>("search.messages", { query: q, count: 100, page, sort: "timestamp" });
			r.push(...res.messages.matches);
			const total = res.messages.paging?.pages ?? 1;
			if (page >= total) break;
			if (page === paginas)
				log("slack.busca_cortada", { equipe: this.equipe.nome, total });
		}
		return r;
	}

	/** Lê DMs, menções e threads seus desde `desde`. Falha se alguma parte falhar. */
	async ler(desde: Date, varredura: boolean): Promise<MensagemRecebida[]> {
		const paginas = varredura ? 3 : 10;
		const maximo = varredura ? MAX_POR_CONVERSA_VARREDURA : MAX_POR_CONVERSA;
		const oldest = (desde.getTime() / 1000).toFixed(6);
		const cruas: { c: Crua; tipo?: string }[] = [];
		const eu = this.equipe.eu;

		// 1. DMs e grupos de DM.
		const dms = await this.api.paginar<CanalApi>(
			"users.conversations",
			"channels",
			{ types: "im,mpim", exclude_archived: "true", limit: 200 },
		);
		for (const d of dms)
			this.canais.set(d.id, {
				tipo: d.is_mpim ? "mpim" : "im",
				nome: d.name,
				usuario: d.user,
			});
		await emParalelo(dms, PARALELO, async (d) => {
			const ms = await this.api
				.paginar<Crua>(
					"conversations.history",
					"messages",
					{ channel: d.id, oldest, limit: 200 },
					maximo,
				)
				.catch(vaziaSeSemAcesso);
			for (const m of ms) cruas.push({ c: { ...m, channel: d.id } });
		});

		// 2. Menções em canais e 3. threads em que você escreveu.
		const depois = diaAntes(desde);
		const [mencoes, minhas] = await Promise.all([
			this.buscar(`<@${eu}> after:${depois}`, paginas),
			this.buscar(`from:<@${eu}> after:${depois}`, paginas),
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
		// Muitos: os threads mais novos primeiro.
		const recentes = [...fios.values()].sort(
			(a, b) => Number(b.fio) - Number(a.fio),
		);
		if (recentes.length > MAX_FIOS)
			log("slack.threads_cortados", {
				equipe: this.equipe.nome,
				total: recentes.length,
			});
		await emParalelo(recentes.slice(0, MAX_FIOS), PARALELO, async (f) => {
			const ms = await this.api
				.paginar<Crua>(
					"conversations.replies",
					"messages",
					{ channel: f.canal.id, ts: f.fio, oldest, limit: 200 },
					maximo,
				)
				.catch(vaziaSeSemAcesso);
			for (const m of ms)
				cruas.push({
					c: { ...m, channel: f.canal.id, thread_ts: m.thread_ts ?? f.fio },
				});
		});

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
	#ultimoCiclo: Date | null = null;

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
				e.fiosNovos = atual.fiosNovos;
				e.buffer = atual.buffer;
			} else {
				await abrirConta(db, e.alvo, {
					nome: info.nome,
					detalhe: info.dominio,
				});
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
		const dormiu =
			!!this.#ultimoCiclo &&
			agora.getTime() - this.#ultimoCiclo.getTime() > DORMIU_MS;
		this.#ultimoCiclo = agora;
		await this.#sincronizarEquipes(db);
		const contas = await listarContas(db, "slack");

		for (const e of this.#equipes.values()) {
			// Sem linha: a Central acabou de remover este workspace.
			const conta = contas.find((c) => c.contaId === e.equipe.id);
			if (!conta) continue;
			if (dormiu) e.conexaoConferida = -1;
			await this.#descarregar(db, e);

			const s = e.socket;
			const { conectada } = e.conexao;
			await informarConexao(db, e.alvo, e.conexao);
			if (e.trabalho || (e.erro && !conta.sincronizarPedidoEm)) continue;
			const leitura = leituraDevida(
				conta,
				{
					intervaloMs: conectada
						? INTERVALO_CONFERIR_MS
						: INTERVALO_SEM_CONEXAO_MS,
					jaPrecisa: conectada && s?.conexoes !== e.conexaoConferida,
				},
				agora,
			);
			// Pode levar minutos: roda por fora do ciclo.
			if (leitura)
				e.trabalho = this.#ler(db, e, leitura).finally(() => {
					e.trabalho = null;
				});
		}
		await this.#salvarFios(db);
	}

	/** Grava o que chegou em tempo real; se o banco falhar, fica pro próximo ciclo. */
	async #descarregar(db: Db, e: Equipe) {
		await Promise.allSettled([...e.processando]);
		const lote = [...e.buffer];
		if (lote.length === 0) return;
		const r = await gravarAoVivo(db, e.alvo, (tx) =>
			ingerir(tx, "slack", lote),
		);
		e.buffer.splice(0, lote.length);
		if (r) log("slack.ciclo", { equipe: e.equipe.nome, ...r });
	}

	/** Lê desde o último ponto gravado. */
	async #ler(db: Db, e: Equipe, leitura: Leitura) {
		const conexao = e.socket?.conexoes ?? 0;
		const { varredura, desde, varreduraEm, ignorarRespondidas, inicio } =
			leitura;
		const partida = desde
			? new Date(
					Math.max(desde.getTime() - MARGEM_MS, varreduraEm?.getTime() ?? 0),
				)
			: new Date(inicio.getTime() - diasVarredura() * DIA_MS);
		try {
			const lidas = await e.ler(partida, varredura);
			const voltou = e.erro !== null;
			e.erro = null;
			if (voltou) void e.socket?.iniciar();
			const r = await concluirLeitura(
				db,
				leitura,
				{ conexao: e.conexao },
				(tx) =>
					ingerir(
						tx,
						"slack",
						ignorarRespondidas ? filtrarVarreduraSlack(lidas) : lidas,
						{
							imediata: varredura,
						},
					),
			);
			e.conexaoConferida = conexao;
			log(
				!r
					? "slack.leitura_descartada"
					: varredura
						? "slack.varredura_inicial"
						: "slack.lido",
				{ equipe: e.equipe.nome, desde: partida.toISOString(), ...r },
			);
		} catch (erro) {
			const msg = erro instanceof Error ? erro.message : String(erro);
			log("slack.erro", { equipe: e.equipe.nome, erro: msg.slice(0, 300) });
			// Token do usuário inválido: para até a Central trocar o token.
			if (erro instanceof SessaoSlackInvalida) {
				e.erro = legivel(erro.codigo);
				e.socket?.parar();
			}
			await falharLeitura(
				db,
				leitura,
				e.erro
					? { motivo: e.erro, precisaDeVoce: true }
					: { motivo: `Não consegui ler: ${msg}`, precisaDeVoce: false },
				new Date(),
			).catch(() => {});
		}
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
