import type {
	StatusAcao,
	StatusPendencia,
	TipoFonte,
	TipoPendencia,
} from "../dominio.ts";
import { horaCheia, horaCurta, horaPerto, nomeFonte } from "../formato.ts";
import { linkDaFonte } from "./memoria.ts";
import type { Comando } from "./tipos.ts";
import type { Relato, Retrato, TipoToque, Toque } from "./toque.ts";

/*
 * Histórico de ações: junta o toque, a ação e os eventos em volta e conta, em
 * ordem, por onde cada coisa que você fez passou e onde parou. Só leitura.
 */

export interface LinhaToque {
	id: string;
	tipo: TipoToque;
	pendenciaId: string | null;
	acaoId: string | null;
	fonte: TipoFonte | null;
	nome: string | null;
	texto: string | null;
	origem: Toque["origem"];
	dispositivo: Toque["dispositivo"];
	versaoTela: string | null;
	versaoServidor: string | null;
	tela: Toque["tela"];
	banco: Retrato | null;
	resultado: "aceita" | "recusada" | "erro" | "nao_chegou";
	erro: { nome: string; mensagem: string } | null;
	respostaPerdida: boolean;
	tocadoEm: Date;
	recebidoEm: Date | null;
	terminadoEm: Date | null;
}

export interface LinhaAcao {
	id: string;
	pendenciaId: string;
	tipo: Comando["tipo"];
	status: StatusAcao;
	texto: string | null;
	adiarAte: Date | null;
	statusAnterior: StatusPendencia;
	versao: number;
	primeiraTentativaEm: Date | null;
	executarApos: Date;
	erro: string | null;
	criadoEm: Date;
	executadaEm: Date | null;
}

export interface LinhaEvento {
	id: string;
	pendenciaId: string | null;
	tipo: string;
	dados: Record<string, unknown> | null;
	criadoEm: Date;
}

export interface LinhaPendenciaHistorico {
	id: string;
	tipo: TipoPendencia;
	titulo: string;
	pessoa: string;
	fonte: TipoFonte;
	conversaId: string;
	mensagemId: string;
	link?: string | null;
	respostaSuspeita: string | null;
}

export interface LinhasHistorico {
	toques: LinhaToque[];
	acoes: LinhaAcao[];
	/** Em ordem de criação. */
	eventos: LinhaEvento[];
	pendencias: LinhaPendenciaHistorico[];
}

export type ResultadoAcao =
	| "enviada"
	| "salva"
	| "recusada"
	| "falhou"
	| "nao_chegou"
	| "incerta"
	| "esperando"
	| "desfeita";

export type LugarPasso =
	| "tela"
	| "bot"
	| "servidor"
	| "banco"
	| "mac"
	| "fonte";

export interface PassoVM {
	/** null: ainda não aconteceu, ou nunca aconteceu. */
	em: string | null;
	onde: LugarPasso;
	/**
	 * `espera` ainda vai acontecer, `falta` nunca aconteceu. `volta` não é da
	 * ação, mas aconteceu perto e ajuda a entender.
	 */
	estado: "ok" | "erro" | "alerta" | "espera" | "falta" | "volta";
	titulo: string;
	detalhe: string | null;
	/** Tempo desde o passo anterior da ação. */
	aposMs: number | null;
	dados: Record<string, string>;
}

export interface RetratoVM extends Retrato {
	/** Tela: quando carregou. Banco: quando mudou, se dá pra saber. */
	em: string | null;
}

export interface AcaoHistoricoVM {
	id: string;
	/** Começo do id: é o que você passa pro Claude ou pro `pnpm acao`. */
	codigo: string;
	em: string;
	tipo: TipoToque;
	rotulo: string;
	resultado: ResultadoAcao;
	/** Merece atenção: não terminou como você pediu. */
	problema: boolean;
	/** O que aconteceu, numa frase, e por quê. */
	veredito: string;
	motivo: string;
	/** Pessoa, conversa ou conta. */
	alvo: string;
	pendencia: string | null;
	fonte: TipoFonte | null;
	link: string | null;
	texto: string | null;
	origem: string | null;
	versaoSite: string | null;
	tela: RetratoVM | null;
	banco: RetratoVM | null;
	passos: PassoVM[];
}

