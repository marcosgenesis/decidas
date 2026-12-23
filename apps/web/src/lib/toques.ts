import type {
	AlvoToque,
	PendenciaVM,
	Relato,
	ToqueTela,
} from "@decidas/core/central";
import { VERSAO_SITE } from "./versao";

/*
 * Cada clique vai junto do pedido, e o servidor grava aceito ou recusado. O que
 * ele não tem como saber é do clique que nem chegou: por isso o navegador
 * guarda cada um até ter resposta, e conta depois os que deram erro.
 */

/** Um pedido sem resposta há tanto tempo é de uma aba que fechou no meio. */
const ABANDONADO_MS = 60_000;
const MAXIMO = 50;

export interface Gaveta {
	ler(): string | null;
	gravar(v: string): void;
}

type Guardado = Omit<Relato, "erro"> & { erro: Relato["erro"] | null };

/** `crypto.randomUUID` não existe em http fora do localhost. */
const novoId = () =>
	"10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => {
		const n = Number(c);
		const sorte = crypto.getRandomValues(new Uint8Array(1))[0] ?? 0;
		return (n ^ (sorte & (15 >> (n / 4)))).toString(16);
	});

/** `carregadaEm`: quando foi montada a Central que está na tela. */
export function novoToque(p?: PendenciaVM, carregadaEm?: string): ToqueTela {
	return {
		id: novoId(),
		em: new Date().toISOString(),
		dispositivo: matchMedia("(max-width: 767px)").matches
			? "celular"
			: "computador",
		versao: VERSAO_SITE,
		tela:
			p && carregadaEm
				? { status: p.status, versao: p.versao, em: carregadaEm }
				: null,
	};
}

const mensagemDe = (e: unknown) =>
	(e instanceof Error ? e.message : String(e)).slice(0, 300);

export function criarRegistroDeToques(
	gaveta: Gaveta,
	contar: (relatos: Relato[]) => Promise<unknown>,
) {
	let contando = false;

	function ler(): Guardado[] {
		try {
			const v = JSON.parse(gaveta.ler() ?? "[]");
			return Array.isArray(v) ? v : [];
		} catch {
			return [];
		}
	}
	// Sem espaço ou em aba anônima, só se perde o relato: a ação segue.
	function gravar(lista: Guardado[]) {
		try {
			gaveta.gravar(JSON.stringify(lista.slice(-MAXIMO)));
		} catch {}
	}
	const tirar = (ids: Set<string>) =>
		gravar(ler().filter((g) => !ids.has(g.toque.id)));

	/** Conta ao servidor o que deu erro. Se não der agora, fica pra próxima. */
	async function relatar() {
		if (contando) return;
		const agora = Date.now();
		const prontos = ler().flatMap((g): Relato[] => {
			if (g.erro) return [{ ...g, erro: g.erro }];
			if (agora - Date.parse(g.toque.em) < ABANDONADO_MS) return [];
			const erro = {
				mensagem: "A aba fechou antes da resposta",
				em: g.toque.em,
				rede: true,
			};
			return [{ ...g, erro }];
		});
		if (!prontos.length) return;
		contando = true;
		try {
			await contar(prontos);
			tirar(new Set(prontos.map((r) => r.toque.id)));
		} catch {
		} finally {
			contando = false;
		}
	}

	/** Faz o pedido levando o toque. O erro segue pra quem chamou. */
	async function tocar<R>(
		toque: ToqueTela,
		alvo: AlvoToque,
		pedir: (toque: ToqueTela) => Promise<R>,
	): Promise<R> {
		gravar([...ler(), { toque, alvo, erro: null }]);
		try {
			const r = await pedir(toque);
			tirar(new Set([toque.id]));
			void relatar();
			return r;
		} catch (e) {
			const erro = {
				mensagem: mensagemDe(e),
				em: new Date().toISOString(),
				// O fetch só lança TypeError quando não houve resposta.
				rede: e instanceof TypeError,
			};
			gravar(ler().map((g) => (g.toque.id === toque.id ? { ...g, erro } : g)));
			void relatar();
			throw e;
		}
	}

	return { tocar, relatar };
}
