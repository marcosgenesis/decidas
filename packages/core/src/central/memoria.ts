import { opcoesAdiamento, proximoResumo } from "../agenda.ts";
import {
	type StatusPendencia,
	type TipoFonte,
	type TipoPendencia,
	temVariasContas,
} from "../dominio.ts";
import { inicioDoDia } from "../fuso.ts";
import { ordenarPendencias } from "../prioridade.ts";
import { linkTelegram } from "../telegram/index.ts";
import type {
	ComandoConector,
	ConectoresVM,
	ConectorVM,
	RepoConectores,
} from "./conectores.ts";
import {
	type HistoricoVM,
	type LinhaAcao,
	type LinhasHistorico,
	type LinhaToque,
	montarHistorico,
	type RepoHistorico,
} from "./historico.ts";
import {
	type ComandoMilagre,
	MILAGRE_DESLIGADO,
	MilagreRecusou,
	type MilagreVM,
	type RepoMilagre,
} from "./milagre-tipos.ts";
import type {
	ComandoPessoas,
	ContatoVM,
	PessoasVM,
	RepoPessoas,
} from "./pessoas.ts";
import {
	AcaoNaoDesfeita,
	type CentralVM,
	type ChatVM,
	type Comando,
	type FalhaEnvioVM,
	PendenciaNaoEncontrada,
	type PendenciaVM,
	type Preferencia,
	type RepoCentral,
	type ResultadoComando,
	SemContato,
} from "./tipos.ts";
import {
	type AlvoToque,
	alvoDaPreferencia,
	alvoDePessoas,
	alvoDoComando,
	alvoDoConector,
	alvoDoMilagre,
	type Relato,
	type Toque,
} from "./toque.ts";
import {
	estadoAnterior,
	estaNaFila,
	exigirDesfazivel,
	transicao,
} from "./transicao.ts";

/** Linha de Pendência como o repositório guarda (datas como Date). */
export interface RegistroPendencia {
	id: string;
	tipo: TipoPendencia;
	status: StatusPendencia;
	titulo: string;
	trecho: string;
	fonte: TipoFonte;
	conversaId: string;
	mensagemId: string;
	canal: string | null;
	pessoa: string;
	vip: boolean;
	prazo: Date | null;
	adiadaAte: Date | null;
	cobrancas: number;
	ultimaCobranca: { trecho: string; em: Date } | null;
	rascunhos: string[];
	respostaSuspeita: string | null;
	falhaEnvio?: FalhaEnvioVM | null;
	/** Link guardado na criação (Slack); senão é montado pelos ids. */
	link?: string | null;
	/** Id de quem enviou (ou do interlocutor) na Fonte. */
	contatoId?: string | null;
	emGrupo?: boolean;
	silenciada?: boolean;
	versao?: number;
	chat?: ChatVM | null;
	criadaEm: Date;
	resolvidaEm: Date | null;
}

export function linkDaFonte(
	fonte: TipoFonte,
	conversaId: string,
	mensagemId: string,
): string | null {
	// Slack e Linear dependem do workspace: o link vem guardado na Pendência.
	if (temVariasContas(fonte)) return null;
	if (fonte === "gmail")
		return `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(conversaId)}`;
	return linkTelegram(conversaId, mensagemId);
}

export function paraVM(r: RegistroPendencia): PendenciaVM {
	return {
		id: r.id,
		tipo: r.tipo,
		status: r.status,
		versao: r.versao ?? 0,
		titulo: r.titulo,
		trecho: r.trecho,
		fonte: r.fonte,
		canal: r.canal,
		pessoa: r.pessoa,
		vip: r.vip,
		prazo: r.prazo?.toISOString() ?? null,
		criadaEm: r.criadaEm.toISOString(),
		cobrancas: r.cobrancas,
		ultimaCobranca: r.ultimaCobranca
			? {
					trecho: r.ultimaCobranca.trecho,
					em: r.ultimaCobranca.em.toISOString(),
				}
			: null,
		rascunhos: r.rascunhos,
		respostaSuspeita: r.respostaSuspeita,
		falhaEnvio: r.falhaEnvio ?? null,
		link: r.link ?? linkDaFonte(r.fonte, r.conversaId, r.mensagemId),
		podeVip: !!r.contatoId,
		emGrupo: r.emGrupo ?? false,
		silenciada: r.silenciada ?? false,
		chat: r.chat ?? null,
	};
}