export interface HistoricoVM {
	acoes: AcaoHistoricoVM[];
	agora: string;
	demonstracao: boolean;
}

export interface RepoHistorico {
	/** As últimas ações, ou só a de um código. */
	carregarHistorico(agora: Date, codigo?: string): Promise<HistoricoVM>;
	/** Cliques que deram erro na tela, contados depois pelo navegador. */
	relatar(
		relatos: Relato[],
		servidor: Pick<Toque, "origem" | "versaoServidor">,
	): Promise<void>;
}

export const NOME_RESULTADO: Record<ResultadoAcao, string> = {
	enviada: "Enviada",
	salva: "Salva",
	recusada: "Recusada",
	falhou: "Falhou",
	nao_chegou: "Não chegou",
	incerta: "Incerta",
	esperando: "Esperando o Mac",
	desfeita: "Desfeita",
};

const RUINS = new Set<ResultadoAcao>([
	"recusada",
	"falhou",
	"nao_chegou",
	"incerta",
]);

/** Botão que você apertou, e como contar que deu certo. */
const ACAO: Record<TipoToque, { rotulo: string; feito: string }> = {
	responder: { rotulo: "Responder", feito: "Resposta gravada" },
	adiar: { rotulo: "Adiar", feito: "Adiada" },
	feito: { rotulo: "Já fiz", feito: "Marcada como feita" },
	descartar: { rotulo: "Descartar", feito: "Descartada" },
	confirmar_resolucao: { rotulo: "Sim, resolveu", feito: "Resolvida" },
	reabrir: { rotulo: "Ainda não", feito: "Continuou aberta" },
	desfazer: { rotulo: "Desfazer", feito: "Desfeita" },
	vip: { rotulo: "Marcar VIP", feito: "Virou VIP" },
	tirar_vip: { rotulo: "Tirar VIP", feito: "Deixou de ser VIP" },
	silenciar: { rotulo: "Silenciar", feito: "Silenciada" },
	reativar: { rotulo: "Reativar", feito: "Reativada" },
	sincronizar: { rotulo: "Sincronizar", feito: "Pedido gravado" },
	pausar: { rotulo: "Pausar", feito: "Pausada" },
	retomar: { rotulo: "Retomar", feito: "Retomada" },
	remover_conta: { rotulo: "Remover", feito: "Removida" },
	ligar_milagre: { rotulo: "Usar o Milagre", feito: "Ligado" },
	desligar_milagre: { rotulo: "Parar de usar o Milagre", feito: "Desligado" },
	ler_workspace: { rotulo: "Ler workspace", feito: "Pedido gravado" },
	abrir_chat: { rotulo: "Abrir no Milagre", feito: "Chat aberto" },
};

const NOVO_STATUS: Record<Comando["tipo"], StatusPendencia> = {
	responder: "feita",
	adiar: "adiada",
	feito: "feita",
	descartar: "descartada",
	confirmar_resolucao: "feita",
	reabrir: "aberta",
};

/** Eventos que não são o começo nem o fim de uma ação sua. */
const EM_VOLTA: Record<string, { onde: LugarPasso; titulo: string }> = {
	criada: { onde: "mac", titulo: "A Pendência foi criada" },
	cobranca: { onde: "fonte", titulo: "Chegou uma Cobrança" },
	suspeita: { onde: "mac", titulo: "A triagem marcou como suspeita" },
	alerta: { onde: "bot", titulo: "O Bot mandou um Alerta" },
	envio_falhou: {
		onde: "banco",
		titulo: "Um envio falhou e ela voltou pra fila",
	},
	envio_incerto: { onde: "banco", titulo: "Um envio ficou incerto" },
	desfeito: { onde: "banco", titulo: "Outra ação foi desfeita" },
	fechada_na_fonte: {
		onde: "fonte",
		titulo: "Saiu de “a fazer” na Fonte e fechou sozinha",
	},
	chat_aberto: { onde: "mac", titulo: "Um Chat abriu no Milagre" },
	chat_falhou: { onde: "mac", titulo: "Um Chat não abriu no Milagre" },
};

const MIN = 60_000;
/** Resposta parada mais que isso já é problema: o Mac deve estar dormindo. */
const ESPERA_NORMAL_MS = 2 * MIN;
const ANTES_MS = 24 * 60 * MIN;
const DEPOIS_MS = 10 * MIN;
const MAX_EM_VOLTA = 6;

