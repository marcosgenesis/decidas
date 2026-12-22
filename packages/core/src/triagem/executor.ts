import { spawn } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type LoteTriagem, montarEntrada, PROMPT_TRIAGEM } from "./prompt.ts";
import {
	type ResultadoTriagem,
	resultadoTriagemJsonSchema,
	resultadoTriagemSchema,
} from "./resultado.ts";

export interface Triador {
	triar(lote: LoteTriagem): Promise<ResultadoTriagem>;
}

/** A assinatura bateu o limite de uso; a fila deve esperar até `ateAprox`. */
export class LimiteAtingido extends Error {
	readonly detalhe: string;
	readonly ateAprox: Date | null;

	constructor(detalhe: string, ateAprox: Date | null) {
		super(`Limite da assinatura atingido: ${detalhe}`);
		this.detalhe = detalhe;
		this.ateAprox = ateAprox;
	}
}

export class FalhaTriagem extends Error {}

export interface OpcoesClaude {
	/** Caminho do binário do Claude Code. */
	bin?: string;
	modelo?: string;
	timeoutMs?: number;
}

/** Saída de `claude -p --output-format json` (só os campos usados). */
interface SaidaClaude {
	is_error?: boolean;
	result?: string;
	structured_output?: unknown;
}

/**
 * Tria lotes chamando o Claude Code em modo não interativo com a assinatura do
 * usuário (ADR 0004). Roda num diretório vazio e sem ferramentas, MCP, skills
 * ou configurações do usuário. Não usar --bare: ele ignora o login da assinatura.
 */
export class TriadorClaudeCode implements Triador {
	private readonly opcoes: OpcoesClaude;

	constructor(opcoes: OpcoesClaude = {}) {
		this.opcoes = opcoes;
	}

	async triar(lote: LoteTriagem): Promise<ResultadoTriagem> {
		const cwd = await mkdtemp(join(tmpdir(), "decidas-triagem-"));
		const args = [
			"-p",
			"Faça a triagem deste lote (JSON na entrada).",
			"--system-prompt",
			PROMPT_TRIAGEM,
			"--json-schema",
			JSON.stringify(resultadoTriagemJsonSchema),
			"--output-format",
			"json",
			"--tools",
			"",
			"--strict-mcp-config",
			"--disable-slash-commands",
			"--setting-sources",
			"",
			"--no-session-persistence",
			"--model",
			this.opcoes.modelo ?? "sonnet",
		];
		const bruto = await rodar(
			this.opcoes.bin ?? "claude",
			args,
			montarEntrada(lote),
			cwd,
			this.opcoes.timeoutMs ?? 180_000,
		);
		return interpretarSaida(bruto);
	}
}

export function interpretarSaida(bruto: string): ResultadoTriagem {
	let saida: SaidaClaude;
	try {
		saida = JSON.parse(bruto);
	} catch {
		throw new FalhaTriagem(
			`Saída do claude não é JSON: ${bruto.slice(0, 200)}`,
		);
	}
	if (saida.is_error) {
		const msg = saida.result ?? "erro desconhecido";
		if (/limit|rate|usage/i.test(msg))
			throw new LimiteAtingido(msg, extrairReset(msg));
		throw new FalhaTriagem(msg);
	}
	const parsed = resultadoTriagemSchema.safeParse(saida.structured_output);
	if (!parsed.success)
		throw new FalhaTriagem(
			`structured_output inválido: ${parsed.error.message}`,
		);
	return parsed.data;
}

/** Tenta achar um horário de reset na mensagem ("resets 3pm", "reset at 15:00"). */
function extrairReset(msg: string): Date | null {
	const m = msg.match(/reset[s]?\D{0,10}(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
	if (!m) return null;
	let hora = Number(m[1]);
	if (m[3]?.toLowerCase() === "pm" && hora < 12) hora += 12;
	if (m[3]?.toLowerCase() === "am" && hora === 12) hora = 0;
	const d = new Date();
	d.setHours(hora, Number(m[2] ?? 0), 0, 0);
	if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1);
	return d;
}

function rodar(
	bin: string,
	args: string[],
	entrada: string,
	cwd: string,
	timeoutMs: number,
): Promise<string> {
	return new Promise((resolve, reject) => {
		const filho = spawn(bin, args, { cwd, stdio: ["pipe", "pipe", "pipe"] });
		let out = "";
		let err = "";
		const timer = setTimeout(() => {
			filho.kill("SIGINT");
			reject(new FalhaTriagem(`claude -p passou de ${timeoutMs} ms`));
		}, timeoutMs);
		filho.stdout.on("data", (c) => {
			out += c;
		});
		filho.stderr.on("data", (c) => {
			err += c;
		});
		filho.on("error", (e) => {
			clearTimeout(timer);
			reject(new FalhaTriagem(`não consegui rodar ${bin}: ${e.message}`));
		});
		filho.on("close", (code) => {
			clearTimeout(timer);
			// Com --output-format json, erros como limite de uso vêm no stdout.
			if (out.trim()) resolve(out);
			else
				reject(
					new FalhaTriagem(`claude saiu com ${code}: ${err.slice(0, 300)}`),
				);
		});
		filho.stdin.end(entrada);
	});
}
