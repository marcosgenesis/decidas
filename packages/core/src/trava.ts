import {
	mkdirSync,
	readFileSync,
	renameSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/*
 * Trava de arquivo pra nunca haver dois workers lendo as mesmas Fontes neste
 * Mac (o do app e o do launchd, ou dois apps). O arquivo guarda o pid de quem
 * está lendo; se esse processo morreu sem soltar, a trava vale como livre.
 */

export function caminhoPadraoDaTrava(home = homedir()): string {
	return join(home, "Library", "Application Support", "Decidas", "worker.pid");
}

export interface Trava {
	readonly caminho: string;
	/** Solta só se ainda for nossa. */
	soltar(): void;
}

export type ResultadoTrava =
	| { ok: true; trava: Trava }
	| { ok: false; pid: number };

/** O processo existe (mesmo de outro usuário: EPERM ainda é vivo). */
export function processoVivo(pid: number): boolean {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (e) {
		return (e as NodeJS.ErrnoException).code === "EPERM";
	}
}

function lerPid(caminho: string): number | null {
	try {
		const n = Number.parseInt(readFileSync(caminho, "utf8").trim(), 10);
		return Number.isInteger(n) ? n : null;
	} catch {
		return null;
	}
}

/** Quem está com a trava agora, se alguém vivo estiver. */
export function donoDaTrava(caminho: string): number | null {
	const pid = lerPid(caminho);
	return pid !== null && processoVivo(pid) ? pid : null;
}

export function pegarTrava(
	caminho: string,
	{ pid = process.pid, vivo = processoVivo } = {},
): ResultadoTrava {
	mkdirSync(dirname(caminho), { recursive: true });
	for (let tentativa = 0; tentativa < 3; tentativa++) {
		try {
			// "wx": falha se já existe, então só um processo cria.
			writeFileSync(caminho, `${pid}\n`, { flag: "wx" });
			return { ok: true, trava: criarTrava(caminho, pid) };
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
		}
		const atual = lerPid(caminho);
		if (atual === pid) return { ok: true, trava: criarTrava(caminho, pid) };
		if (atual !== null && vivo(atual)) return { ok: false, pid: atual };
		// Dono morto (ou arquivo pela metade): tira do caminho com rename, que
		// é atômico; se outro processo tirou antes, a próxima volta resolve.
		try {
			renameSync(caminho, `${caminho}.${pid}.velha`);
			unlinkSync(`${caminho}.${pid}.velha`);
		} catch {}
	}
	const dono = lerPid(caminho);
	return { ok: false, pid: dono ?? -1 };
}

function criarTrava(caminho: string, pid: number): Trava {
	return {
		caminho,
		soltar() {
			if (lerPid(caminho) !== pid) return;
			try {
				unlinkSync(caminho);
			} catch {}
		},
	};
}