const codigoDe = (id: string) => id.slice(0, 6);
const versaoDe = (r: Retrato) => `${r.status}, versão ${r.versao}`;
const texto = (v: unknown) => (typeof v === "string" && v ? v : null);

const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** "0,7 segundo", "12,5 segundos", "3 minutos". */
function duracao(ms: number): string {
	if (ms >= 90_000) return `${Math.round(ms / MIN)} minutos`;
	const s = Math.max(0.1, Math.round(ms / 100) / 10);
	return `${String(s).replace(".", ",")} segundo${s >= 2 ? "s" : ""}`;
}

type PassoBruto = Omit<PassoVM, "em" | "aposMs" | "dados" | "detalhe"> & {
	em: Date | null;
	detalhe?: string | null;
	dados?: Record<string, unknown>;
};

/**
 * Os passos da ação ficam na ordem em que acontecem, mesmo que o relógio do
 * celular esteja adiantado; o que houve em volta se encaixa pelo horário.
 */
function emOrdem(fluxo: PassoBruto[], volta: PassoBruto[]): PassoVM[] {
	let chave = 0;
	let anterior: number | null = null;
	const datados: { chave: number; p: PassoVM }[] = [];
	const semData: PassoVM[] = [];
	const vm = (p: PassoBruto, aposMs: number | null): PassoVM => ({
		...p,
		em: p.em?.toISOString() ?? null,
		detalhe: p.detalhe ?? null,
		aposMs,
		dados: Object.fromEntries(
			Object.entries(p.dados ?? {}).flatMap(([k, v]) =>
				v === null || v === undefined || v === "" ? [] : [[k, String(v)]],
			),
		),
	});
	for (const p of fluxo) {
		if (!p.em) {
			semData.push(vm(p, null));
			continue;
		}
		const t = p.em.getTime();
		chave = Math.max(chave, t);
		datados.push({
			chave,
			p: vm(p, anterior === null ? null : Math.max(0, t - anterior)),
		});
		anterior = t;
	}
	for (const p of volta)
		if (p.em) datados.push({ chave: p.em.getTime(), p: vm(p, null) });
	return [
		...datados.sort((a, b) => a.chave - b.chave).map((d) => d.p),
		...semData,
	];
}

interface Contexto {
	agora: Date;
	p: LinhaPendenciaHistorico | null;
	/** Eventos da Pendência. */
	eventos: LinhaEvento[];
	/** Todos os toques nesta Pendência. */
	toques: LinhaToque[];
}

function origemDe(t: LinhaToque): string {
	if (t.origem === "bot") return "Bot";
	const aparelho = t.dispositivo === "celular" ? "Celular" : "Computador";
	return t.origem === "mac" ? `${aparelho}, Central do Mac` : aparelho;
}

function passoClique(t: LinhaToque): PassoBruto {
	const bot = t.origem === "bot";
	return {
		em: t.tocadoEm,
		onde: bot ? "bot" : "tela",
		estado: "ok",
		titulo: `Você tocou em ${t.tipo === "responder" ? "Enviar" : ACAO[t.tipo].rotulo}`,
		detalhe: bot
			? "Botão do Bot, no Telegram"
			: `${t.origem === "mac" ? "Central do Mac" : "Site"}, no ${t.dispositivo ?? "computador"}`,
		dados: {
			toque: t.id,
			tela: t.tela && versaoDe(t.tela),
			tela_carregada: t.tela && horaCheia(t.tela.em),
			versao_tela: t.versaoTela,
		},
	};
}

