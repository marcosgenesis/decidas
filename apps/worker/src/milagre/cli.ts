import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/*
 * Roda a CLI do Milagre (ADR 0008) contra o app aberto neste Mac. Ela já vem
 * dentro do app, sempre na mesma versão dele, então não há nada pra instalar.
 */

const APP = "/Applications/Milagre.app/Contents";
const TIMEOUT_MS = 45_000;
const MAX_SAIDA = 30 * 1024 * 1024;

/** O Milagre respondeu que não, ou nem respondeu. A mensagem vai pra tela. */
export class FalhaMilagre extends Error {
	/** Pode ter feito o que foi pedido, só não confirmou. */
	readonly incerta: boolean;
	constructor(motivo: string, incerta = false) {
		super(motivo);
		this.name = "FalhaMilagre";
		this.incerta = incerta;
	}
}

/** `rodar(["linear", "issues"], { fresh: false })` → o JSON da resposta. */
export type RodarMilagre = (
	comando: string[],
	entrada?: Record<string, unknown>,
) => Promise<unknown>;

function programa(): { bin: string; args: string[]; env: NodeJS.ProcessEnv } {
	const { MILAGRE_CLI } = process.env;
	if (MILAGRE_CLI) return { bin: MILAGRE_CLI, args: [], env: {} };
	const bin = `${APP}/MacOS/Milagre`;
	if (!existsSync(bin))
		throw new FalhaMilagre("Não achei o Milagre instalado neste Mac");
	return {
		bin,
		args: [
			`${APP}/Resources/app.asar/node_modules/@milagre/daemon/src/command.cjs`,
		],
		env: { ELECTRON_RUN_AS_NODE: "1" },
	};
}

/** Erros da CLI vêm em JSON; sem o app aberto, ela não acha o servidor. */
export function traduzirErro(stderr: string): string {
	let erro: { code?: string; message?: string } = {};
	try {
		erro = JSON.parse(stderr.trim().split("\n").at(-1) ?? "").error ?? {};
	} catch {}
	const msg = erro.message ?? stderr.trim().slice(0, 200);
	if (
		/ENOENT|ECONNREFUSED|ENOTCONN|not running|isn't running|no running/i.test(
			`${erro.code} ${msg}`,
		)
	)
		return "O Milagre não está aberto neste Mac";
	return msg ? `O Milagre respondeu: ${msg}` : "O Milagre não respondeu";
}

export const rodarMilagre: RodarMilagre = (comando, entrada) => {
	const { bin, args, env } = programa();
	const perfil =
		process.env.MILAGRE_DATA_DIR ??
		join(homedir(), "Library/Application Support/Milagre");
	return new Promise((resolve, reject) => {
		const filho = execFile(
			bin,
			[
				...args,
				"--data-dir",
				perfil,
				...comando,
				"--json",
				// Pela entrada padrão, o texto não aparece na lista de processos.
				...(entrada ? ["--input", "-"] : []),
			],
			{
				timeout: TIMEOUT_MS,
				maxBuffer: MAX_SAIDA,
				// Nada do .env do Decidas (senha do banco) vai pra outro programa.
				env: { HOME: homedir(), PATH: process.env.PATH, ...env },
			},
			(e, stdout, stderr) => {
				if (e)
					return reject(
						e.killed
							? new FalhaMilagre("O Milagre demorou demais pra responder", true)
							: new FalhaMilagre(traduzirErro(stderr || stdout || e.message)),
					);
				try {
					resolve(JSON.parse(stdout));
				} catch {
					reject(new FalhaMilagre("Não entendi a resposta do Milagre", true));
				}
			},
		);
		filho.stdin?.on("error", () => {});
		filho.stdin?.end(entrada ? JSON.stringify(entrada) : undefined);
	});
};
