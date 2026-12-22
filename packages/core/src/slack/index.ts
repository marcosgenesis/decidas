import type { MensagemRecebida } from "../dominio.ts";

/*
 * Slack (ADR 0005): um app interno por workspace, lendo como o usuário.
 * Aqui só o que é puro: ids, texto, links e normalização. O worker fala com a API.
 */

export interface EquipeSlack {
	/** team_id (T…). */
	id: string;
	nome: string;
	/** Subdomínio: <dominio>.slack.com. */
	dominio: string;
	/** user_id do usuário nesse workspace (U…). */
	eu: string;
}

export type TipoCanalSlack = "im" | "mpim" | "channel" | "group";

/** Mensagem como chega do Slack (evento ou histórico), já com nomes resolvidos. */
export interface MensagemSlack {
	canal: string;
	tipoCanal: TipoCanalSlack;
	canalNome?: string;
	ts: string;
	/** thread_ts, quando a mensagem está num thread. */
	fio?: string;
	usuario?: string;
	usuarioNome?: string;
	texto: string;
	subtipo?: string;
	bot?: boolean;
	/** Na DM, a outra pessoa. */
	interlocutor?: { id: string; nome: string };
}

/** Subtipos que são mensagem de gente; o resto (entrou no canal, editou…) é ignorado. */
const SUBTIPOS_OK = new Set(["thread_broadcast", "file_share", "me_message"]);

export const conversaIdSlack = (equipe: string, canal: string) =>
	`${equipe}:${canal}`;

export function separarConversaSlack(conversaId: string) {
	const [equipe = "", canal = ""] = conversaId.split(":");
	return { equipe, canal };
}

/** equipe:canal:ts[:fio] — o fio vai no id pra resposta cair no thread certo. */
export function idMensagemSlack(
	equipe: string,
	canal: string,
	ts: string,
	fio?: string,
): string {
	const base = `${equipe}:${canal}:${ts}`;
	return fio && fio !== ts ? `${base}:${fio}` : base;
}

export function separarIdMensagemSlack(id: string) {
	const [equipe = "", canal = "", ts = "", fio] = id.split(":");
	return { equipe, canal, ts, fio };
}

/**
 * Onde a resposta vai: no thread da mensagem; em canal, a mensagem solta
 * vira o início de um thread; em DM, responde direto.
 */
export function fioDaResposta(
	canal: string,
	ts: string,
	fio?: string,
): string | undefined {
	if (fio) return fio;
	return canal.startsWith("D") ? undefined : ts;
}

export function linkSlack(
	dominio: string,
	canal: string,
	ts: string,
	fio?: string,
): string {
	const base = `https://${dominio}.slack.com/archives/${canal}/p${ts.replace(".", "")}`;
	return fio && fio !== ts ? `${base}?thread_ts=${fio}&cid=${canal}` : base;
}

/** mrkdwn do Slack → texto legível (menções, canais, links, entidades). */
export function textoSlack(
	mrkdwn: string,
	nomes: Record<string, string> = {},
): string {
	return mrkdwn
		.replace(
			/<@([UW][A-Z0-9]+)(?:\|([^>]+))?>/g,
			(_, id: string, rot?: string) => `@${rot ?? nomes[id] ?? id}`,
		)
		.replace(
			/<#([CG][A-Z0-9]+)(?:\|([^>]*))?>/g,
			(_, id: string, rot?: string) => `#${rot || id}`,
		)
		.replace(/<!(here|channel|everyone)(?:\|[^>]*)?>/g, "@$1")
		.replace(
			/<!subteam\^[A-Z0-9]+(?:\|([^>]+))?>/g,
			(_, rot?: string) => rot ?? "@grupo",
		)
		.replace(/<!date\^[^|>]+\|([^>]+)>/g, "$1")
		.replace(/<(https?:\/\/[^|>]+)\|([^>]+)>/g, "$2 ($1)")
		.replace(/<(https?:\/\/[^>]+)>/g, "$1")
		.replace(/<mailto:([^|>]+)(?:\|[^>]+)?>/g, "$1")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&amp;/g, "&")
		.trim();
}

/** O Slack exige escapar só estes três ao enviar. */
export const escaparSlack = (texto: string) =>
	texto.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const mencionaUsuario = (mrkdwn: string, eu: string) =>
	mrkdwn.includes(`<@${eu}>`) || mrkdwn.includes(`<@${eu}|`);

/** Chave do thread pra saber se o usuário participa dele. */
export const chaveFio = (canal: string, fio: string) => `${canal}:${fio}`;

