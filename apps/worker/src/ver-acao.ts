import { NOME_RESULTADO, textoDaAcao } from "@decidas/core/central";
import { RepoDrizzle } from "@decidas/core/central/drizzle";
import { criarDb } from "@decidas/core/db";
import { horaCurta, rotuloDia } from "@decidas/core/formato";

/*
 * Histórico de ações no terminal. Só lê.
 * pnpm acao            as últimas 20
 * pnpm acao --erros    só as que não deram certo
 * pnpm acao a7f3c1     tudo sobre uma (o código aparece na Central)
 */

const [arg] = process.argv.slice(2);
const codigo = arg && !arg.startsWith("-") ? arg.toLowerCase() : undefined;
const agora = new Date();
const { acoes } = await new RepoDrizzle(criarDb()).carregarHistorico(
	agora,
	codigo,
);

if (codigo) {
	// Buscar pela ação também traz o Desfazer dela: mostra a que você pediu.
	const certas = acoes.filter((a) => a.id.startsWith(codigo));
	const mostrar = certas.length ? certas : acoes;
	console.log(
		mostrar.map(textoDaAcao).join("\n\n") ||
			`Nenhuma ação com o código ${codigo}.`,
	);
} else {
	const lista = acoes.filter((a) => arg !== "--erros" || a.problema);
	for (const a of lista.slice(0, 20))
		console.log(
			[
				a.codigo,
				`${rotuloDia(a.em, agora)} ${horaCurta(a.em)}`.padEnd(22),
				NOME_RESULTADO[a.resultado].padEnd(15),
				`${a.rotulo} · ${a.alvo}${a.pendencia ? ` · ${a.pendencia}` : ""}`,
			].join("  "),
		);
	if (!lista.length) console.log("Nenhuma ação.");
}
process.exit(0);