/** Do clique até o banco. Devolve também se passou. */
function passosDoPedido(t: LinhaToque, gravada: PassoBruto): PassoBruto[] {
	const clique = passoClique(t);
	const onde = t.origem === "bot" ? "mac" : "servidor";
	const falta = (p: PassoBruto): PassoBruto => ({
		...p,
		em: null,
		estado: "falta",
		detalhe: "Não chegou aqui",
		dados: {},
	});
	const aceito: PassoBruto = {
		em: t.recebidoEm,
		onde,
		estado: "ok",
		titulo: "Pedido aceito",
		detalhe: t.banco && `Pendência ${versaoDe(t.banco)}`,
		dados: {
			banco: t.banco && versaoDe(t.banco),
			versao_servidor: t.versaoServidor,
		},
	};
	const erro = {
		erro: t.erro?.nome,
		mensagem: t.erro?.mensagem,
		tela: t.tela && versaoDe(t.tela),
		banco: t.banco && versaoDe(t.banco),
	};
	if (t.resultado === "aceita")
		return [
			clique,
			aceito,
			gravada,
			...(t.respostaPerdida
				? [
						{
							em: null,
							onde: "tela" as const,
							estado: "alerta" as const,
							titulo: "A tela não recebeu a confirmação",
							detalhe: "Foi salva, mas pode ter aparecido como erro",
						},
					]
				: []),
		];
	// Sem `recebidoEm`, quem contou foi o navegador.
	const naTela = !t.recebidoEm;
	return [
		clique,
		{
			em: t.terminadoEm,
			onde: naTela ? "tela" : onde,
			estado: "erro",
			titulo:
				t.resultado === "nao_chegou"
					? "Sem resposta do servidor"
					: t.resultado === "recusada"
						? "Pedido recusado"
						: "O pedido deu erro",
			detalhe: t.erro?.mensagem,
			dados: erro,
		},
		...(t.resultado === "nao_chegou" ? [falta(aceito)] : []),
		falta(gravada),
	];
}

/** Do banco até a Fonte: só as Respostas. */
function passosDoEnvio(a: LinhaAcao, fonte: string, c: Contexto): PassoBruto[] {
	const seus = c.eventos.filter((e) => e.dados?.acaoId === a.id);
	const do_ = (tipo: string) => seus.find((e) => e.tipo === tipo);
	const passos: PassoBruto[] = [];
	const inicio = do_("envio_iniciado")?.criadoEm ?? a.primeiraTentativaEm;
	const pega: PassoBruto = {
		em: inicio,
		onde: "mac",
		estado: "ok",
		titulo: "O Mac pegou a resposta",
		detalhe: "Depois da janela de desfazer",
	};
	const confirma: PassoBruto = {
		em: null,
		onde: "fonte",
		estado: "falta",
		titulo: `${fonte} confirma`,
		detalhe: "Nenhuma confirmação recebida",
	};
	if (inicio) passos.push(pega);

	const adiados = seus.filter((e) => e.tipo === "envio_adiado");
	const ultimo = adiados.at(-1);
	if (ultimo)
		passos.push({
			em: ultimo.criadoEm,
			onde: "mac",
			estado: "alerta",
			titulo:
				adiados.length > 1
					? `Não saiu em ${adiados.length} tentativas`
					: "Não saiu na primeira tentativa",
			detalhe: texto(ultimo.dados?.erro),
			dados: {
				tentativas: adiados.length,
				primeira: horaCheia((adiados[0] ?? ultimo).criadoEm),
				motivos: [...new Set(adiados.map((e) => texto(e.dados?.erro)))].join(
					" | ",
				),
			},
		});

	if (a.status === "executada")
		passos.push({
			...confirma,
			em: a.executadaEm,
			estado: "ok",
			titulo: `${fonte} confirmou`,
			detalhe: null,
			dados: { mensagem: do_("enviada")?.dados?.mensagemId },
		});
	else if (a.status === "falhou" || a.status === "incerta") {
		const incerta = a.status === "incerta";
		const fim = do_(incerta ? "envio_incerto" : "envio_falhou");
		passos.push(
			{
				em: fim?.criadoEm ?? a.executarApos,
				onde: incerta ? "mac" : "fonte",
				estado: "erro",
				titulo: incerta
					? "O envio ficou sem confirmação"
					: "A resposta não saiu",
				detalhe: a.erro && maiuscula(a.erro),
				dados: { estado: a.status, motivo: a.erro },
			},
			{
				em: fim?.criadoEm ?? a.executarApos,
				onde: "banco",
				estado: "alerta",
				titulo: "Voltou pra fila",
				detalhe: incerta
					? "O Decidas não reenvia na dúvida (ADR 0006)"
					: "Com o motivo e o seu texto guardados",
				dados: { versao: fim?.dados?.versao },
			},
			...(incerta ? [confirma] : []),
		);
	} else {
		if (!inicio)
			passos.push({
				...pega,
				estado: "espera",
				titulo: "O Mac pega a resposta",
				detalhe: "Ainda não",
			});
		passos.push({ ...confirma, estado: "espera", detalhe: "Ainda não" });
	}
	return passos;
}

