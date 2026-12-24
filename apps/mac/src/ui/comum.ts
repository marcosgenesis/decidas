import {
	LinkSquare02Icon,
	Logout01Icon,
	PauseIcon,
	PlayIcon,
	PowerIcon,
	RefreshIcon,
} from "@hugeicons/core-free-icons";

/* Peças comuns às telas do app: ícones, mascote e a ponte com o processo principal. */

type NoIcone = readonly [string, Record<string, string | number>];

const ICONES = {
	pausar: PauseIcon,
	retomar: PlayIcon,
	ligar: PowerIcon,
	lerAgora: RefreshIcon,
	sair: Logout01Icon,
	externo: LinkSquare02Icon,
} as unknown as Record<string, readonly NoIcone[]>;

export type NomeIcone =
	| "pausar"
	| "retomar"
	| "ligar"
	| "lerAgora"
	| "sair"
	| "externo";

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export function icone(nome: NomeIcone, tamanho = 18): string {
	const filhos = (ICONES[nome] ?? [])
		.map(([tag, attrs]) => {
			const a = Object.entries(attrs)
				.filter(([k]) => k !== "key")
				.map(([k, v]) => `${kebab(k)}="${String(v)}"`)
				.join(" ");
			return `<${tag} ${a}/>`;
		})
		.join("");
	return `<svg width="${tamanho}" height="${tamanho}" viewBox="0 0 24 24" fill="none" aria-hidden="true">${filhos}</svg>`;
}

/** Contorno do mascote; o mesmo do design, na barra vira glifo de uma cor só. */
export const CONTORNO =
	"M44 22.8H65.5V18.2C65.5 12.5 70.2 8 76.3 8C82.4 8 87 12.5 87 18.2V64.6C87 82 77.3 92 60 92H44C25 92 13.5 80.3 13.5 61.5V54.8C13.5 35.7 25.2 22.8 44 22.8Z";
export const ROSTO =
	"M47.7 39.8H56.4C66.4 39.8 71.4 46.1 71.4 56.5S66.4 73.3 56.4 73.3H47.7C37.7 73.3 32.5 67 32.5 56.5S37.7 39.8 47.7 39.8Z";

export function mascote(tamanho = 40): string {
	return `<svg width="${tamanho}" height="${tamanho}" viewBox="0 0 100 100" aria-hidden="true" class="mascote"><path fill="#C5FA00" d="${CONTORNO}"/><path fill="#FDFDFF" d="${ROSTO}"/><rect x="40.5" y="50.5" width="5.7" height="11.7" rx="2.85" fill="#0B0B0B"/><rect x="58.5" y="50.5" width="5.7" height="11.7" rx="2.85" fill="#0B0B0B"/></svg>`;
}

/** A ponte que o preload expõe (src/principal/preload.ts). */
export interface Ponte {
	enviar(canal: string, dado?: unknown): void;
	ao(canal: string, f: (dado: unknown) => void): void;
}

export const ponte = (globalThis as unknown as { decidas: Ponte }).decidas;

export const esc = (s: string) =>
	s.replace(
		/[&<>"']/g,
		(c) =>
			({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
				c
			] ?? c,
	);

export const $ = <T extends HTMLElement = HTMLElement>(sel: string) =>
	document.querySelector(sel) as T;
