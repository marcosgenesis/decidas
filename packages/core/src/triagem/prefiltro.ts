import type { MensagemRecebida } from "../dominio.ts";

export interface ContextoPrefiltro {
	/** Conversas (fonte:conversaId) que têm Pendência aberta. */
	conversasComPendencia: Set<string>;
	/** Conversas que o usuário pediu pra ignorar. */
	conversasIgnoradas: Set<string>;
}

export type Veredito =
	| { passa: true }
	| {
			passa: false;
			motivo:
				| "vazia"
				| "automatica"
				| "ignorada"
				| "grupo-sem-mencao"
				| "do-usuario-sem-compromisso";
	  };

/** Verbos/expressões em que o usuário se compromete a algo ("te mando amanhã"). */
const COMPROMISSO =
	/\b(te\s+(mando|envio|passo|aviso|retorno|respondo|ligo)|vou\s+(mandar|enviar|ver|fazer|olhar|revisar|passar|te)|mando\s+(amanh[ãa]|hoje|depois|j[áa])|deixa\s+comigo|pode\s+deixar|fico\s+de|j[áa]\s+j[áa]\s+(mando|envio)|at[ée]\s+(amanh[ãa]|hoje|segunda|ter[çc]a|quarta|quinta|sexta|s[áa]bado|domingo|o\s+fim\s+do\s+dia))\b/i;

export const chaveConversa = (m: Pick<MensagemRecebida, "origem">) =>
	`${m.origem.fonte}:${m.origem.conversaId}`;

/**
 * Filtro barato (sem IA) que decide se uma mensagem vale ir para a triagem.
 * Falso positivo aqui custa limite da assinatura; falso negativo custa uma
 * Pendência perdida — na dúvida, passa.
 */
export function prefiltrar(
	m: MensagemRecebida,
	ctx: ContextoPrefiltro,
): Veredito {
	if (!m.texto.trim()) return { passa: false, motivo: "vazia" };
	const conversa = chaveConversa(m);
	if (ctx.conversasIgnoradas.has(conversa))
		return { passa: false, motivo: "ignorada" };
	if (m.automatica) return { passa: false, motivo: "automatica" };
	if (m.doUsuario) {
		if (ctx.conversasComPendencia.has(conversa) || COMPROMISSO.test(m.texto))
			return { passa: true };
		return { passa: false, motivo: "do-usuario-sem-compromisso" };
	}
	if (m.emGrupo && !m.mencionaUsuario)
		return { passa: false, motivo: "grupo-sem-mencao" };
	return { passa: true };
}