/** O que o worker contou do Chat pedido por este toque. */
const fimDoChat = (t: LinhaToque | null, c: Contexto) =>
	t?.tipo === "abrir_chat"
		? c.eventos.find((e) => e.dados?.chat === t.id)
		: undefined;

/** Do banco até o Milagre: só o "Abrir no Milagre". */
function passosDoChat(t: LinhaToque, c: Contexto): PassoBruto[] {
	const fim = fimDoChat(t, c);
	const abriu = fim?.tipo === "chat_aberto";
	return [
		{
			em: fim?.criadoEm ?? null,
			onde: "mac",
			estado: !fim ? "espera" : abriu ? "ok" : "erro",
			titulo: !fim
				? "O Mac abre o Chat"
				: abriu
					? "O Chat abriu no Milagre"
					: "O Chat não abriu",
			detalhe: fim ? texto(fim.dados?.erro) : "Ainda não",
		},
	];
}

function passosDoDesfazer(a: LinhaAcao, c: Contexto): PassoBruto[] {
	const t = c.toques.find(
		(x) =>
			x.tipo === "desfazer" && x.acaoId === a.id && x.resultado === "aceita",
	);
	const e = c.eventos.find(
		(x) => x.tipo === "desfeito" && x.dados?.acaoId === a.id,
	);
	return [
		...(t ? [passoClique(t)] : []),
		{
			em: e?.criadoEm ?? t?.terminadoEm ?? null,
			onde: "banco",
			estado: "ok",
			titulo: "Desfeita",
			detalhe: `Pendência voltou a ${a.statusAnterior}, versão ${Math.max(0, a.versao - 1)}`,
		},
	];
}

/** O que houve com a Pendência perto da ação, sem repetir a própria ação. */
function emVolta(
	t: LinhaToque | null,
	a: LinhaAcao | null,
	inicio: Date,
	fim: Date,
	c: Contexto,
): PassoBruto[] {
	const de = inicio.getTime() - ANTES_MS;
	const ate = fim.getTime() + DEPOIS_MS;
	const perto = (d: Date) => d.getTime() >= de && d.getTime() <= ate;
	const outros: PassoBruto[] = c.eventos.flatMap((e) => {
		if (
			!perto(e.criadoEm) ||
			(a && e.dados?.acaoId === a.id) ||
			(t && e.dados?.chat === t.id)
		)
			return [];
		const acaoSua = e.tipo in NOVO_STATUS;
		const v = acaoSua
			? {
					onde: "banco" as const,
					titulo: `Outra ação sua: ${ACAO[e.tipo as Comando["tipo"]].rotulo}`,
				}
			: EM_VOLTA[e.tipo];
		if (!v) return [];
		const codigo = texto(e.dados?.acaoId);
		const trecho =
			e.tipo === "suspeita" ? c.p?.respostaSuspeita : texto(e.dados?.trecho);
		return {
			...v,
			em: e.criadoEm,
			estado: "volta" as const,
			detalhe: trecho
				? `“${trecho.slice(0, 140)}”`
				: codigo && `Código ${codigoDe(codigo)}`,
			dados: { versao: e.dados?.versao, acao: codigo && codigoDe(codigo) },
		};
	});
	const recusados: PassoBruto[] = c.toques
		.filter((x) => x !== t && x.resultado !== "aceita" && perto(x.tocadoEm))
		.map((x) => ({
			em: x.tocadoEm,
			onde: "tela",
			estado: "volta",
			titulo: `Você tocou em ${ACAO[x.tipo].rotulo}, e não valeu`,
			detalhe: x.erro?.mensagem ?? `Código ${codigoDe(x.id)}`,
			dados: { toque: codigoDe(x.id) },
		}));
	// Os mais próximos do clique explicam mais.
	const distancia = (p: PassoBruto) =>
		Math.abs((p.em?.getTime() ?? 0) - inicio.getTime());
	const proximos = [...outros, ...recusados]
		.sort((x, y) => distancia(x) - distancia(y))
		.slice(0, MAX_EM_VOLTA);
	if (t?.tela)
		proximos.push({
			em: new Date(t.tela.em),
			onde: "tela",
			estado: "volta",
			titulo: "A tela carregou a Pendência",
			detalhe: `Veio ${versaoDe(t.tela)}`,
		});
	return proximos;
}

