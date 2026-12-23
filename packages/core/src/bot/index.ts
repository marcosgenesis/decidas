import { HORARIOS_RESUMO } from "../agenda.ts";
import type { CentralVM, PendenciaVM } from "../central/tipos.ts";
import type { StatusAcao, TipoFonte } from "../dominio.ts";
import { haQuanto, nomeFonte, rotuloPrazo } from "../formato.ts";

/*
 * Mensagens do Bot (Resumo, Alerta, cartão da Pendência) e o código dos
 * botões. Tudo puro; o worker só envia. Texto em HTML do Telegram.
 */

/** Resumo atrasado (Mac dormiu) ainda sai se estiver dentro desta folga. */
export const ATRASO_MAX_RESUMO_MS = 3 * 60 * 60 * 1000;
const NO_RESUMO = 3;
const LIMITE_TRECHO_BOT = 160;
const LIMITE_RASCUNHO_BOTAO = 40;

export interface Botao {
	texto: string;
	dados: string;
}

export interface MensagemBot {
	html: string;
	botoes: Botao[][];
}

// --- Agenda ---------------------------------------------------------------

const ehDiaUtil = (d: Date) => d.getDay() >= 1 && d.getDay() <= 5;

/** Horário de Resumo mais recente que já passou (≤ agora). */
export function ultimoResumo(agora: Date): Date {
	for (let dia = 0; dia < 8; dia++) {
		const base = new Date(agora);
		base.setDate(base.getDate() - dia);
		if (!ehDiaUtil(base)) continue;
		for (const [h, m] of [...HORARIOS_RESUMO].reverse()) {
			const t = new Date(base);
			t.setHours(h, m, 0, 0);
			if (t <= agora) return t;
		}
	}
	throw new Error("sem horário de Resumo na última semana");
}

/** O horário que deve ser enviado agora, ou null se o último já ficou velho. */
export function resumoDaVez(agora: Date): Date | null {
	const t = ultimoResumo(agora);
	return agora.getTime() - t.getTime() <= ATRASO_MAX_RESUMO_MS ? t : null;
}

// --- Botões -----------------------------------------------------------------

export type AcaoBot =
	| { tipo: "ver"; pendenciaId: string }
	| { tipo: "responder"; pendenciaId: string; rascunho: number }
	| { tipo: "feito" | "amanha" | "descartar"; pendenciaId: string }
	| { tipo: "vip" | "silenciar"; pendenciaId: string; ativo: boolean }
	| { tipo: "desfazer"; acaoId: string };

const LETRA = {
	ver: "v",
	feito: "f",
	amanha: "a",
	descartar: "d",
	desfazer: "u",
} as const;

/** callback_data tem limite de 64 bytes: letra + uuid cabe folgado. */
export function codificarAcao(a: AcaoBot): string {
	if (a.tipo === "responder") return `r${a.rascunho}:${a.pendenciaId}`;
	if (a.tipo === "desfazer") return `u:${a.acaoId}`;
	// Minúscula liga, maiúscula desliga.
	if (a.tipo === "vip") return `${a.ativo ? "p" : "P"}:${a.pendenciaId}`;
	if (a.tipo === "silenciar") return `${a.ativo ? "s" : "S"}:${a.pendenciaId}`;
	return `${LETRA[a.tipo]}:${a.pendenciaId}`;
}

export function decodificarAcao(dados: string): AcaoBot | null {
	const m = /^([vfaduPpSs]|r\d):([0-9a-f-]{36})$/.exec(dados);
	if (!m) return null;
	const [, cod, id] = m as unknown as [string, string, string];
	if (cod.startsWith("r"))
		return { tipo: "responder", pendenciaId: id, rascunho: Number(cod[1]) };
	switch (cod) {
		case "v":
			return { tipo: "ver", pendenciaId: id };
		case "f":
			return { tipo: "feito", pendenciaId: id };
		case "a":
			return { tipo: "amanha", pendenciaId: id };
		case "d":
			return { tipo: "descartar", pendenciaId: id };
		case "p":
		case "P":
			return { tipo: "vip", pendenciaId: id, ativo: cod === "p" };
		case "s":
		case "S":
			return { tipo: "silenciar", pendenciaId: id, ativo: cod === "s" };
		default:
			return { tipo: "desfazer", acaoId: id };
	}
}

