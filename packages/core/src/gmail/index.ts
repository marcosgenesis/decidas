import type { MensagemRecebida } from "../dominio.ts";

/*
 * Peças puras do Conector Gmail: converte a mensagem da API (format=full)
 * em MensagemRecebida, limpa citações e monta o e-mail de resposta.
 */

export interface ParteGmail {
	mimeType?: string;
	filename?: string;
	headers?: { name: string; value: string }[];
	body?: { data?: string; size?: number };
	parts?: ParteGmail[];
}

export interface MensagemGmail {
	id: string;
	threadId: string;
	labelIds?: string[];
	snippet?: string;
	internalDate: string;
	payload: ParteGmail;
}

export interface Endereco {
	nome: string;
	email: string;
}

/** Texto que vai para a triagem: o bastante pra entender o pedido. */
export const LIMITE_TEXTO_EMAIL = 4000;

const CATEGORIAS_AUTOMATICAS = new Set([
	"CATEGORY_PROMOTIONS",
	"CATEGORY_SOCIAL",
	"CATEGORY_UPDATES",
	"CATEGORY_FORUMS",
]);
const REMETENTE_AUTOMATICO =
	/(^|[._+-])(no[-_]?reply|do[-_]?not[-_]?reply|verify|notifica(tions?|coes|ções)|mailer-daemon|postmaster|bounces?|alerts?|news(letter)?)([._+-]|@)/i;

export function cabecalho(m: MensagemGmail, nome: string): string | undefined {
	const n = nome.toLowerCase();
	return m.payload.headers?.find((h) => h.name.toLowerCase() === n)?.value;
}

export function parseEndereco(valor: string): Endereco {
	const v = valor.trim();
	const m = /^(.*?)\s*<([^>]+)>$/.exec(v);
	if (m) {
		const nome = (m[1] ?? "").replace(/^"|"$/g, "").trim();
		const email = (m[2] ?? "").trim().toLowerCase();
		return { nome: nome || email, email };
	}
	return { nome: v.toLowerCase(), email: v.toLowerCase() };
}

/** Lista de endereços separados por vírgula, respeitando aspas. */
export function parseLista(valor: string | undefined): Endereco[] {
	if (!valor) return [];
	const partes: string[] = [];
	let atual = "";
	let aspas = false;
	for (const c of valor) {
		if (c === '"') aspas = !aspas;
		if (c === "," && !aspas) {
			partes.push(atual);
			atual = "";
		} else atual += c;
	}
	partes.push(atual);
	return partes.filter((p) => p.trim()).map(parseEndereco);
}

const decodificar = (data: string) =>
	Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString(
		"utf8",
	);

