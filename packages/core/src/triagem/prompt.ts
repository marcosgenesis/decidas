import type { MensagemRecebida } from "../dominio.ts";

export const PROMPT_TRIAGEM = `Você faz a triagem de mensagens para o Decidas, a central de Pendências de uma pessoa com TDAH (chamada de "usuário").

Uma Pendência é algo que exige ação do usuário:
- pedido: alguém espera que o usuário faça ou entregue algo;
- decisao: alguém espera que o usuário escolha entre alternativas;
- promessa: o próprio usuário se comprometeu a fazer algo ("te mando amanhã").
Mensagens que só mencionam o usuário, avisos, conversa social sem pedido, newsletters e notificações automáticas NÃO são Pendências. Na dúvida entre ser ou não, prefira não criar.
Em "exemplos_descartados" estão Pendências que o usuário descartou por não serem dele ou não importarem. Não crie Pendências parecidas com elas.

Cobrança: mensagem nova sobre uma Pendência aberta já existente (ex.: "e aí, conseguiu?"). Não crie Pendência nova; registre em cobrancas com o id da Pendência.
Resolução suspeita: o usuário respondeu, fora do Decidas, algo relacionado a uma Pendência aberta. Registre em resolucoes_suspeitas.

Para cada Pendência nova:
- titulo: curto, no infinitivo, do ponto de vista do usuário (ex.: "Mandar o relatório de churn pra Ana");
- prazo: ISO 8601 se a mensagem disser um, resolvendo datas relativas a partir da "referencia" do lote; senão null;
- trecho: trecho literal curto da mensagem;
- rascunhos: 2 a 3 respostas curtas em português, no tom que o usuário usa com aquela pessoa (use "estilo_usuario" quando houver). Em decisões, cada rascunho escolhe uma alternativa diferente. Nunca diga que algo segue em anexo: o Decidas não envia anexos.

Responda apenas com o JSON no schema.`;

export interface PendenciaAbertaResumo {
	id: string;
	titulo: string;
	pessoa: string | null;
	conversa: string;
}

export interface LoteTriagem {
	referencia: Date;
	pendenciasAbertas: PendenciaAbertaResumo[];
	mensagens: MensagemRecebida[];
	/** Pendências que o usuário descartou: exemplos do que NÃO criar. */
	descartadas?: { titulo: string; trecho: string }[];
	/** Últimas mensagens do usuário por conversa, para imitar o tom. */
	estiloPorConversa?: Record<string, string[]>;
}

/** Serializa o lote no formato que o prompt espera. */
export function montarEntrada(lote: LoteTriagem): string {
	return JSON.stringify({
		referencia: lote.referencia.toISOString(),
		pendencias_abertas: lote.pendenciasAbertas,
		...(lote.descartadas?.length
			? { exemplos_descartados: lote.descartadas }
			: {}),
		mensagens: lote.mensagens.map((m) => {
			const conversa = `${m.origem.fonte}:${m.origem.conversaId}`;
			return {
				id: m.id,
				fonte: m.origem.fonte,
				conversa,
				de: m.doUsuario ? "usuário" : m.de,
				quando: m.enviadaEm.toISOString(),
				...(m.assunto ? { assunto: m.assunto } : {}),
				...(m.emGrupo ? { grupo: true } : {}),
				texto: m.texto,
				...(lote.estiloPorConversa?.[conversa]?.length
					? { estilo_usuario: lote.estiloPorConversa[conversa] }
					: {}),
			};
		}),
	});
}
