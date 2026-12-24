import { redirect } from "@tanstack/react-router";
import { obterSessao, type Usuario } from "#/server/auth";

/*
 * Porta de entrada das telas logadas. Sem isto, cada clique no menu esperava
 * uma ida ao servidor só pra saber se você ainda está logado, antes mesmo de
 * começar a buscar os dados da tela.
 *
 * No navegador, a sessão confirmada vale por alguns minutos. Não abre nada:
 * toda server function confere o login de novo (exigeLogin).
 */

const VALIDADE_MS = 5 * 60_000;

let confirmada: { usuario: Usuario; em: number } | null = null;

async function sessaoOu(
	semLogin: "/entrar" | "/sobre",
): Promise<{ usuario: Usuario }> {
	const noNavegador = typeof window !== "undefined";
	if (noNavegador && confirmada && Date.now() - confirmada.em < VALIDADE_MS)
		return { usuario: confirmada.usuario };
	const usuario = await obterSessao();
	if (!usuario) {
		confirmada = null;
		throw redirect({ to: semLogin });
	}
	if (noNavegador) confirmada = { usuario, em: Date.now() };
	return { usuario };
}

export const exigirSessao = () => sessaoOu("/entrar");

/** Na raiz, quem chega de fora conhece o Decidas antes; o login está no topo de lá. */
export const exigirSessaoOuApresentar = () => sessaoOu("/sobre");

/** Ao sair, a próxima tela confere no servidor. */
export function esquecerSessao(): void {
	confirmada = null;
}

/**
 * Ao abrir o site a sessão foi conferida no servidor (SSR), não aqui. Confere
 * já, sem esperar o primeiro clique no menu pagar essa ida.
 */
export function aquecerSessao(): void {
	exigirSessao().catch(() => {});
}