const RESULTADO_ACAO: Record<StatusAcao, ResultadoAcao> = {
	pendente: "esperando",
	enviando: "esperando",
	executada: "salva",
	falhou: "falhou",
	incerta: "incerta",
	desfeita: "desfeita",
};

function resultadoDe(
	t: LinhaToque | null,
	a: LinhaAcao | null,
	c: Contexto,
): ResultadoAcao {
	if (t?.tipo === "abrir_chat" && t.resultado === "aceita") {
		const fim = fimDoChat(t, c);
		if (!fim) return "esperando";
		return fim.tipo === "chat_aberto" ? "salva" : "falhou";
	}
	if (a && (!t || t.resultado === "aceita"))
		return a.status === "executada" && a.tipo === "responder"
			? "enviada"
			: RESULTADO_ACAO[a.status];
	switch (t?.resultado) {
		case "recusada":
			return "recusada";
		case "erro":
			return "falhou";
		case "nao_chegou":
			return "nao_chegou";
		default:
			return "salva";
	}
}

function explicar(
	r: ResultadoAcao,
	tipo: TipoToque,
	t: LinhaToque | null,
	a: LinhaAcao | null,
	fonte: string,
	banco: RetratoVM | null,
	c: Contexto,
): { veredito: string; motivo: string } {
	const { rotulo, feito } = ACAO[tipo];
	const responde = tipo === "responder";
	const inicio = t?.tocadoEm;
	const levou = (fim: Date | null | undefined) =>
		inicio && fim && fim > inicio
			? ` em ${duracao(fim.getTime() - inicio.getTime())}`
			: "";
	const adiado = c.eventos
		.filter((e) => e.tipo === "envio_adiado" && e.dados?.acaoId === a?.id)
		.at(-1);
	const naoValeu = responde ? "A resposta não saiu" : `“${rotulo}” não valeu`;
	const erro = t?.erro?.mensagem.replace(/\.$/, "") ?? "motivo desconhecido";
	if (tipo === "abrir_chat" && t?.resultado === "aceita") {
		const fim = fimDoChat(t, c);
		if (!fim)
			return {
				veredito: "O Chat ainda não abriu",
				motivo: "Quem abre é o Mac: ele precisa estar acordado.",
			};
		return fim.tipo === "chat_aberto"
			? {
					veredito: `O Chat abriu${levou(fim.criadoEm)}`,
					motivo: "A Pendência continua na fila até você resolver.",
				}
			: {
					veredito: "O Chat não abriu",
					motivo: `${texto(fim.dados?.erro) ?? "Motivo desconhecido"}.`,
				};
	}
	switch (r) {
		case "enviada":
			return {
				veredito: `A resposta saiu${levou(a?.executadaEm)}`,
				motivo: adiado
					? `Precisou de mais de uma tentativa: ${texto(adiado.dados?.erro) ?? "erro"}.`
					: `Tudo certo até o ${fonte}. Dez segundos são a janela de desfazer.`,
			};
		case "salva":
			return {
				veredito: `${feito}${levou(t?.terminadoEm)}`,
				motivo: t?.respostaPerdida
					? "Foi salva, mas a confirmação não voltou: a tela pode ter mostrado erro."
					: "Não fala com ninguém, então termina no banco.",
			};
		case "recusada": {
			const atrasada = t?.tela && banco && t.tela.versao !== banco.versao;
			return {
				veredito: naoValeu,
				motivo: atrasada
					? `O servidor recusou. A Pendência virou ${banco.status}${banco.em ? ` às ${horaCurta(banco.em)}` : ""}, mas a sua tela ainda mostrava ela ${t.tela?.status}.`
					: `O servidor recusou: ${erro}.`,
			};
		}
		case "nao_chegou":
			return {
				veredito: "O clique não chegou ao servidor",
				motivo: `O ${t?.dispositivo ?? "aparelho"} ficou sem resposta: internet ou servidor fora do ar. A Pendência não mudou.`,
			};
		case "falhou":
			return a
				? {
						veredito: `A resposta não saiu pelo ${fonte}`,
						motivo: `${maiuscula(a.erro ?? "motivo desconhecido")}. A Pendência voltou pra fila com o seu texto.`,
					}
				: { veredito: naoValeu, motivo: `Deu erro ao salvar: ${erro}.` };
		case "incerta":
			return {
				veredito: "Não dá pra saber se a resposta saiu",
				motivo: `${maiuscula(a?.erro ?? "sem confirmação")}. Confira na conversa antes de reenviar.`,
			};
		case "esperando":
			return {
				veredito: "A resposta ainda não saiu",
				motivo:
					a && a.executarApos > c.agora
						? "Está na janela de desfazer. Sai em alguns segundos."
						: adiado
							? `O Mac vai tentar de novo. Última falha: ${texto(adiado.dados?.erro) ?? "erro"}.`
							: "Está gravada e pronta. Quem envia é o Mac: sai quando ele estiver acordado e com internet.",
			};
		case "desfeita":
			return {
				veredito: "Você fez e desfez",
				motivo: "A Pendência voltou pra fila do jeito que estava.",
			};
	}
}

