import type { TipoFonte } from "@decidas/core";
import {
	concluirEnvio,
	devolverInterrompidos,
	falharEnvio,
	iniciarEnvio,
	type TipoFalha,
} from "@decidas/core/central/vida";
import type { Db } from "@decidas/core/db";
import { log } from "./log.ts";

/*
 * Envia as Respostas confirmadas na Central depois da janela de Desfazer.
 * Só tenta de novo quando é certo que nada saiu; na dúvida, a Pendência volta
 * pra fila e o usuário confere. Assim ninguém recebe a mesma resposta duas vezes.
 */

/** Certo que não saiu, e tentar de novo não adianta (sem permissão, sem conector). */
export class EnvioImpossivel extends Error {}

/** Certo que não saiu, mas pode dar certo daqui a pouco (sem rede, limite de uso). */
export class EnvioNaoSaiu extends Error {}

export interface Enviador {
	/**
	 * Lança EnvioImpossivel ou EnvioNaoSaiu só quando é certo que nada saiu.
	 * Qualquer outro erro conta como "pode ter saído". Não repete o envio
	 * por conta própria depois de um erro duvidoso.
	 */
	enviar(
		conversaId: string,
		mensagemId: string,
		texto: string,
	): Promise<{ mensagemId: string }>;
}

const MAX_POR_CICLO = 5;

const textoDoErro = (e: unknown) =>
	e instanceof Error ? e.message : String(e);

/** Passos antes do envio (conectar, achar a conversa): se falham, nada saiu. */
export async function antesDeEnviar<T>(passo: () => Promise<T>): Promise<T> {
	try {
		return await passo();
	} catch (e) {
		if (e instanceof EnvioImpossivel) throw e;
		throw new EnvioNaoSaiu(textoDoErro(e));
	}
}

const FALHAS_DE_CONEXAO = new Set([
	"ENOTFOUND",
	"EAI_AGAIN",
	"ECONNREFUSED",
	"ENETUNREACH",
	"ENETDOWN",
	"EHOSTUNREACH",
	"UND_ERR_CONNECT_TIMEOUT",
]);

/** O fetch falhou antes de abrir a conexão, então o pedido não chegou na Fonte. */
export function nemConectou(e: unknown): boolean {
	const causa = (e as { cause?: unknown } | null)?.cause as
		| { code?: string; syscall?: string; errors?: unknown[] }
		| undefined;
	if (!causa) return false;
	if (causa.errors?.length)
		return causa.errors.every((x) => nemConectou({ cause: x }));
	return (
		causa.syscall === "connect" ||
		(!!causa.code && FALHAS_DE_CONEXAO.has(causa.code))
	);
}

const tipoDaFalha = (e: unknown): TipoFalha =>
	e instanceof EnvioImpossivel
		? "definitiva"
		: e instanceof EnvioNaoSaiu
			? "temporaria"
			: "incerta";

/** Um ciclo por vez, num worker só: o que ficou "enviando" foi interrompido. */
export async function cicloAcoes(
	db: Db,
	enviadores: Partial<Record<TipoFonte, Enviador>>,
	agora = new Date(),
): Promise<number> {
	const presos = await devolverInterrompidos(db, agora);
	if (presos) log("acao.interrompida", { quantas: presos });

	let enviadas = 0;
	for (let i = 0; i < MAX_POR_CICLO; i++) {
		const envio = await iniciarEnvio(db, agora);
		if (!envio) break;
		const { acaoId, fonte } = envio;
		let mensagemId: string;
		try {
			const enviador = enviadores[fonte];
			if (!enviador)
				throw new EnvioImpossivel(`envio pelo ${fonte} ainda não disponível`);
			if (!envio.texto) throw new EnvioImpossivel("resposta vazia");
			({ mensagemId } = await enviador.enviar(
				envio.conversaId,
				envio.mensagemId,
				envio.texto,
			));
		} catch (e) {
			const tipo = tipoDaFalha(e);
			const motivo = textoDoErro(e);
			const desfecho = await falharEnvio(db, acaoId, { tipo, motivo }, agora);
			log(`acao.${desfecho}`, {
				acaoId,
				fonte,
				tipo,
				erro: motivo.slice(0, 200),
			});
			if (desfecho === "retentar") break;
			continue;
		}
		// Se gravar falhar aqui, o próximo ciclo devolve como incerta.
		await concluirEnvio(db, envio, mensagemId, new Date());
		log("acao.enviada", { acaoId, fonte });
		enviadas++;
	}
	return enviadas;
}
