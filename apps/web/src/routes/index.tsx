import { createFileRoute } from "@tanstack/react-router";
import { CenaBarulho } from "#/components/apresentacao/cena-barulho";
import {
	AntesDeUsar,
	Comecar,
	DezSegundos,
	Resumos,
} from "#/components/apresentacao/secoes";

const TITULO = "Decidas: quem tá te esperando?";
const DESCRICAO =
	"O Decidas lê seu Telegram, Gmail, Slack e Linear, separa o que espera uma ação sua e mostra uma coisa por vez, com a resposta pronta.";

/** Página pública: não pede login nem lê nada do banco. */
export const Route = createFileRoute("/")({
	head: () => ({
		meta: [
			{ title: TITULO },
			{ name: "description", content: DESCRICAO },
			{ name: "theme-color", content: "#f42902" },
			{ property: "og:title", content: TITULO },
			{ property: "og:description", content: DESCRICAO },
		],
		links: [
			// O peso 700 só existe nesta página.
			{
				rel: "stylesheet",
				href: "https://fonts.googleapis.com/css2?family=Inter:wght@700&display=swap",
			},
		],
	}),
	component: Apresentacao,
});

function Apresentacao() {
	return (
		<main className="overflow-x-clip">
			<CenaBarulho />
			<DezSegundos />
			<Resumos />
			<AntesDeUsar />
			<Comecar />
		</main>
	);
}