const ordenaveis = (lista: RegistroPendencia[]) =>
	lista.map((r) => ({
		r,
		prazo: r.prazo,
		cobrancas: r.cobrancas,
		pessoa: { vip: r.vip },
		criadaEm: r.criadaEm,
	}));

/** Monta a Central a partir dos registros; compartilhado pelos dois repositórios. */
export function montarCentral(
	registros: RegistroPendencia[],
	agora: Date,
	extra: Pick<CentralVM, "fontes" | "milagre" | "demonstracao">,
): CentralVM {
	const meiaNoite = inicioDoDia(agora);
	const fila = ordenarPendencias(
		ordenaveis(
			registros.filter((r) => estaNaFila(r.status, r.adiadaAte, agora)),
		),
		agora,
	).map((o) => paraVM(o.r));
	return {
		fila,
		suspeitas: registros.filter((r) => r.status === "suspeita").map(paraVM),
		adiadas: registros.filter(
			(r) => r.status === "adiada" && r.adiadaAte && r.adiadaAte > agora,
		).length,
		resolvidasHoje: registros.filter(
			(r) =>
				(r.status === "feita" || r.status === "descartada") &&
				r.resolvidaEm &&
				r.resolvidaEm >= meiaNoite,
		).length,
		fontes: extra.fontes,
		milagre: extra.milagre,
		proximoResumo: proximoResumo(agora).toISOString(),
		opcoesAdiamento: opcoesAdiamento(agora).map((o) => ({
			rotulo: o.rotulo,
			ate: o.ate.toISOString(),
		})),
		agora: agora.toISOString(),
		demonstracao: extra.demonstracao,
	};
}

type AcaoMemoria = LinhaAcao & { adiadaAteAnterior: Date | null };

const HISTORICO_VAZIO: LinhasHistorico = {
	toques: [],
	acoes: [],
	eventos: [],
	pendencias: [],
};

const linhaVazia = (alvo: AlvoToque, t: Relato["toque"]): LinhaToque => ({
	id: t.id,
	tipo: alvo.tipo,
	pendenciaId: alvo.pendenciaId ?? null,
	acaoId: alvo.acaoId ?? null,
	fonte: alvo.fonte ?? null,
	nome: alvo.nome ?? null,
	texto: alvo.texto ?? null,
	origem: "mac",
	dispositivo: t.dispositivo,
	versaoTela: t.versao,
	versaoServidor: null,
	tela: t.tela,
	banco: null,
	resultado: "aceita",
	erro: null,
	respostaPerdida: false,
	tocadoEm: new Date(t.em),
	recebidoEm: null,
	terminadoEm: null,
});

/** Repositório em memória: usado sem DATABASE_URL (demonstração) e nos testes. */
const chaveContato = (fonte: TipoFonte, id: string) => `${fonte}:${id}`;

interface PessoaMemoria {
	nome: string;
	vip: boolean;
	contatos: ContatoVM[];
}

