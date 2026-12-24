import { createRootRoute, HeadContent, Scripts } from "@tanstack/react-router";
import { useEffect } from "react";
import { Carregando } from "#/components/central/carregando";
import { relatarAoVoltar } from "#/lib/registro-de-toques";
import { aquecerSessao } from "#/lib/sessao";
import appCss from "../styles.css?url";

export const Route = createRootRoute({
	head: () => ({
		meta: [
			{ charSet: "utf-8" },
			{
				name: "viewport",
				content: "width=device-width, initial-scale=1, viewport-fit=cover",
			},
			{ name: "theme-color", content: "#f7f7f7" },
			{ title: "Decidas" },
		],
		links: [
			{ rel: "icon", type: "image/svg+xml", href: "/decidas-avatar.svg" },
			{ rel: "preconnect", href: "https://fonts.googleapis.com" },
			{
				rel: "preconnect",
				href: "https://fonts.gstatic.com",
				crossOrigin: "anonymous",
			},
			{
				rel: "stylesheet",
				href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap",
			},
			{ rel: "stylesheet", href: appCss },
		],
	}),
	shellComponent: RootDocument,
});

function RootDocument({ children }: { children: React.ReactNode }) {
	useEffect(relatarAoVoltar, []);
	useEffect(aquecerSessao, []);
	return (
		<html lang="pt-BR">
			<head>
				<HeadContent />
			</head>
			<body>
				<Carregando />
				{children}
				<Scripts />
			</body>
		</html>
	);
}