// --- Texto -----------------------------------------------------------------

export const escaparHtml = (s: string) =>
	s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const cortar = (s: string, n: number) =>
	s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`;

const hhmm = (d: Date) =>
	`${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;

function meta(p: PendenciaVM, agora: Date): string {
	const partes = [
		`${p.vip ? "★ " : ""}${p.pessoa}`,
		nomeFonte(p.fonte) + (p.canal ? ` · ${p.canal}` : ""),
	];
	if (p.prazo) partes.push(`⏰ ${rotuloPrazo(p.prazo, agora).texto}`);
	else partes.push(haQuanto(p.criadaEm, agora));
	if (p.cobrancas > 0)
		partes.push(p.cobrancas === 1 ? "cobrou 1×" : `cobrou ${p.cobrancas}×`);
	return escaparHtml(partes.join(" · "));
}

/** Issue sem descrição não tem trecho. */
const citar = (trecho: string, limite: number) =>
	trecho ? [`<i>“${escaparHtml(cortar(trecho, limite))}”</i>`] : [];

export function montarResumo(
	vm: CentralVM,
	horario: Date,
	agora: Date,
): MensagemBot | null {
	const total = vm.fila.length;
	if (total === 0 && vm.suspeitas.length === 0) return null;
	const topo = vm.fila.slice(0, NO_RESUMO);
	const linhas = [
		`🧭 <b>Resumo das ${hhmm(horario)}</b> · ${total === 1 ? "1 pendência" : `${total} pendências`}`,
	];
	topo.forEach((p, i) => {
		linhas.push(
			"",
			`<b>${i + 1}. ${escaparHtml(p.titulo)}</b>`,
			meta(p, agora),
			...citar(p.trecho, LIMITE_TRECHO_BOT),
		);
	});
	const resto = total - topo.length;
	const rodape: string[] = [];
	if (resto > 0) rodape.push(`+${resto} na Central`);
	if (vm.suspeitas.length > 0)
		rodape.push(
			vm.suspeitas.length === 1
				? "1 resposta sua pra confirmar se resolveu"
				: `${vm.suspeitas.length} respostas suas pra confirmar se resolveram`,
		);
	if (rodape.length) linhas.push("", rodape.join(" · "));

	return {
		html: linhas.join("\n"),
		botoes: topo.map((p, i) => [
			{
				texto: `${i + 1} · ${p.rascunhos.length ? "Responder" : "Ver"}`,
				dados: codificarAcao({ tipo: "ver", pendenciaId: p.id }),
			},
			{
				texto: `${i + 1} · Já fiz`,
				dados: codificarAcao({ tipo: "feito", pendenciaId: p.id }),
			},
			{
				texto: `${i + 1} · Amanhã`,
				dados: codificarAcao({ tipo: "amanha", pendenciaId: p.id }),
			},
		]),
	};
}

/** Cartão de uma Pendência: rascunhos numerados + todas as ações. */
export function montarCartao(
	p: PendenciaVM,
	agora: Date,
	opcoes: { alerta?: boolean } = {},
): MensagemBot {
	const linhas = [
		`${opcoes.alerta ? "⚡ " : ""}<b>${escaparHtml(p.titulo)}</b>`,
		meta(p, agora),
		...citar(p.trecho, LIMITE_TRECHO_BOT * 2),
	];
	// Sem resposta pra mandar daqui, o caminho é a Fonte.
	if (p.fonte === "linear" && p.link)
		linhas.push(
			`<a href="${escaparHtml(p.link).replace(/"/g, "&quot;")}">Abrir no Linear</a>`,
		);
	if (p.falhaEnvio) {
		const { incerta, motivo, texto } = p.falhaEnvio;
		linhas.push(
			"",
			incerta
				? `⚠️ Não sei se sua resposta saiu (${escaparHtml(motivo)}). Confira na conversa antes de reenviar.`
				: `⚠️ Não consegui enviar sua resposta (${escaparHtml(motivo)}).`,
			`Você tinha escrito: <i>“${escaparHtml(cortar(texto, LIMITE_TRECHO_BOT * 2))}”</i>`,
		);
	}
	if (p.rascunhos.length > 0) {
		linhas.push("", "<b>Respostas prontas:</b>");
		p.rascunhos.forEach((r, i) => {
			linhas.push(`${i + 1}. ${escaparHtml(r)}`);
		});
	}
	const rascunhos = p.rascunhos.map((r, i) => [
		{
			texto: `Enviar ${i + 1}: ${cortar(r, LIMITE_RASCUNHO_BOTAO)}`,
			dados: codificarAcao({
				tipo: "responder",
				pendenciaId: p.id,
				rascunho: i,
			}),
		},
	]);
	return {
		html: linhas.join("\n"),
		botoes: [
			...rascunhos,
			[
				{
					texto: "Já fiz",
					dados: codificarAcao({ tipo: "feito", pendenciaId: p.id }),
				},
				{
					texto: "Amanhã",
					dados: codificarAcao({ tipo: "amanha", pendenciaId: p.id }),
				},
				{
					texto: "Descartar",
					dados: codificarAcao({ tipo: "descartar", pendenciaId: p.id }),
				},
			],
			[
				...(p.podeVip ? [botaoVip(p.id, p.vip)] : []),
				// No Linear a conversa é a própria issue: não há o que silenciar.
				...(p.fonte === "linear" ? [] : [botaoSilenciar(p.id, p.silenciada)]),
			],
		].filter((linha) => linha.length > 0),
	};
}

/** Uma Fonte parou de ser lida e só o usuário resolve. */
export function montarContaParada(
	fonte: TipoFonte,
	nome: string | null,
	motivo: string | null,
): MensagemBot {
	const qual = nome ? `${nomeFonte(fonte)} (${nome})` : nomeFonte(fonte);
	return {
		html: [
			`⚠️ <b>Parei de ler o ${escaparHtml(qual)}</b>`,
			...(motivo ? [`${escaparHtml(motivo)}.`] : []),
			"",
			"Abra Conectores na Central, no Mac, pra reconectar. Quando voltar, eu leio o que ficou pra trás.",
		].join("\n"),
		botoes: [],
	};
}

/** O que aconteceu com uma resposta depois da janela de Desfazer. */
export function botaoEnvio(
	status: Exclude<StatusAcao, "desfeita">,
	acaoId: string,
	pendenciaId: string,
): Botao & { final: boolean } {
	// "ok" não faz nada; o id serve pra achar o botão e trocá-lo depois.
	const parado = `ok:${acaoId}`;
	const ver = codificarAcao({ tipo: "ver", pendenciaId });
	switch (status) {
		case "pendente":
		case "enviando":
			return { texto: "⏳ Enviando…", dados: parado, final: false };
		case "executada":
			return { texto: "📤 Enviada", dados: parado, final: true };
		case "falhou":
			return { texto: "⚠️ Não saiu · Ver", dados: ver, final: true };
		case "incerta":
			return { texto: "⚠️ Não sei se saiu · Ver", dados: ver, final: true };
	}
}

/** Botão que liga/desliga VIP, conforme o estado atual. */
export function botaoVip(pendenciaId: string, vip: boolean): Botao {
	return {
		texto: vip ? "☆ Tirar VIP" : "⭐ Tornar VIP",
		dados: codificarAcao({ tipo: "vip", pendenciaId, ativo: !vip }),
	};
}

/** Botão que silencia/reativa a conversa, conforme o estado atual. */
export function botaoSilenciar(
	pendenciaId: string,
	silenciada: boolean,
): Botao {
	return {
		texto: silenciada ? "🔔 Reativar conversa" : "🔕 Silenciar conversa",
		dados: codificarAcao({
			tipo: "silenciar",
			pendenciaId,
			ativo: !silenciada,
		}),
	};
}

/** Alerta: Prazo até o fim de hoje (inclui vencidos) ou Pessoa VIP. */
export function mereceAlerta(p: PendenciaVM, agora: Date): boolean {
	if (p.vip) return true;
	if (!p.prazo) return false;
	const fimDoDia = new Date(agora);
	fimDoDia.setHours(23, 59, 59, 999);
	return new Date(p.prazo) <= fimDoDia;
}

/** Alertas não saem de madrugada; ficam para as 8h. */
export function horarioSilencioso(agora: Date): boolean {
	const h = agora.getHours();
	return h >= 22 || h < 8;
}
