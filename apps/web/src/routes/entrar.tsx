import { Alert02Icon } from "@hugeicons/core-free-icons";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { Mascote } from "#/components/central/mascote";
import { Botao } from "#/components/ui/botao";
import { Icone } from "#/components/ui/icone";
import { entrarComGoogle, obterSessao } from "#/server/auth";

const ERROS: Record<string, string> = {
	"nao-autorizado": "Essa conta Google não tem acesso ao Decidas.",
	falhou: "O Google não confirmou o login. Tente de novo.",
	"sem-codigo": "O login foi interrompido. Tente de novo.",
};

export const Route = createFileRoute("/entrar")({
	validateSearch: z.object({ erro: z.string().optional() }),
	beforeLoad: async () => {
		if (await obterSessao()) throw redirect({ to: "/inicio" });
	},
	component: Entrar,
});

function Entrar() {
	const { erro } = Route.useSearch();
	const [indo, setIndo] = useState(false);
	const [falha, setFalha] = useState<string | null>(null);
	const mensagem = falha ?? (erro ? (ERROS[erro] ?? ERROS.falhou) : null);

	async function entrar() {
		setIndo(true);
		setFalha(null);
		try {
			const { url } = await entrarComGoogle();
			window.location.assign(url);
		} catch (e) {
			setFalha(e instanceof Error ? e.message : "Não deu pra iniciar o login.");
			setIndo(false);
		}
	}

	return (
		<main className="flex h-dvh items-center justify-center px-6">
			<div className="flex w-full max-w-[360px] animate-entrar flex-col items-center gap-6 rounded-20 bg-bg-white-0 p-8 text-center shadow-regular-xs ring-1 ring-inset ring-stroke-soft-200">
				<Mascote
					className="size-16"
					estado={indo ? "working" : mensagem ? "blocked" : "idle"}
				/>
				<div className="flex flex-col gap-1">
					<h1 className="m-0 text-title-h5">Decidas</h1>
					<p className="m-0 text-paragraph-sm text-text-sub-600">
						Suas Pendências do Telegram, Gmail, Slack e Linear num lugar só.
					</p>
				</div>
				{mensagem && (
					<div
						role="alert"
						className="flex w-full items-start gap-2 rounded-lg bg-error-lighter p-3 text-left"
					>
						<Icone
							icon={Alert02Icon}
							size={16}
							className="mt-0.5 shrink-0 text-error-base"
						/>
						<span className="text-paragraph-sm text-error-base">
							{mensagem}
						</span>
					</div>
				)}
				<Botao className="w-full gap-2" onClick={entrar} disabled={indo}>
					<span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-static-white">
						<LogoGoogle />
					</span>
					{indo ? "Abrindo o Google…" : "Entrar com Google"}
				</Botao>
			</div>
		</main>
	);
}

function LogoGoogle() {
	return (
		<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
			<title>Google</title>
			<path
				fill="#4285F4"
				d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"
			/>
			<path
				fill="#34A853"
				d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z"
			/>
			<path
				fill="#FBBC05"
				d="M5.84 14.1A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.77.42 3.45 1.18 4.94l3.66-2.84z"
			/>
			<path
				fill="#EA4335"
				d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
			/>
		</svg>
	);
}
