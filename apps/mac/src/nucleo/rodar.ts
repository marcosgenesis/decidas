import { execFile } from "node:child_process";

export interface Saida {
	/** null quando estourou o tempo ou nem abriu. */
	codigo: number | null;
	saida: string;
	estourou: boolean;
	/** O executável não abriu (ENOENT, EACCES). */
	naoAbriu: boolean;
}

export type Rodar = (
	bin: string,
	args: string[],
	o?: { timeoutMs?: number; env?: Record<string, string | undefined> },
) => Promise<Saida>;

/** Roda um comando com tempo máximo; nunca rejeita. */
export const rodar: Rodar = (bin, args, o = {}) =>
	new Promise((resolve) => {
		execFile(
			bin,
			args,
			{
				timeout: o.timeoutMs ?? 10_000,
				env: o.env,
				maxBuffer: 256 * 1024,
				killSignal: "SIGKILL",
			},
			(erro, stdout) => {
				const e = erro as (NodeJS.ErrnoException & { killed?: boolean }) | null;
				const naoAbriu = typeof e?.code === "string";
				resolve({
					codigo: e ? (typeof e.code === "number" ? e.code : null) : 0,
					saida: String(stdout ?? ""),
					estourou: !!e?.killed,
					naoAbriu,
				});
			},
		);
	});
