import type { MensagemRecebida, TipoPendencia } from "../dominio.ts";
import type { ResultadoTriagem } from "./resultado.ts";

/** Tamanho máximo de trecho guardado no banco (ADR 0003: nada de corpo inteiro). */
export const LIMITE_TRECHO = 280;

export const cortarTrecho = (texto: string) => {
	const t = texto.trim().replace(/\s+/g, " ");
	return t.length <= LIMITE_TRECHO ? t : `${t.slice(0, LIMITE_TRECHO - 1)}…`;
};

export interface NovaPendencia {
	mensagem: MensagemRecebida;
	tipo: TipoPendencia;
	titulo: string;
	trecho: string;
	prazo: Date | null;
	rascunhos: string[];
}

export interface PlanoTriagem {
	novas: NovaPendencia[];
	cobrancas: { pendenciaId: string; mensagem: MensagemRecebida }[];
	suspeitas: { pendenciaId: string; mensagem: MensagemRecebida }[];
	/** O que a IA devolveu e foi recusado, para log e calibração. */
	recusados: { motivo: string; item: unknown }[];
}

/**
 * Valida a resposta da triagem contra o lote: ids inventados, Cobrança vinda
 * do próprio usuário ou Resolução Suspeita vinda de terceiros são recusados.
 */
export function planejarTriagem(
	resultado: ResultadoTriagem,
	mensagens: MensagemRecebida[],
	pendenciasAbertas: ReadonlySet<string>,
): PlanoTriagem {
	const porId = new Map(mensagens.map((m) => [m.id, m]));
	const plano: PlanoTriagem = {
		novas: [],
		cobrancas: [],
		suspeitas: [],
		recusados: [],
	};
	const recusar = (motivo: string, item: unknown) =>
		plano.recusados.push({ motivo, item });

	for (const n of resultado.novas) {
		const m = porId.get(n.mensagem_id);
		if (!m) {
			recusar("mensagem fora do lote", n);
			continue;
		}
		const prazo = n.prazo ? new Date(n.prazo) : null;
		plano.novas.push({
			mensagem: m,
			tipo: n.tipo,
			titulo: n.titulo.trim(),
			trecho: cortarTrecho(n.trecho || m.texto),
			prazo: prazo && !Number.isNaN(prazo.getTime()) ? prazo : null,
			rascunhos: n.rascunhos
				.map((r) => r.trim())
				.filter(Boolean)
				.slice(0, 3),
		});
	}

	const cobradas = new Set<string>();
	for (const c of resultado.cobrancas) {
		const m = porId.get(c.mensagem_id);
		if (!m || !pendenciasAbertas.has(c.pendencia_id)) {
			recusar("id desconhecido", c);
		} else if (m.doUsuario) {
			recusar("cobrança vinda do usuário", c);
		} else if (!cobradas.has(c.pendencia_id)) {
			// Várias mensagens cobrando no mesmo lote contam como uma Cobrança.
			cobradas.add(c.pendencia_id);
			plano.cobrancas.push({ pendenciaId: c.pendencia_id, mensagem: m });
		}
	}

	const suspeitas = new Set<string>();
	for (const s of resultado.resolucoes_suspeitas) {
		const m = porId.get(s.mensagem_id);
		if (!m || !pendenciasAbertas.has(s.pendencia_id)) {
			recusar("id desconhecido", s);
		} else if (!m.doUsuario) {
			recusar("resolução suspeita sem resposta do usuário", s);
		} else if (!suspeitas.has(s.pendencia_id)) {
			suspeitas.add(s.pendencia_id);
			plano.suspeitas.push({ pendenciaId: s.pendencia_id, mensagem: m });
		}
	}

	return plano;
}
