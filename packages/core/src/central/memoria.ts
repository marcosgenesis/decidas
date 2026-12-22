import { opcoesAdiamento, proximoResumo } from "../agenda.ts";
import type { StatusPendencia, TipoFonte, TipoPendencia } from "../dominio.ts";
import { ordenarPendencias } from "../prioridade.ts";
import { linkTelegram } from "../telegram/index.ts";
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
	PendenciaNaoEncontrada,
	type PendenciaVM,
	type Preferencia,
	type RepoCentral,
	type ResultadoComando,
	SemContato,
} from "./tipos.ts";
import { estaNaFila, transicao } from "./transicao.ts";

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
	falhaEnvio?: string | null;
	/** Id de quem enviou (ou do interlocutor) na Fonte. */
	contatoId?: string | null;
	emGrupo?: boolean;
	silenciada?: boolean;
	criadaEm: Date;
	resolvidaEm: Date | null;
}

export function linkDaFonte(
	fonte: TipoFonte,
	conversaId: string,
	mensagemId: string,
): string {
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
		link: linkDaFonte(r.fonte, r.conversaId, r.mensagemId),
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
	const meiaNoite = new Date(agora);
	meiaNoite.setHours(0, 0, 0, 0);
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
	desfeita: boolean;
}

/** Repositório em memória: usado sem DATABASE_URL (demonstração) e nos testes. */
const chaveContato = (fonte: TipoFonte, id: string) => `${fonte}:${id}`;

interface PessoaMemoria {
	nome: string;
	vip: boolean;
	contatos: ContatoVM[];
}

export class RepoMemoria implements RepoCentral, RepoPessoas {
	private readonly acoes = new Map<string, AcaoMemoria>();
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
		return montarCentral(this.registros, agora, {
			demonstracao: this.demonstracao,
			fontes: [
				{
					fonte: "telegram",
					ativo: true,
					ultimaSincronizacao: agora.toISOString(),
					erro: null,
				},
				{
					fonte: "gmail",
					ativo: true,
					ultimaSincronizacao: agora.toISOString(),
					erro: null,
				},
			],
		});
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
			desfeita: false,
		};
		this.acoes.set(acao.id, acao);
		p.status = t.novoStatus;
		p.adiadaAte = t.adiadaAte;
		p.resolvidaEm = t.resolvida ? agora : null;
		return { acaoId: acao.id, desfazerAte: t.executarApos.toISOString() };
	}

	async desfazer(acaoId: string, agora: Date): Promise<void> {
		const a = this.acoes.get(acaoId);
		if (!a || a.desfeita) throw new AcaoNaoDesfeita("Ação não encontrada");
		if (a.tipo === "responder" && a.executarApos <= agora)
			throw new AcaoNaoDesfeita("A resposta já foi enviada");
		const p = this.registros.find((r) => r.id === a.pendenciaId);
		if (!p) throw new PendenciaNaoEncontrada(a.pendenciaId);
		p.status = a.statusAnterior;
		p.adiadaAte = a.adiadaAteAnterior;
		p.resolvidaEm = null;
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
