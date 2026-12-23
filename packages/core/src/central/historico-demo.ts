import type { TipoFonte } from "../dominio.ts";
import type {
	LinhaAcao,
	LinhaEvento,
	LinhasHistorico,
	LinhaToque,
} from "./historico.ts";
import { ATRASO_ENVIO_MS, type Comando } from "./tipos.ts";
import type { Retrato } from "./toque.ts";

const MIN = 60_000;

/** Histórico de demonstração: um exemplo de cada desfecho. Pessoas fictícias. */
export function historicoDemo(agora: Date): LinhasHistorico {
	const h: LinhasHistorico = {
		toques: [],
		acoes: [],
		eventos: [],
		pendencias: [],
	};
	let n = 0;
	const id = () => `${(0xa10000 + ++n * 0x1357).toString(16)}-demo`;

	/** Um clique e, se foi aceito, a ação que ele virou. */
	function clicar(
		haMin: number,
		tipo: Comando["tipo"],
		p: { titulo: string; pessoa: string; fonte: TipoFonte },
		o: {
			texto?: string;
			toque?: Partial<LinhaToque>;
			acao?: Partial<LinhaAcao>;
			tela?: Retrato;
			suspeita?: string;
		} = {},
	) {
		const t0 = agora.getTime() - haMin * MIN;
		const em = (ms: number) => new Date(t0 + ms);
		const tela = o.tela ?? { status: "aberta", versao: 0 };
		const pendenciaId = id();
		h.pendencias.push({
			...p,
			id: pendenciaId,
			tipo: "pedido",
			conversaId: "1",
			mensagemId: "1",
			respostaSuspeita: o.suspeita ?? null,
		});
		const evento = (
			tipo: string,
			ms: number,
			dados: LinhaEvento["dados"] = {},
		) =>
			h.eventos.push({ id: id(), pendenciaId, tipo, dados, criadoEm: em(ms) });
		const toque: LinhaToque = {
			id: id(),
			tipo,
			pendenciaId,
			acaoId: null,
			fonte: null,
			nome: null,
			texto: null,
			origem: "nuvem",
			dispositivo: "computador",
			versaoTela: "f62c4c0",
			versaoServidor: "f62c4c0",
			tela: { ...tela, em: em(-9 * MIN).toISOString() },
			banco: tela,
			resultado: "aceita",
			erro: null,
			respostaPerdida: false,
			tocadoEm: em(0),
			recebidoEm: em(388),
			terminadoEm: em(612),
			...o.toque,
		};
		h.toques.push(toque);
		if (toque.resultado !== "aceita") toque.texto = o.texto ?? null;
		const acaoId = id();
		if (toque.resultado === "aceita") {
			toque.acaoId = acaoId;
			const responde = tipo === "responder";
			h.acoes.push({
				id: acaoId,
				pendenciaId,
				tipo,
				status: "executada",
				texto: o.texto ?? null,
				adiarAte: null,
				statusAnterior: tela.status,
				versao: tela.versao + 1,
				primeiraTentativaEm: null,
				executarApos: em(388 + (responde ? ATRASO_ENVIO_MS : 0)),
				erro: null,
				criadoEm: em(500),
				executadaEm: em(responde ? 12_480 : 500),
				...o.acao,
			});
			evento(tipo, 500, { acaoId, versao: tela.versao + 1 });
		}
		return { evento, acaoId, pendenciaId, em, toque };
	}

	const slack = (titulo: string, pessoa: string) =>
		({ titulo, pessoa, fonte: "slack" }) as const;
	const telegram = (titulo: string, pessoa: string) =>
		({ titulo, pessoa, fonte: "telegram" }) as const;
	const gmail = (titulo: string, pessoa: string) =>
		({ titulo, pessoa, fonte: "gmail" }) as const;

	clicar(4, "responder", slack("Revisar o PR do checkout", "Pedro Alves"), {
		texto: "Reviso hoje até as 18h.",
		toque: { dispositivo: "celular" },
		acao: { status: "pendente", executadaEm: null },
	});

	const ok = clicar(
		14,
		"responder",
		telegram("Mandar o link do curso de Figma", "Maria Souza"),
		{ texto: "Maria, desculpa a demora! Te mando o link ainda hoje à noite." },
	);
	ok.evento("envio_iniciado", 11_600, { acaoId: ok.acaoId });
	ok.evento("enviada", 12_480, { acaoId: ok.acaoId, mensagemId: "48213" });

	const recusada = clicar(
		21,
		"responder",
		telegram("Corrigir o erro ao salvar imagem", "Rafael Costa"),
		{
			texto:
				"Valeu por testar, Rafael. Vou olhar esse erro da imagem e te aviso.",
			suspeita: "pra mim funcionou. vou checar novamente",
			toque: {
				resultado: "recusada",
				banco: { status: "suspeita", versao: 1 },
				erro: {
					nome: "TransicaoInvalida",
					mensagem: "Essa Pendência está esperando você confirmar se resolveu.",
				},
			},
		},
	);
	recusada.evento("criada", -34 * MIN);
	recusada.evento("suspeita", -2 * MIN, { versao: 1 });

	clicar(96, "feito", slack("Mandar o relatório de churn", "Ana Ribeiro"), {
		toque: { dispositivo: "celular" },
	});

	const incerta = clicar(
		118,
		"responder",
		gmail("Enviar a nota fiscal de dezembro", "Carla Mendes"),
		{
			texto: "Carla, emito hoje até as 17h e te encaminho.",
			acao: {
				status: "incerta",
				erro: "o envio foi interrompido",
				executadaEm: null,
			},
		},
	);
	incerta.evento("envio_iniciado", 11_900, { acaoId: incerta.acaoId });
	incerta.evento("envio_incerto", 21_200, {
		acaoId: incerta.acaoId,
		versao: 2,
	});

	const falhou = clicar(
		205,
		"responder",
		slack("Confirmar o horário da demo", "Lucas Ferreira"),
		{
			texto: "Confirmado, 15h.",
			toque: { origem: "bot", dispositivo: null, tela: null, versaoTela: null },
			acao: {
				status: "falhou",
				erro: "o canal foi arquivado",
				executadaEm: null,
			},
		},
	);
	falhou.evento("envio_iniciado", 11_100, { acaoId: falhou.acaoId });
	falhou.evento("envio_falhou", 11_640, { acaoId: falhou.acaoId, versao: 2 });

	const desfeita = clicar(
		260,
		"adiar",
		telegram("Escolher a data da reunião", "Ana Ribeiro"),
		{ acao: { status: "desfeita" }, tela: { status: "aberta", versao: 2 } },
	);
	desfeita.evento("desfeito", 4_700, { acaoId: desfeita.acaoId, versao: 2 });
	h.toques.push({
		...desfeita.toque,
		id: id(),
		tipo: "desfazer",
		tocadoEm: desfeita.em(4_100),
		recebidoEm: desfeita.em(4_480),
		terminadoEm: desfeita.em(4_700),
	});

	clicar(
		26 * 60,
		"feito",
		gmail("Assinar o aditivo do contrato", "Carla Mendes"),
		{
			toque: {
				dispositivo: "celular",
				resultado: "nao_chegou",
				recebidoEm: null,
				terminadoEm: new Date(agora.getTime() - 26 * 60 * MIN + 40),
				erro: { nome: "SemResposta", mensagem: "Failed to fetch" },
			},
		},
	);

	h.eventos.sort((a, b) => a.criadoEm.getTime() - b.criadoEm.getTime());
	return h;
}
