import { join } from "node:path";
import type { Rodar } from "./rodar.ts";

/*
 * Detecta o worker antigo, que roda pelo launchd a partir do repositório
 * (apps/worker/launchd/instalar.sh). Só olha: nunca descarrega, para ou muda
 * o serviço. Desligar fica com a pessoa (docs/MIGRAR-DO-LAUNCHD.md).
 */

/** O rótulo que apps/worker/launchd/instalar.sh registra. */
export const ROTULO_DO_WORKER = "com.decidas.worker";

export interface WorkerDoLaunchd {
	/** Registrado no launchd desta sessão (com KeepAlive, volta se cair). */
	carregado: boolean;
	pid: number | null;
	/** O .plist está em ~/Library/LaunchAgents (sobe no próximo login). */
	instalado: boolean;
}

export async function detectarWorkerDoLaunchd(o: {
	rodar: Rodar;
	uid: number;
	home: string;
	existe: (caminho: string) => boolean;
	rotulo?: string;
}): Promise<WorkerDoLaunchd> {
	const rotulo = o.rotulo ?? ROTULO_DO_WORKER;
	const instalado = o.existe(
		join(o.home, "Library", "LaunchAgents", `${rotulo}.plist`),
	);
	// `print` só lê. Sai com erro (113) quando o serviço não está carregado.
	const r = await o.rodar(
		"/bin/launchctl",
		["print", `gui/${o.uid}/${rotulo}`],
		{
			timeoutMs: 5_000,
		},
	);
	if (r.codigo !== 0) return { carregado: false, pid: null, instalado };
	const pid = r.saida.match(/^\s*pid = (\d+)\s*$/m)?.[1];
	return { carregado: true, pid: pid ? Number(pid) : null, instalado };
}
