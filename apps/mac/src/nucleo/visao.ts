import type { EstadoClaude } from "./claude.ts";
import type { WorkerDoLaunchd } from "./launchd.ts";
import type { Conta } from "./ligacao.ts";
import type { EstadoSupervisor } from "./supervisor.ts";

/*
 * O que o menu da barra mostra, tirado só do estado real (supervisor, worker,
 * Claude Code, launchd, conta). Nunca um "ok" fixo: sem sinal recente do
 * worker não é verde.
 *
 * Cores do design: verde lendo, cinza pausado (ou parado), laranja problema.
 */

export type Cor = "verde" | "cinza" | "laranja";

export type AcaoPrincipal =
	| "abrir-central"
	| "ligar-mac"
	| "entrar-claude"
	| "como-migrar";

export interface VisaoMenu {
	cor: Cor;
	titulo: string;
	detalhe: string;
	botao: { rotulo: string; acao: AcaoPrincipal };
	pausado: boolean;
	/** "Ler agora": só com o worker respondendo, sem pausa e sem leitura em curso. */
	podeLerAgora: boolean;
	lendoAgora: boolean;
	conta: Conta | null;
}

export interface EntradaVisao {
	supervisor: EstadoSupervisor;
	conta: Conta | null;
	claude: EstadoClaude | null;
	launchd: WorkerDoLaunchd | null;
	agora: number;
	/** Sem sinal do worker há mais que isso: não está respondendo. */
	silencioMaxMs: number;
}

const NOME_DA_FONTE: Record<string, string> = {
	telegram: "O Telegram",
	gmail: "O Gmail",
	slack: "O Slack",
	linear: "O Linear",
};

const ABRIR: VisaoMenu["botao"] = {
	rotulo: "Abrir o Decidas",
	acao: "abrir-central",
};

export function haQuanto(iso: string | null, agora: number): string {
	if (!iso) return "Ainda terminando a primeira leitura";
	const min = Math.floor((agora - new Date(iso).getTime()) / 60_000);
	if (min < 1) return "Última leitura agora há pouco";
	if (min < 60) return `Última leitura há ${min} min`;
	const h = Math.floor(min / 60);
	return `Última leitura há ${h} h`;
}

export function segundosAte(ms: number | null, agora: number): string {
	if (ms === null) return "";
	const s = Math.max(1, Math.ceil((ms - agora) / 1000));
	return s < 60 ? `${s} s` : `${Math.ceil(s / 60)} min`;
}

export function visaoDoMenu(e: EntradaVisao): VisaoMenu {
	const s = e.supervisor;
	const w = s.worker;
	const respondendo =
		s.fase === "rodando" &&
		w !== null &&
		s.ultimoSinalEm !== null &&
		e.agora - s.ultimoSinalEm <= e.silencioMaxMs;
	const base = {
		pausado: s.pausado,
		podeLerAgora: respondendo && !s.pausado && !w?.pausado && !w?.lendo,
		lendoAgora: respondendo && !!w?.lendo,
		conta: e.conta,
	};
	const problema = (
		titulo: string,
		detalhe: string,
		botao = ABRIR,
	): VisaoMenu => ({ ...base, cor: "laranja", titulo, detalhe, botao });

	if (!e.conta)
		return problema(
			"Este Mac ainda não está ligado",
			"Ligue à sua conta pra eu começar a ler",
			{ rotulo: "Ligar este Mac", acao: "ligar-mac" },
		);
	if (e.launchd?.carregado)
		return problema(
			"Worker antigo encontrado",
			"O do launchd ainda está lendo. Desligue ele pra eu assumir.",
			{ rotulo: "Ver como migrar", acao: "como-migrar" },
		);

	switch (s.fase) {
		case "parado":
		case "parando":
			return {
				...base,
				cor: "cinza",
				titulo: "Leitor desligado",
				detalhe: "Nada está sendo lido agora",
				botao: ABRIR,
			};
		case "iniciando":
			return {
				...base,
				cor: "cinza",
				titulo: "Ligando o leitor",
				detalhe: "Só um instante",
				botao: ABRIR,
			};
		case "bloqueado":
			return problema(
				"Outro leitor está rodando",
				s.motivo ?? "Outro Decidas já está lendo neste Mac",
			);
		case "sem-configuracao":
			return problema(
				"Falta conectar ao Decidas",
				"Este Mac ainda não sabe onde guardar o que lê",
			);
		case "esperando":
			return problema(
				"O leitor caiu",
				`Tento de novo em ${segundosAte(s.proximaTentativaEm, e.agora)}`,
			);
		case "rodando":
			break;
	}

	if (!respondendo)
		return problema(
			"O leitor não responde",
			"Vou reiniciar se continuar assim",
		);
	if (s.pausado || w?.pausado)
		return {
			...base,
			cor: "cinza",
			titulo: "Leitura pausada",
			detalhe: "O que chegar eu leio quando você retomar",
			botao: ABRIR,
		};
	if (e.claude?.tipo === "ausente")
		return problema(
			"Falta o Claude Code",
			"Sem ele eu leio, mas não separo o que é Pendência",
			{ rotulo: "Ver como instalar", acao: "entrar-claude" },
		);
	if (e.claude?.tipo === "deslogado")
		return problema(
			"O Claude Code pediu login",
			"Sem ele eu leio, mas não separo o que é Pendência",
			{ rotulo: "Entrar no Claude", acao: "entrar-claude" },
		);
	const p = w?.problemas[0];
	if (p)
		return problema(
			`${NOME_DA_FONTE[p.fonte] ?? p.fonte} precisa de você`,
			w.problemas.length > 1
				? `${p.motivo}. Mais ${w.problemas.length - 1} Fonte(s) com problema`
				: `${p.motivo}. As outras Fontes continuam`,
		);
	if (w?.lendo)
		return {
			...base,
			cor: "verde",
			titulo: "Lendo agora",
			detalhe: "Buscando o que chegou",
			botao: ABRIR,
		};
	return {
		...base,
		cor: "verde",
		titulo: "Lendo suas mensagens",
		detalhe: haQuanto(w?.ultimaLeituraEm ?? null, e.agora),
		botao: ABRIR,
	};
}