function htmlParaTexto(html: string): string {
	return html
		.replace(/<(style|script)[\s\S]*?<\/\1>/gi, "")
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
		.replace(/<[^>]+>/g, "")
		.replace(/&nbsp;/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'");
}

/** Corpo em texto: prefere text/plain; cai para HTML sem tags. Ignora anexos. */
export function extrairTexto(p: ParteGmail): string {
	const planos: string[] = [];
	const htmls: string[] = [];
	const visitar = (x: ParteGmail) => {
		if (x.filename) return;
		if (x.body?.data) {
			if (x.mimeType === "text/plain") planos.push(decodificar(x.body.data));
			else if (x.mimeType === "text/html") htmls.push(decodificar(x.body.data));
		}
		for (const filho of x.parts ?? []) visitar(filho);
	};
	visitar(p);
	if (planos.length) return planos.join("\n");
	return htmls.map(htmlParaTexto).join("\n");
}

const INICIO_CITACAO = [
	/^(On|Em)\s.+(wrote|escreveu):\s*$/,
	/^-{2,}\s*(Original Message|Mensagem original|Forwarded message|Mensagem encaminhada)\s*-{2,}/i,
	/^(De|From):\s.+$/,
	/^_{10,}$/,
];

/** Corta a parte citada da resposta e a assinatura "-- ". */
export function limparCitacao(texto: string): string {
	const linhas = texto.replace(/\r\n/g, "\n").split("\n");
	const r: string[] = [];
	for (const l of linhas) {
		const t = l.trim();
		if (t === "--") break;
		if (INICIO_CITACAO.some((re) => re.test(t))) break;
		if (t.startsWith(">")) continue;
		r.push(l.trimEnd());
	}
	return r
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

export function ehAutomatica(m: MensagemGmail, de: Endereco): boolean {
	if (m.labelIds?.some((l) => CATEGORIAS_AUTOMATICAS.has(l))) return true;
	if (REMETENTE_AUTOMATICO.test(de.email)) return true;
	if (cabecalho(m, "List-Unsubscribe")) return true;
	const auto = cabecalho(m, "Auto-Submitted");
	if (auto && auto.toLowerCase() !== "no") return true;
	return /^(bulk|junk|list)$/i.test(cabecalho(m, "Precedence") ?? "");
}

export function normalizarGmail(
	m: MensagemGmail,
	meuEmail: string,
): MensagemRecebida {
	const eu = meuEmail.toLowerCase();
	const de = parseEndereco(cabecalho(m, "From") ?? "");
	const para = parseLista(cabecalho(m, "To"));
	const copia = parseLista(cabecalho(m, "Cc"));
	const doUsuario = !!m.labelIds?.includes("SENT") || de.email === eu;
	const emGrupo = !!cabecalho(m, "List-Id");
	const outro = para.find((p) => p.email !== eu);
	const texto =
		limparCitacao(extrairTexto(m.payload)) || (m.snippet ?? "").trim();
	return {
		id: m.id,
		origem: { fonte: "gmail", conversaId: m.threadId, mensagemId: m.id },
		de: doUsuario ? "usuário" : de.nome,
		...(doUsuario ? {} : { deId: de.email }),
		doUsuario,
		...(doUsuario && outro
			? { interlocutor: { id: outro.email, nome: outro.nome } }
			: {}),
		enviadaEm: new Date(Number(m.internalDate)),
		texto: texto.slice(0, LIMITE_TEXTO_EMAIL),
		assunto: cabecalho(m, "Subject") ?? "(sem assunto)",
		emGrupo,
		mencionaUsuario:
			!emGrupo || [...para, ...copia].some((p) => p.email === eu),
		automatica: !doUsuario && ehAutomatica(m, de),
	};
}

/**
 * Varredura Inicial: em cada conversa, o que chegou antes da sua última
 * resposta provavelmente já foi tratado; suas mensagens ficam (Promessas).
 */
export function filtrarVarreduraPorConversa(
	ms: MensagemRecebida[],
): MensagemRecebida[] {
	const ultimaResposta = new Map<string, number>();
	for (const m of ms)
		if (m.doUsuario) {
			const k = m.origem.conversaId;
			ultimaResposta.set(
				k,
				Math.max(ultimaResposta.get(k) ?? 0, m.enviadaEm.getTime()),
			);
		}
	return ms.filter(
		(m) =>
			m.doUsuario ||
			m.enviadaEm.getTime() > (ultimaResposta.get(m.origem.conversaId) ?? 0),
	);
}

// --- Resposta ----------------------------------------------------------------

const base64url = (s: string | Buffer) =>
	Buffer.from(s)
		.toString("base64")
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");

/** RFC 2047 só quando precisa (acentos no assunto). */
const cabecalhoUtf8 = (s: string) =>
	/^[\x20-\x7e]*$/.test(s)
		? s
		: `=?UTF-8?B?${Buffer.from(s).toString("base64")}?=`;

export interface Resposta {
	para: string;
	assunto: string;
	inReplyTo?: string;
	references?: string;
	texto: string;
}

/** Assunto "Re: …" sem acumular "Re: Re:". */
export const assuntoResposta = (assunto: string) =>
	/^re:/i.test(assunto.trim()) ? assunto.trim() : `Re: ${assunto.trim()}`;

/** Destinatário da resposta: Reply-To > From; se a original é sua, o To. */
export function destinatarioResposta(
	m: MensagemGmail,
	meuEmail: string,
): string | null {
	const de = parseEndereco(cabecalho(m, "From") ?? "");
	if (de.email === meuEmail.toLowerCase()) {
		const outro = parseLista(cabecalho(m, "To")).find(
			(p) => p.email !== meuEmail.toLowerCase(),
		);
		// Nota para si mesmo: responde para você.
		return outro?.email ?? de.email;
	}
	const replyTo = parseLista(cabecalho(m, "Reply-To"))[0];
	return (replyTo ?? de).email || null;
}

/** Mensagem RFC 2822 em base64url, pronta para users.messages.send. */
export function montarRespostaRaw(r: Resposta): string {
	const linhas = [
		`To: ${r.para}`,
		`Subject: ${cabecalhoUtf8(assuntoResposta(r.assunto))}`,
		...(r.inReplyTo ? [`In-Reply-To: ${r.inReplyTo}`] : []),
		...(r.inReplyTo || r.references
			? [
					`References: ${[
						...new Set(
							[...(r.references ?? "").split(/\s+/), r.inReplyTo ?? ""].filter(
								Boolean,
							),
						),
					].join(" ")}`,
				]
			: []),
		"MIME-Version: 1.0",
		'Content-Type: text/plain; charset="UTF-8"',
		"Content-Transfer-Encoding: base64",
		"",
		Buffer.from(r.texto, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n"),
	];
	return base64url(linhas.join("\r\n"));
}