/**
 * Vale levar pra triagem? DMs sempre; em canal, só se menciona o usuário,
 * se é num thread em que ele escreveu, ou se é dele (Resolução Suspeita).
 */
export function interessa(
	m: MensagemSlack,
	equipe: EquipeSlack,
	fiosParticipados: ReadonlySet<string>,
): boolean {
	if (m.tipoCanal === "im" || m.tipoCanal === "mpim") return true;
	if (m.usuario === equipe.eu) return true;
	if (mencionaUsuario(m.texto, equipe.eu)) return true;
	return !!m.fio && fiosParticipados.has(chaveFio(m.canal, m.fio));
}

const LIMITE_TEXTO = 4000;

export function normalizarSlack(
	m: MensagemSlack,
	equipe: EquipeSlack,
	opcoes: { nomes?: Record<string, string>; participo?: boolean } = {},
): MensagemRecebida | null {
	if (m.subtipo && !SUBTIPOS_OK.has(m.subtipo)) return null;
	if (!m.usuario && !m.bot) return null;
	const emCanal = m.tipoCanal === "channel" || m.tipoCanal === "group";
	const doUsuario = m.usuario === equipe.eu;
	const id = idMensagemSlack(equipe.id, m.canal, m.ts, m.fio);
	const onde =
		m.tipoCanal === "im"
			? "DM"
			: m.tipoCanal === "mpim"
				? "Grupo de DM"
				: `#${m.canalNome ?? m.canal}`;
	return {
		id,
		origem: {
			fonte: "slack",
			conversaId: conversaIdSlack(equipe.id, m.canal),
			mensagemId: id,
		},
		de: doUsuario ? "usuário" : (m.usuarioNome ?? m.usuario ?? "bot"),
		...(m.usuario ? { deId: `${equipe.id}:${m.usuario}` } : {}),
		doUsuario,
		...(m.tipoCanal === "im" && m.interlocutor
			? {
					interlocutor: {
						id: `${equipe.id}:${m.interlocutor.id}`,
						nome: m.interlocutor.nome,
					},
				}
			: {}),
		enviadaEm: new Date(Number(m.ts) * 1000),
		texto: textoSlack(m.texto, opcoes.nomes).slice(0, LIMITE_TEXTO),
		assunto: `${onde} · ${equipe.nome}`,
		link: linkSlack(equipe.dominio, m.canal, m.ts, m.fio),
		emGrupo: emCanal,
		mencionaUsuario:
			!emCanal || mencionaUsuario(m.texto, equipe.eu) || !!opcoes.participo,
		automatica: !!m.bot || m.subtipo === "bot_message",
	};
}

/**
 * Varredura: em cada DM/thread, só o que chegou depois da última mensagem do
 * usuário ali (o que ele já respondeu não vira Pendência).
 */
export function filtrarVarreduraSlack(
	ms: MensagemRecebida[],
): MensagemRecebida[] {
	const chave = (m: MensagemRecebida) => {
		const { fio, ts } = separarIdMensagemSlack(m.origem.mensagemId);
		return `${m.origem.conversaId}:${m.emGrupo ? (fio ?? ts) : ""}`;
	};
	const ultima = new Map<string, number>();
	for (const m of ms)
		if (m.doUsuario)
			ultima.set(
				chave(m),
				Math.max(ultima.get(chave(m)) ?? 0, m.enviadaEm.getTime()),
			);
	return ms.filter(
		(m) => m.doUsuario || m.enviadaEm.getTime() > (ultima.get(chave(m)) ?? 0),
	);
}

/** Manifest do app (igual em todo workspace). */
export function manifestSlack(nome = "Decidas") {
	return {
		display_information: {
			name: nome,
			description: "Central pessoal de Pendências (lê e responde como você).",
			background_color: "#335cff",
		},
		oauth_config: {
			scopes: {
				user: [
					"channels:history",
					"groups:history",
					"im:history",
					"mpim:history",
					"channels:read",
					"groups:read",
					"im:read",
					"mpim:read",
					"search:read",
					"users:read",
					"team:read",
					"chat:write",
				],
			},
		},
		settings: {
			event_subscriptions: {
				user_events: [
					"message.channels",
					"message.groups",
					"message.im",
					"message.mpim",
				],
			},
			interactivity: { is_enabled: false },
			org_deploy_enabled: false,
			socket_mode_enabled: true,
			token_rotation_enabled: false,
		},
	};
}
