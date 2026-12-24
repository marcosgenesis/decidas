/*
 * Conversa entre o app do Mac (apps/mac) e o worker que ele supervisiona.
 * Vai pelo canal IPC do Node (`process.send`), que só existe quando quem
 * iniciou o worker foi o app; pelo launchd o worker roda como sempre.
 */

/** Uma Fonte que parou e precisa do usuário (login expirado, por exemplo). */
export interface ProblemaDeFonte {
	fonte: string;
	motivo: string;
}

/** O que o worker diz de si a cada ping. Nunca leva segredo nem mensagem. */
export interface EstadoWorker {
	pausado: boolean;
	/** Um ciclo de leitura está rodando agora. */
	lendo: boolean;
	/** ISO; null se ainda não terminou nenhuma leitura. */
	ultimaLeituraEm: string | null;
	problemas: ProblemaDeFonte[];
}

export type DoApp =
	| { tipo: "ping"; id: number }
	| { tipo: "pausar" }
	| { tipo: "retomar" }
	| { tipo: "ler-agora" };

export type DoWorker =
	| { tipo: "pronto"; estado: EstadoWorker }
	| { tipo: "pong"; id: number; estado: EstadoWorker };

/**
 * Códigos de saída que o supervisor sabe ler (sysexits.h). Qualquer outro é
 * queda e vale reiniciar.
 */
export const SAIDA_WORKER = {
	/** Outro worker já está lendo neste Mac (a trava estava ocupada). */
	outroWorker: 75,
	/** Falta configuração (hoje: DATABASE_URL). Reiniciar não resolve. */
	semConfiguracao: 78,
} as const;

/** Variável que o app põe no ambiente do worker para ele abrir o canal. */
export const VAR_APP = "DECIDAS_APP";
/** "1" quando o worker deve subir já pausado. */
export const VAR_PAUSADO = "DECIDAS_PAUSADO";
/** Caminho da trava; sem ela, o padrão em Application Support. */
export const VAR_TRAVA = "DECIDAS_TRAVA";

export function ehDoApp(x: unknown): x is DoApp {
	if (!x || typeof x !== "object") return false;
	const m = x as { tipo?: unknown; id?: unknown };
	switch (m.tipo) {
		case "ping":
			return typeof m.id === "number";
		case "pausar":
		case "retomar":
		case "ler-agora":
			return true;
		default:
			return false;
	}
}

export function ehDoWorker(x: unknown): x is DoWorker {
	if (!x || typeof x !== "object") return false;
	const m = x as { tipo?: unknown; id?: unknown; estado?: unknown };
	if (!m.estado || typeof m.estado !== "object") return false;
	if (m.tipo === "pronto") return true;
	return m.tipo === "pong" && typeof m.id === "number";
}
