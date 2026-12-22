import { opcoesAdiamento, proximoResumo } from "../agenda.ts";
import type { StatusPendencia, TipoFonte, TipoPendencia } from "../dominio.ts";
import { ordenarPendencias } from "../prioridade.ts";
import { linkTelegram } from "../telegram/index.ts";
import {
	AcaoNaoDesfeita,
	type CentralVM,
	type Comando,
	PendenciaNaoEncontrada,
	type PendenciaVM,
	type RepoCentral,
	type ResultadoComando,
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
export class RepoMemoria implements RepoCentral {
	private readonly acoes = new Map<string, AcaoMemoria>();
	private seq = 0;

	private readonly registros: RegistroPendencia[];
	private readonly demonstracao: boolean;

	constructor(registros: RegistroPendencia[], demonstracao = true) {
		this.registros = registros;
		this.demonstracao = demonstracao;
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
}
