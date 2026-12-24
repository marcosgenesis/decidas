import { sair } from "#/server/auth";
import { relatarToques } from "#/server/central";
import { esquecerSessao } from "./sessao";
import { criarRegistroDeToques } from "./toques";

const CHAVE = "decidas.toques";

/** O registro deste navegador. Sobrevive a fechar a aba e a ficar sem internet. */
export const { tocar, relatar } = criarRegistroDeToques(
	{
		ler: () => localStorage.getItem(CHAVE),
		gravar: (v) => localStorage.setItem(CHAVE, v),
	},
	(relatos) => relatarToques({ data: relatos }),
);

/** Conta o que ficou de antes: ao abrir o site e quando a internet volta. */
export function relatarAoVoltar(): () => void {
	const f = () => void relatar();
	f();
	window.addEventListener("online", f);
	return () => window.removeEventListener("online", f);
}

/** Sai da conta sem deixar no aparelho o que você escreveu. */
export async function sairDaConta(): Promise<void> {
	await sair();
	esquecerSessao();
	localStorage.removeItem(CHAVE);
}