function montarAcao(
	t: LinhaToque | null,
	a: LinhaAcao | null,
	c: Contexto,
): AcaoHistoricoVM {
	const tipo = t?.tipo ?? a?.tipo ?? "feito";
	const responde = tipo === "responder";
	const fonteId = c.p?.fonte ?? t?.fonte ?? null;
	const fonte = fonteId ? nomeFonte(fonteId) : "Fonte";
	const inicio = t?.tocadoEm ?? a?.criadoEm ?? c.agora;
	const resultado = resultadoDe(t, a, c);

	const gravada: PassoBruto = {
		em: t?.terminadoEm ?? a?.criadoEm ?? null,
		onde: "banco",
		estado: "ok",
		titulo: responde
			? "Resposta gravada"
			: tipo === "abrir_chat"
				? "Pedido gravado"
				: "Gravada",
		detalhe: a && `Pendência virou ${NOVO_STATUS[a.tipo]}, versão ${a.versao}`,
		dados: {
			acao: a?.id,
			sai_apos: responde && a ? horaCheia(a.executarApos) : null,
			adiada_ate: a?.adiarAte?.toISOString(),
		},
	};
	const fluxo = t ? passosDoPedido(t, gravada) : [gravada];
	if (tipo === "abrir_chat" && t?.resultado === "aceita")
		fluxo.push(...passosDoChat(t, c));
	if (a?.status === "desfeita") fluxo.push(...passosDoDesfazer(a, c));
	else if (a && responde) fluxo.push(...passosDoEnvio(a, fonte, c));
	else if (responde)
		for (const [onde, titulo] of [
			["mac", "O Mac pega a resposta"],
			["fonte", `${fonte} confirma`],
		] as const)
			fluxo.push({
				em: null,
				onde,
				titulo,
				estado: "falta",
				detalhe: "Não chegou aqui",
			});

	const fim = fluxo.filter((p) => p.em).at(-1)?.em ?? inicio;
	const antes: Retrato | null =
		t?.banco ??
		(a
			? { status: a.statusAnterior, versao: Math.max(0, a.versao - 1) }
			: null);
	const mudou = c.eventos
		.filter((e) => e.criadoEm <= inicio && e.dados?.versao === antes?.versao)
		.at(-1);
	const banco = antes && {
		...antes,
		em: mudou?.criadoEm.toISOString() ?? null,
	};
	const id = t?.id ?? a?.id ?? "";
	return {
		id,
		codigo: codigoDe(id),
		em: inicio.toISOString(),
		tipo,
		rotulo: ACAO[tipo].rotulo,
		resultado,
		problema:
			RUINS.has(resultado) ||
			(resultado === "esperando" &&
				c.agora.getTime() - (a?.executarApos ?? inicio).getTime() >
					ESPERA_NORMAL_MS),
		...explicar(resultado, tipo, t, a, fonte, banco, c),
		alvo: c.p?.pessoa ?? t?.nome ?? (fonteId ? fonte : "Sem nome"),
		pendencia: c.p?.titulo ?? null,
		fonte: fonteId,
		link: c.p
			? (c.p.link ?? linkDaFonte(c.p.fonte, c.p.conversaId, c.p.mensagemId))
			: null,
		texto: a?.texto ?? t?.texto ?? null,
		origem: t && origemDe(t),
		versaoSite: t?.versaoTela ?? null,
		tela: t?.tela ?? null,
		banco,
		passos: emOrdem(fluxo, emVolta(t, a, inicio, fim, c)),
	};
}

