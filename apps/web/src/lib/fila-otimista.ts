import type { CentralVM, PendenciaVM } from "@decidas/core/central";

/*
 * O que você faz aparece na tela na hora; o servidor confirma depois.
 *
 * Cada ação vira uma Mudança aplicada por cima da última Central recebida. Ela
 * vale até chegar uma Central montada depois da confirmação: assim uma
 * resposta atrasada nunca traz de volta o que você acabou de resolver.
 */

export interface Mudanca {
	p: PendenciaVM;
	destino: "resolvida" | "adiada" | "fila" | "suspeitas";
	/** Num Desfazer, onde a Pendência estava contada. */
	antes?: "resolvida" | "adiada";
	/** Relógio do servidor quando gravou; sem isso, ainda está salvando. */
	em?: string;
}

export type Mudancas = ReadonlyMap<string, Mudanca>;

type Projecao = Pick<
	CentralVM,
	"fila" | "suspeitas" | "adiadas" | "resolvidasHoje"
>;

const vale = (m: Mudanca, central: CentralVM) => !m.em || central.agora <= m.em;

export function projetar(central: CentralVM, mudancas: Mudancas): Projecao {
	const vigentes = [...mudancas].filter(([, m]) => vale(m, central));
	const mexidas = new Set(vigentes.map(([id]) => id));
	const abertas = new Set(
		[...central.fila, ...central.suspeitas].map((p) => p.id),
	);
	const r: Projecao = {
		fila: central.fila.filter((p) => !mexidas.has(p.id)),
		suspeitas: central.suspeitas.filter((p) => !mexidas.has(p.id)),
		adiadas: central.adiadas,
		resolvidasHoje: central.resolvidasHoje,
	};
	for (const [id, m] of vigentes) {
		if (m.destino === "fila") r.fila.push(m.p);
		else if (m.destino === "suspeitas") r.suspeitas.push(m.p);
		// Só conta o que a Central recebida ainda não contou.
		else if (abertas.has(id)) contar(r, m.destino, 1);
		if (m.antes && !abertas.has(id)) contar(r, m.antes, -1);
	}
	return r;
}

function contar(r: Projecao, onde: "resolvida" | "adiada", n: number) {
	if (onde === "resolvida") r.resolvidasHoje += n;
	else r.adiadas += n;
}

/** A mais nova das duas: respostas podem chegar fora de ordem. */
export const maisNova = (a: CentralVM, b: CentralVM | null): CentralVM =>
	b && b.agora > a.agora ? b : a;

interface Estado {
	central: CentralVM | null;
	mudancas: Mudancas;
}

/** Fica fora do componente: trocar de tela não perde o que ainda está salvando. */
export function criarFilaOtimista(carregar: () => Promise<CentralVM>) {
	const vazio: Estado = { central: null, mudancas: new Map() };
	let estado = vazio;
	let salvando = 0;
	const ouvintes = new Set<() => void>();

	const gravar = (novo: Estado) => {
		estado = novo;
		for (const f of ouvintes) f();
	};

	function mudar(id: string, m: Mudanca | undefined) {
		const mudancas = new Map(estado.mudancas);
		if (m) mudancas.set(id, m);
		else mudancas.delete(id);
		gravar({ ...estado, mudancas });
	}

	/** Se falhar, fica a fila que já está na tela. */
	async function atualizar() {
		const nova = await carregar().catch(() => null);
		if (!nova) return;
		const central = maisNova(nova, estado.central);
		gravar({
			central,
			mudancas: new Map(
				[...estado.mudancas].filter(([, m]) => vale(m, central)),
			),
		});
	}

	/** Mostra a Mudança já; se o servidor recusar, volta ao que era e lança. */
	async function aplicar<R extends { em: string }>(
		m: Mudanca,
		salvar: () => Promise<R>,
	): Promise<R> {
		const { id } = m.p;
		const anterior = estado.mudancas.get(id);
		mudar(id, m);
		salvando++;
		try {
			const r = await salvar();
			mudar(id, { ...m, em: r.em });
			return r;
		} catch (e) {
			mudar(id, anterior);
			throw e;
		} finally {
			// Várias ações seguidas: recarrega uma vez, depois da última.
			if (--salvando === 0) void atualizar();
		}
	}

	return {
		aplicar,
		atualizar,
		salvando: () => salvando > 0,
		assinar(f: () => void) {
			ouvintes.add(f);
			return () => {
				ouvintes.delete(f);
			};
		},
		ler: () => estado,
		lerServidor: () => vazio,
	};
}
