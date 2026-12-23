import { opcoesAdiamento, proximoResumo } from "../agenda.ts";
import type { StatusPendencia, TipoFonte, TipoPendencia } from "../dominio.ts";
import { inicioDoDia } from "../fuso.ts";
import { ordenarPendencias } from "../prioridade.ts";
import { linkTelegram } from "../telegram/index.ts";
import type {
	ComandoConector,
	ConectoresVM,
	ConectorVM,
	RepoConectores,
} from "./conectores.ts";
import type {
	ComandoPessoas,
	ContatoVM,
	PessoasVM,
	RepoPessoas,
} from "./pessoas.ts";
import {
	AcaoNaoDesfeita,
	type CentralVM,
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
	criadaEm: Date;
	resolvidaEm: Date | null;
}

export function linkDaFonte(
	fonte: TipoFonte,
	conversaId: string,
	mensagemId: string,
): string | null {
	// Slack precisa do domínio do workspace: o link vem guardado na Pendência.
	if (fonte === "slack") return null;
	if (fonte === "gmail")
		return `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(conversaId)}`;
	return linkTelegram(conversaId, mensagemId);
}

export function paraVM(r: RegistroPendencia): PendenciaVM {
	return {
		id: r.id,
		tipo: r.tipo,
		status: r.status,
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
	extra: Pick<CentralVM, "fontes" | "demonstracao">,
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
		proximoResumo: proximoResumo(agora).toISOString(),
		opcoesAdiamento: opcoesAdiamento(agora).map((o) => ({
			rotulo: o.rotulo,
			ate: o.ate.toISOString(),
		})),
		agora: agora.toISOString(),
		demonstracao: extra.demonstracao,
	};
}

interface AcaoMemoria {
	id: string;
	pendenciaId: string;
	tipo: Comando["tipo"];
	texto: string | null;
	statusAnterior: StatusPendencia;
	adiadaAteAnterior: Date | null;
	executarApos: Date;
	versao: number;
	desfeita: boolean;
}

/** Repositório em memória: usado sem DATABASE_URL (demonstração) e nos testes. */
const chaveContato = (fonte: TipoFonte, id: string) => `${fonte}:${id}`;

interface PessoaMemoria {
	nome: string;
	vip: boolean;
	contatos: ContatoVM[];
}

export class RepoMemoria implements RepoCentral, RepoPessoas, RepoConectores {
	private readonly acoes = new Map<string, AcaoMemoria>();
	private conectores: ConectorVM[] | null = null;
	private seq = 0;

	private readonly registros: RegistroPendencia[];
	private readonly demonstracao: boolean;
	private readonly pessoas = new Map<string, PessoaMemoria>();
	private readonly silenciadas = new Map<
		string,
		{ fonte: TipoFonte; conversaId: string; nome: string; desde: Date }
	>();

	constructor(registros: RegistroPendencia[], demonstracao = true) {
		this.registros = registros;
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
			fontes: cs.map((c) => ({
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
		];
		return this.conectores;
	}

	async carregarConectores(
		agora: Date,
	): Promise<Omit<ConectoresVM, "bot" | "noMac">> {
		return {
			conectores: structuredClone(this.obterConectores(agora)),
			agora: agora.toISOString(),
			demonstracao: this.demonstracao,
		};
	}

	async idTelegram(): Promise<string | null> {
		return null;
	}

	async executarConector(cmd: ComandoConector, agora: Date): Promise<void> {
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

	async executar(cmd: Comando, agora: Date): Promise<ResultadoComando> {
		const p = this.registros.find((r) => r.id === cmd.pendenciaId);
		if (!p) throw new PendenciaNaoEncontrada(cmd.pendenciaId);
		const t = transicao(cmd, p.status, agora);
		const acao: AcaoMemoria = {
			id: `acao-${++this.seq}`,
			pendenciaId: p.id,
			tipo: cmd.tipo,
			texto: cmd.tipo === "responder" ? cmd.texto : null,
			statusAnterior: p.status,
			adiadaAteAnterior: p.adiadaAte,
			executarApos: t.executarApos,
			versao: (p.versao ?? 0) + 1,
			desfeita: false,
		};
		this.acoes.set(acao.id, acao);
		p.versao = acao.versao;
		p.status = t.novoStatus;
		p.adiadaAte = t.adiadaAte;
		p.resolvidaEm = t.resolvida ? agora : null;
		return { acaoId: acao.id, desfazerAte: t.executarApos.toISOString() };
	}

	async desfazer(acaoId: string, agora: Date): Promise<void> {
		const a = this.acoes.get(acaoId);
		if (!a) throw new AcaoNaoDesfeita("Ação não encontrada");
		const p = this.registros.find((r) => r.id === a.pendenciaId);
		if (!p) throw new PendenciaNaoEncontrada(a.pendenciaId);
		const status = a.desfeita
			? "desfeita"
			: a.tipo === "responder"
				? "pendente"
				: "executada";
		exigirDesfazivel({ ...a, status }, p.versao ?? 0, agora);
		Object.assign(p, estadoAnterior(a), {
			resolvidaEm: null,
			versao: a.versao - 1,
		});
		a.desfeita = true;
	}

	async preferir(pref: Preferencia): Promise<{ alvo: string }> {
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

	async executarPessoas(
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