/** As ações, da mais nova pra mais velha. */
export function montarHistorico(
	l: LinhasHistorico,
	agora: Date,
): AcaoHistoricoVM[] {
	const pendencias = new Map(l.pendencias.map((p) => [p.id, p]));
	const contexto = (id: string | null): Contexto => ({
		agora,
		p: (id && pendencias.get(id)) || null,
		eventos: id ? l.eventos.filter((e) => e.pendenciaId === id) : [],
		toques: id ? l.toques.filter((t) => t.pendenciaId === id) : [],
	});
	const comToque = new Set<string>();
	const r: AcaoHistoricoVM[] = [];
	for (const t of l.toques) {
		// O Desfazer que deu certo aparece dentro da ação que ele desfez.
		if (t.tipo === "desfazer" && t.resultado === "aceita") continue;
		const a =
			t.tipo === "desfazer"
				? null
				: (l.acoes.find((x) => x.id === t.acaoId) ?? null);
		if (a) comToque.add(a.id);
		r.push(montarAcao(t, a, contexto(t.pendenciaId)));
	}
	// Ações de antes de os toques existirem.
	for (const a of l.acoes)
		if (!comToque.has(a.id))
			r.push(montarAcao(null, a, contexto(a.pendenciaId)));
	return r.sort((x, y) => y.em.localeCompare(x.em));
}

const NOME_ESTADO: Record<PassoVM["estado"], string> = {
	ok: "ok",
	erro: "ERRO",
	alerta: "aviso",
	espera: "ainda não",
	falta: "nunca",
	volta: "(em volta)",
};

/** Tudo sobre uma ação em texto puro, pra colar numa conversa com o Claude. */
export function textoDaAcao(a: AcaoHistoricoVM): string {
	const parou = a.passos.find((p) => p.estado === "erro");
	const retrato = (r: RetratoVM, quando: string) =>
		versaoDe(r) + (r.em ? `, ${quando} ${horaPerto(r.em, a.em)}` : "");
	const cabeca: [string, string | null | false][] = [
		["resumo", `${a.veredito}. ${a.motivo}`],
		["quando", a.em],
		["pendencia", a.pendencia && `"${a.pendencia}" (${a.alvo})`],
		["alvo", !a.pendencia && a.alvo],
		["texto", a.texto && `"${a.texto}"`],
		[
			"origem",
			a.origem
				? `${a.origem}, versão do site ${a.versaoSite ?? "desconhecida"}`
				: "de antes do histórico: sem os dados do clique",
		],
		["tela", a.tela && retrato(a.tela, "carregada")],
		[
			"banco",
			a.banco &&
				retrato(a.banco, "mudou") +
					(a.tela && a.tela.versao !== a.banco.versao ? "   <- diferente" : ""),
		],
	];
	return [
		[
			`acao ${a.codigo}`,
			a.tipo,
			a.fonte,
			NOME_RESULTADO[a.resultado].toUpperCase(),
			parou && `parou_em=${parou.onde}`,
		]
			.filter(Boolean)
			.join("  "),
		...cabeca.flatMap(([k, v]) => (v ? [`${k.padEnd(10)} ${v}`] : [])),
		"",
		...a.passos.flatMap((p) => {
			const dados = Object.entries(p.dados)
				.map(([k, v]) => `${k}=${/\s/.test(v) ? JSON.stringify(v) : v}`)
				.join(" ");
			const detalhe =
				p.detalhe && p.estado !== "falta" && p.estado !== "espera"
					? `: ${p.detalhe}`
					: "";
			return [
				`${(p.em ? horaPerto(p.em, a.em) : "--").padEnd(13)} ${NOME_ESTADO[p.estado].padEnd(10)} ${p.onde.padEnd(8)} ${p.titulo}${detalhe}`,
				...(dados ? [`${" ".repeat(34)}${dados}`] : []),
			];
		}),
	].join("\n");
}