export class RepoMemoria
	implements
		RepoCentral,
		RepoPessoas,
		RepoConectores,
		RepoHistorico,
		RepoMilagre
{
	private readonly toques: LinhaToque[] = [];
	private readonly historico: LinhasHistorico;
	private readonly acoes = new Map<string, AcaoMemoria>();
	private conectores: ConectorVM[] | null = null;
	private readonly milagre: MilagreVM = {
		ligado: false,
		conferindo: false,
		erro: null,
		disponiveis: [{ id: "demo-linear-2", nome: "Lumen Tech" }],
	};
	private seq = 0;

	private readonly registros: RegistroPendencia[];
	private readonly demonstracao: boolean;
	private readonly pessoas = new Map<string, PessoaMemoria>();
	private readonly silenciadas = new Map<
		string,
		{ fonte: TipoFonte; conversaId: string; nome: string; desde: Date }
	>();

	constructor(
		registros: RegistroPendencia[],
		demonstracao = true,
		historico = HISTORICO_VAZIO,
	) {
		this.registros = registros;
		this.historico = historico;
		this.demonstracao = demonstracao;
		for (const r of registros) {
			if (r.vip && r.contatoId)
				this.pessoas.set(chaveContato(r.fonte, r.contatoId), {
					nome: r.pessoa,
					vip: true,
					contatos: [{ fonte: r.fonte, identificador: r.contatoId }],
				});
		}
	}

	/** Recalcula vip/silenciada dos registros a partir das Pessoas e conversas. */
	private sincronizar() {
		const vips = new Set<string>();
		for (const p of this.pessoas.values())
			if (p.vip)
				for (const c of p.contatos)
					vips.add(chaveContato(c.fonte, c.identificador));
		for (const r of this.registros) {
			r.vip = !!r.contatoId && vips.has(chaveContato(r.fonte, r.contatoId));
			r.silenciada = this.silenciadas.has(chaveContato(r.fonte, r.conversaId));
		}
	}

	async carregar(agora: Date): Promise<CentralVM> {
		const cs = this.obterConectores(agora);
		return montarCentral(this.registros, agora, {
			demonstracao: this.demonstracao,
			milagre: this.milagre.ligado,
			fontes: cs
				.filter((c) => c.fonte !== "linear" || this.milagre.ligado)
				.map((c) => ({
					fonte: c.fonte,
					ativo: !c.pausado,
					ultimaSincronizacao: c.sincronizadoEm,
					erro:
						c.erro ??
						(c.contas.some((x) => x.erro)
							? `Problema em ${c.contas.filter((x) => x.erro).length} workspace`
							: null),
				})),
		});
	}

	private obterConectores(agora: Date): ConectorVM[] {
		if (this.conectores) return this.conectores;
		const ha = (min: number) =>
			new Date(agora.getTime() - min * 60_000).toISOString();
		const conta = (fonte: TipoFonte) =>
			this.registros.filter((r) => r.fonte === fonte).length;
		const base = {
			conectado: true,
			erro: null,
			pausado: false,
			sincronizando: false,
			contas: [],
		};
		this.conectores = [
			{
				...base,
				fonte: "telegram",
				conta: null,
				sincronizadoEm: ha(0),
				pendencias7d: conta("telegram"),
			},
			{
				...base,
				fonte: "gmail",
				conta: "voce@gmail.com",
				sincronizadoEm: ha(1),
				pendencias7d: conta("gmail"),
			},
			{
				...base,
				fonte: "slack",
				conta: null,
				sincronizadoEm: ha(0),
				pendencias7d: 30,
				contas: [
					{
						id: "T0DEMO1",
						nome: "Acme · Produto",
						detalhe: "acme-produto",
						conectada: true,
						erro: null,
						sincronizadaEm: ha(0),
						pausada: false,
						sincronizando: false,
						pendencias7d: 26,
					},
					{
						id: "T0DEMO2",
						nome: "Lumen Tech",
						detalhe: "lumentech",
						conectada: false,
						erro: "O token foi revogado no Slack",
						sincronizadaEm: ha(180),
						pausada: false,
						sincronizando: false,
						pendencias7d: 4,
					},
				],
			},
			{
				...base,
				fonte: "linear",
				conta: null,
				sincronizadoEm: ha(2),
				pendencias7d: conta("linear"),
				contas: [
					{
						id: "demo-linear",
						nome: "Acme",
						detalhe: null,
						conectada: true,
						erro: null,
						sincronizadaEm: ha(2),
						pausada: false,
						sincronizando: false,
						pendencias7d: conta("linear"),
					},
				],
			},
		];
		return this.conectores;
	}

	async carregarConectores(
		agora: Date,
	): Promise<Omit<ConectoresVM, "bot" | "noMac">> {
		return {
			conectores: structuredClone(this.obterConectores(agora)),
			milagre: structuredClone(this.milagre),
			agora: agora.toISOString(),
			demonstracao: this.demonstracao,
		};
	}

	async idTelegram(): Promise<string | null> {
		return null;
	}

	/** Guarda o toque como o banco guardaria, aceito ou recusado. */
	private async comRastro<R>(
		t: Toque | undefined,
		alvo: AlvoToque,
		f: () => Promise<R>,
	): Promise<R> {
		if (!t) return f();
		const a = this.acoes.get(alvo.acaoId ?? "");
		const p = this.registros.find(
			(r) => r.id === (alvo.pendenciaId ?? a?.pendenciaId),
		);
		const linha: LinhaToque = {
			...linhaVazia(alvo, t),
			pendenciaId: p?.id ?? null,
			origem: t.origem,
			versaoServidor: t.versaoServidor,
			recebidoEm: t.recebidoEm,
			banco: p ? { status: p.status, versao: p.versao ?? 0 } : null,
		};
		this.toques.push(linha);
		try {
			const r = await f();
			const { acaoId } = (r ?? {}) as Partial<ResultadoComando>;
			linha.acaoId = acaoId ?? linha.acaoId;
			if (linha.acaoId) linha.texto = null;
			return r;
		} catch (e) {
			linha.resultado = "recusada";
			linha.erro = {
				nome: e instanceof Error ? e.name : "Erro",
				mensagem: e instanceof Error ? e.message : String(e),
			};
			throw e;
		} finally {
			linha.terminadoEm = new Date();
		}
	}

	async relatar(
		relatos: Relato[],
		servidor: Pick<Toque, "origem" | "versaoServidor">,
	): Promise<void> {
		for (const r of relatos) {
			const ja = this.toques.find((t) => t.id === r.toque.id);
			if (ja) {
				if (ja.resultado === "aceita") ja.respostaPerdida = true;
				continue;
			}
			const p = this.registros.find((x) => x.id === r.alvo.pendenciaId);
			this.toques.push({
				...linhaVazia(r.alvo, r.toque),
				...servidor,
				pendenciaId: p?.id ?? null,
				banco: p ? { status: p.status, versao: p.versao ?? 0 } : null,
				resultado: r.erro.rede ? "nao_chegou" : "erro",
				erro: {
					nome: r.erro.rede ? "SemResposta" : "ErroNaTela",
					mensagem: r.erro.mensagem,
				},
				terminadoEm: new Date(r.erro.em),
			});
		}
	}

	async carregarHistorico(agora: Date, codigo?: string): Promise<HistoricoVM> {
		const acoes = [...this.acoes.values()].map((a): LinhaAcao => {
			// Na demonstração não há Mac enviando: finge que saiu.
			const saiu = a.status === "pendente" && a.executarApos <= agora;
			return saiu
				? {
						...a,
						status: "executada",
						primeiraTentativaEm: a.executarApos,
						executadaEm: new Date(a.executarApos.getTime() + 900),
					}
				: a;
		});
		const h = this.historico;
		const todas = montarHistorico(
			{
				toques: [...h.toques, ...this.toques],
				acoes: [...h.acoes, ...acoes],
				eventos: [
					...h.eventos,
					// O Chat da demonstração abre junto com o pedido.
					...this.toques
						.filter((t) => t.tipo === "abrir_chat" && t.resultado === "aceita")
						.map((t) => ({
							id: t.id,
							pendenciaId: t.pendenciaId,
							tipo: "chat_aberto",
							dados: { chat: t.id },
							criadoEm: t.terminadoEm ?? t.tocadoEm,
						})),
				],
				pendencias: [
					...h.pendencias,
					...this.registros.map((r) => ({ ...r, link: r.link ?? null })),
				],
			},
			agora,
		);
		return {
			acoes: codigo ? todas.filter((a) => a.id.startsWith(codigo)) : todas,
			agora: agora.toISOString(),
			demonstracao: this.demonstracao,
		};
	}

	executarConector(
		cmd: ComandoConector,
		agora: Date,
		toque?: Toque,
	): Promise<void> {
		if (cmd.tipo === "registrar_conta") return this.mudarConector(cmd, agora);
		return this.comRastro(toque, alvoDoConector(cmd), () =>
			this.mudarConector(cmd, agora),
		);
	}

	private async mudarConector(cmd: ComandoConector, agora: Date) {
		const c = this.obterConectores(agora).find((x) => x.fonte === cmd.fonte);
		if (!c) throw new Error(`Conector ${cmd.fonte} não existe`);
		const conta = cmd.contaId
			? c.contas.find((x) => x.id === cmd.contaId)
			: undefined;
		switch (cmd.tipo) {
			case "sincronizar":
				// Na demonstração a leitura é instantânea.
				if (conta) conta.sincronizadaEm = agora.toISOString();
				else c.sincronizadoEm = agora.toISOString();
				return;
			case "pausar":
				if (conta) conta.pausada = cmd.pausado;
				else c.pausado = cmd.pausado;
				return;
			case "remover_conta":
				if (conta && c.fonte === "linear")
					this.milagre.disponiveis.push({ id: conta.id, nome: conta.nome });
				c.contas = c.contas.filter((x) => x.id !== cmd.contaId);
				return;
			case "registrar_conta":
				c.contas = [
					...c.contas.filter((x) => x.id !== cmd.contaId),
					{
						id: cmd.contaId,
						nome: cmd.nome,
						detalhe: cmd.detalhe,
						conectada: true,
						erro: null,
						sincronizadaEm: agora.toISOString(),
						pausada: false,
						sincronizando: false,
						pendencias7d: conta?.pendencias7d ?? 0,
					},
				];
				return;
		}
	}

	executarMilagre(
		cmd: ComandoMilagre,
		agora: Date,
		toque?: Toque,
	): Promise<void> {
		return this.comRastro(toque, alvoDoMilagre(cmd), () =>
			this.mudarMilagre(cmd, agora),
		);
	}

	private async mudarMilagre(cmd: ComandoMilagre, agora: Date) {
		if (cmd.tipo === "ligar") {
			this.milagre.ligado = cmd.ligado;
			return;
		}
		if (!this.milagre.ligado) throw new MilagreRecusou(MILAGRE_DESLIGADO);
		if (cmd.tipo === "ler_workspace") {
			const w = this.milagre.disponiveis.find((x) => x.id === cmd.id);
			if (!w) throw new MilagreRecusou("Esse workspace não está no Milagre.");
			this.milagre.disponiveis = this.milagre.disponiveis.filter(
				(x) => x !== w,
			);
			return this.mudarConector(
				{
					tipo: "registrar_conta",
					fonte: "linear",
					contaId: w.id,
					nome: w.nome,
					detalhe: null,
				},
				agora,
			);
		}
		const p = this.registros.find((r) => r.id === cmd.pendenciaId);
		if (!p) throw new PendenciaNaoEncontrada(cmd.pendenciaId);
		// Na demonstração não há Mac pra abrir o Chat: finge que abriu.
		p.chat = { status: "aberto", link: "milagre://chat", erro: null };
	}

	executar(
		cmd: Comando,
		agora: Date,
		toque?: Toque,
	): Promise<ResultadoComando> {
		return this.comRastro(toque, alvoDoComando(cmd), () =>
			this.agir(cmd, agora),
		);
	}

	private async agir(cmd: Comando, agora: Date): Promise<ResultadoComando> {
		const p = this.registros.find((r) => r.id === cmd.pendenciaId);
		if (!p) throw new PendenciaNaoEncontrada(cmd.pendenciaId);
		const t = transicao(cmd, p.status, agora);
		const acao: AcaoMemoria = {
			id: `${(++this.seq).toString(16).padStart(6, "0")}-demo`,
			pendenciaId: p.id,
			tipo: cmd.tipo,
			status: cmd.tipo === "responder" ? "pendente" : "executada",
			texto: cmd.tipo === "responder" ? cmd.texto : null,
			adiarAte: t.adiadaAte,
			primeiraTentativaEm: null,
			erro: null,
			criadoEm: agora,
			executadaEm: cmd.tipo === "responder" ? null : agora,
			statusAnterior: p.status,
			adiadaAteAnterior: p.adiadaAte,
			executarApos: t.executarApos,
			versao: (p.versao ?? 0) + 1,
		};
		this.acoes.set(acao.id, acao);
		p.versao = acao.versao;
		p.status = t.novoStatus;
		p.adiadaAte = t.adiadaAte;
		p.resolvidaEm = t.resolvida ? agora : null;
		return { acaoId: acao.id, desfazerAte: t.executarApos.toISOString() };
	}

	desfazer(acaoId: string, agora: Date, toque?: Toque): Promise<void> {
		return this.comRastro(toque, { tipo: "desfazer", acaoId }, () =>
			this.voltar(acaoId, agora),
		);
	}

	private async voltar(acaoId: string, agora: Date): Promise<void> {
		const a = this.acoes.get(acaoId);
		if (!a) throw new AcaoNaoDesfeita("Ação não encontrada");
		const p = this.registros.find((r) => r.id === a.pendenciaId);
		if (!p) throw new PendenciaNaoEncontrada(a.pendenciaId);
		exigirDesfazivel(a, p.versao ?? 0, agora);
		Object.assign(p, estadoAnterior(a), {
			resolvidaEm: null,
			versao: a.versao - 1,
		});
		a.status = "desfeita";
	}

	preferir(pref: Preferencia, toque?: Toque): Promise<{ alvo: string }> {
		return this.comRastro(toque, alvoDaPreferencia(pref), () =>
			this.mudarPreferencia(pref),
		);
	}

	private async mudarPreferencia(pref: Preferencia): Promise<{ alvo: string }> {
		const p = this.registros.find((r) => r.id === pref.pendenciaId);
		if (!p) throw new PendenciaNaoEncontrada(pref.pendenciaId);
		if (pref.tipo === "vip") {
			if (!p.contatoId) throw new SemContato();
			await this.executarPessoas({
				tipo: "vip_contato",
				fonte: p.fonte,
				contatoId: p.contatoId,
				nome: p.pessoa,
				vip: pref.ativo,
			});
			return { alvo: p.pessoa };
		}
		const alvo = p.canal ?? p.pessoa;
		await this.executarPessoas({
			tipo: "silenciar",
			fonte: p.fonte,
			conversaId: p.conversaId,
			nome: alvo,
			ativo: pref.ativo,
		});
		return { alvo };
	}

	async carregarPessoas(): Promise<PessoasVM> {
		const vips = [...this.pessoas.entries()]
			.filter(([, p]) => p.vip)
			.map(([id, p]) => ({
				id,
				nome: p.nome,
				contatos: p.contatos,
				abertas: this.registros.filter(
					(r) =>
						["aberta", "adiada", "suspeita"].includes(r.status) &&
						p.contatos.some(
							(c) => c.fonte === r.fonte && c.identificador === r.contatoId,
						),
				).length,
			}));
		const vistos = new Set<string>();
		const candidatos = [...this.registros]
			.sort((a, b) => b.criadaEm.getTime() - a.criadaEm.getTime())
			.filter((r) => {
				if (!r.contatoId || r.vip) return false;
				const k = chaveContato(r.fonte, r.contatoId);
				if (vistos.has(k)) return false;
				vistos.add(k);
				return true;
			})
			.map((r) => ({
				fonte: r.fonte,
				contatoId: r.contatoId as string,
				nome: r.pessoa,
				ultima: r.criadaEm.toISOString(),
			}));
		return {
			vips,
			candidatos,
			silenciadas: [...this.silenciadas.values()]
				.sort((a, b) => b.desde.getTime() - a.desde.getTime())
				.map((c) => ({ ...c, desde: c.desde.toISOString() })),
		};
	}

	executarPessoas(
		cmd: ComandoPessoas,
		toque?: Toque,
	): Promise<{ pessoaId: string | null }> {
		const alvo = alvoDePessoas(cmd);
		if (cmd.tipo === "vip_pessoa")
			alvo.nome = this.pessoas.get(cmd.pessoaId)?.nome ?? null;
		return this.comRastro(toque, alvo, () => this.mudarPessoas(cmd));
	}

	private async mudarPessoas(
		cmd: ComandoPessoas,
	): Promise<{ pessoaId: string | null }> {
		let pessoaId: string | null = null;
		if (cmd.tipo === "vip_contato") {
			pessoaId =
				[...this.pessoas.entries()].find(([, p]) =>
					p.contatos.some(
						(c) => c.fonte === cmd.fonte && c.identificador === cmd.contatoId,
					),
				)?.[0] ?? chaveContato(cmd.fonte, cmd.contatoId);
			const atual = this.pessoas.get(pessoaId);
			this.pessoas.set(pessoaId, {
				nome: atual?.nome ?? cmd.nome,
				contatos: atual?.contatos ?? [
					{ fonte: cmd.fonte, identificador: cmd.contatoId },
				],
				vip: cmd.vip ?? true,
			});
		} else if (cmd.tipo === "vip_pessoa") {
			const p = this.pessoas.get(cmd.pessoaId);
			if (!p) throw new Error("Pessoa não encontrada");
			p.vip = cmd.vip;
			pessoaId = cmd.pessoaId;
		} else {
			const k = chaveContato(cmd.fonte, cmd.conversaId);
			if (cmd.ativo)
				this.silenciadas.set(k, {
					fonte: cmd.fonte,
					conversaId: cmd.conversaId,
					nome: cmd.nome,
					desde: new Date(),
				});
			else this.silenciadas.delete(k);
		}
		this.sincronizar();
		return { pessoaId };
	}
}
