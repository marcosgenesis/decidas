import { dirname, join } from "node:path";
import type { Rodar } from "./rodar.ts";

/*
 * O Claude Code está instalado e logado? (ADR 0004: a triagem usa o `claude`
 * do usuário, com a assinatura dele.)
 *
 * Um app aberto pelo Finder não herda o PATH do Terminal, então `which
 * claude` não basta. Procura primeiro onde os instaladores oficiais põem o
 * binário e, se não achar, pergunta ao shell de login do usuário.
 *
 * Login: `claude auth status` sai com 0 se logado e 1 se não (cli-reference
 * do Claude Code). O app só lê esse código; nunca lê nem guarda credencial
 * do Claude, e o login é sempre pelo fluxo da Anthropic (`claude auth login`).
 */

export type EstadoClaude =
	| { tipo: "logado"; caminho: string }
	| { tipo: "deslogado"; caminho: string }
	| { tipo: "ausente" }
	/** Achou, mas não deu pra saber se está logado (demorou, saída estranha). */
	| { tipo: "indeterminado"; caminho: string; motivo: string };

export interface Ambiente {
	home: string;
	/** Nome do usuário do macOS. Sem USER o `claude` não acha o próprio login no Keychain. */
	usuario: string;
	existe: (caminho: string) => boolean;
	rodar: Rodar;
	/** Shell de login do usuário ($SHELL); padrão zsh, o do macOS. */
	shell?: string;
}

/** Onde os jeitos oficiais (e os mais comuns) de instalar põem o `claude`. */
export function lugaresConhecidos(home: string): string[] {
	return [
		join(home, ".local", "bin", "claude"), // instalador nativo
		"/opt/homebrew/bin/claude", // Homebrew no Apple Silicon
		"/usr/local/bin/claude", // Homebrew no Intel, npm global antigo
		join(home, ".claude", "local", "claude"), // instalação local antiga
		join(home, ".npm-global", "bin", "claude"),
		join(home, ".volta", "bin", "claude"),
		join(home, ".bun", "bin", "claude"),
	];
}

export async function acharClaude(a: Ambiente): Promise<string | null> {
	for (const c of lugaresConhecidos(a.home)) if (a.existe(c)) return c;
	// Último recurso: o PATH que o Terminal do usuário teria.
	const r = await a.rodar(
		a.shell ?? "/bin/zsh",
		["-ilc", "command -v claude"],
		{
			timeoutMs: 5_000,
			env: { ...ambienteBase(a), PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
		},
	);
	if (r.codigo !== 0) return null;
	const linha = r.saida
		.split("\n")
		.map((l) => l.trim())
		.reverse()
		.find((l) => l.startsWith("/") && l.endsWith("/claude"));
	return linha && a.existe(linha) ? linha : null;
}

/** O mínimo que o `claude` precisa: casa e usuário (o login fica no Keychain dele). */
export function ambienteBase(a: Pick<Ambiente, "home" | "usuario">) {
	return { HOME: a.home, USER: a.usuario, LOGNAME: a.usuario };
}

/** PATH pro `claude` e pra quem ele chamar, sem depender do Terminal. */
export function pathComClaude(caminho: string | null): string {
	const base = "/usr/bin:/bin:/usr/sbin:/sbin";
	return caminho ? `${dirname(caminho)}:${base}` : base;
}

export async function detectarClaude(a: Ambiente): Promise<EstadoClaude> {
	const caminho = await acharClaude(a);
	if (!caminho) return { tipo: "ausente" };
	const r = await a.rodar(caminho, ["auth", "status"], {
		timeoutMs: 10_000,
		env: { ...ambienteBase(a), PATH: pathComClaude(caminho) },
	});
	if (r.codigo === 0) return { tipo: "logado", caminho };
	if (r.codigo === 1) return { tipo: "deslogado", caminho };
	return {
		tipo: "indeterminado",
		caminho,
		motivo: r.estourou
			? "o Claude Code demorou demais pra responder"
			: r.naoAbriu
				? "o Claude Code não abriu"
				: `o Claude Code respondeu com código ${r.codigo}`,
	};
}
