import { spawn } from "node:child_process";
import { VAR_APP, VAR_PAUSADO, VAR_TRAVA } from "@decidas/core/mac";
import type { Lancar, ProcessoWorker } from "./supervisor.ts";

export interface OpcoesLancamento {
	/** Executável do Node. No app, o Node 26 embutido; nunca o do PATH. */
	node: string;
	/** Arquivo do worker (o empacotado, ou o falso nos testes). */
	script: string;
	/** Ambiente-base. Nada do ambiente do app vaza se não estiver aqui. */
	env: Record<string, string | undefined>;
	trava: string;
	cwd?: string;
	/** Descritor aberto pro log; sem ele, a saída é descartada. */
	saida?: number | "ignore" | "inherit";
}

export function lancadorDeNode(o: OpcoesLancamento): Lancar {
	return ({ pausado }) =>
		spawn(o.node, [o.script], {
			cwd: o.cwd,
			stdio: ["ignore", o.saida ?? "ignore", o.saida ?? "ignore", "ipc"],
			env: {
				...o.env,
				[VAR_APP]: "1",
				[VAR_PAUSADO]: pausado ? "1" : "0",
				[VAR_TRAVA]: o.trava,
			},
			// Mesmo grupo do app: se o app morrer de vez, o canal fecha e o
			// worker sai sozinho ("disconnect").
			detached: false,
			serialization: "json",
		}) as unknown as ProcessoWorker;
}
