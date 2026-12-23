import type { TipoFonte } from "@decidas/core";
import type {
	AcaoHistoricoVM,
	LugarPasso,
	PassoVM,
} from "@decidas/core/central";
import {
	CloudServerIcon,
	CursorPointer02Icon,
	DatabaseIcon,
	KanbanIcon,
	LaptopIcon,
	Mail01Icon,
	Robot01Icon,
	SlackIcon,
	TelegramIcon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { useState } from "react";
import { cn } from "#/lib/cn";
import { horaPerto, nomeFonte } from "#/lib/formato";
import { Icone } from "../ui/icone";

const LUGAR: Record<LugarPasso, { nome: string; icone: IconSvgElement }> = {
	tela: { nome: "Tela", icone: CursorPointer02Icon },
	bot: { nome: "Bot", icone: Robot01Icon },
	servidor: { nome: "Servidor", icone: CloudServerIcon },
	banco: { nome: "Banco", icone: DatabaseIcon },
	mac: { nome: "Mac", icone: LaptopIcon },
	fonte: { nome: "Fonte", icone: TelegramIcon },
};

const ICONE_FONTE: Record<TipoFonte, IconSvgElement> = {
	telegram: TelegramIcon,
	gmail: Mail01Icon,
	slack: SlackIcon,
	linear: KanbanIcon,
};

const BOLINHA: Record<PassoVM["estado"], string> = {
	ok: "bg-success-lighter text-success-dark",
	erro: "text-error-base",
	alerta: "bg-warning-lighter text-warning-dark",
	espera: "border border-dashed border-stroke-sub-300 text-text-sub-600",
	falta: "border border-dashed border-stroke-sub-300 text-text-sub-600",
	volta: "",
};

/** "+0,39 s", "+12 s", "+3 min". */
function apos(ms: number): string {
	if (ms >= 90_000) return `+${Math.round(ms / 60_000)} min`;
	return `+${(ms / 1000).toFixed(ms < 9_950 ? 2 : 0).replace(".", ",")} s`;
}

/** Linha do tempo de uma ação, de cima pra baixo. */
export function Passos({
	a,
	comVolta,
}: {
	a: AcaoHistoricoVM;
	comVolta: boolean;
}) {
	const [aberto, setAberto] = useState(() =>
		a.passos.findIndex((p) => p.estado === "erro"),
	);
	const visiveis = a.passos
		.map((p, i) => ({ p, i }))
		.filter(({ p }) => comVolta || p.estado !== "volta");
	return (
		<ol className="m-0 flex list-none flex-col rounded-2xl bg-bg-white-0 p-2 shadow-regular-xs ring-1 ring-inset ring-stroke-soft-200">
			{visiveis.map(({ p, i }, n) => (
				<Passo
					// A ordem dos passos de uma ação não muda, só cresce no fim.
					key={`${p.onde}-${p.titulo}-${p.em}`}
					p={p}
					a={a}
					ultimo={n === visiveis.length - 1}
					aberto={aberto === i}
					alternar={() => setAberto(aberto === i ? -1 : i)}
				/>
			))}
		</ol>
	);
}

function Passo({
	p,
	a,
	ultimo,
	aberto,
	alternar,
}: {
	p: PassoVM;
	a: AcaoHistoricoVM;
	ultimo: boolean;
	aberto: boolean;
	alternar: () => void;
}) {
	const dados = Object.entries(p.dados);
	const daFonte = p.onde === "fonte" && a.fonte;
	const nome = daFonte ? nomeFonte(daFonte) : LUGAR[p.onde].nome;
	const icone = daFonte ? ICONE_FONTE[daFonte] : LUGAR[p.onde].icone;
	const erro = p.estado === "erro";
	const apagado =
		p.estado === "volta" || p.estado === "falta" || p.estado === "espera";
	const hora = p.em ? horaPerto(p.em, a.em) : null;
	const corDetalhe = erro ? "text-error-dark" : "text-text-sub-600";

	const conteudo = (
		<>
			<span
				className={cn(
					"pt-0.5 font-mono text-paragraph-xs max-md:hidden",
					corDetalhe,
				)}
			>
				{hora ?? "—"}
			</span>
			<span className="relative flex h-full justify-center">
				{!ultimo && !aberto && (
					<span className="absolute -bottom-2.5 top-6.5 w-0.5 bg-bg-soft-200" />
				)}
				{p.estado === "volta" ? (
					<span className="mt-[7px] size-2.5 rounded-full border-2 border-stroke-sub-300" />
				) : (
					<span
						className={cn(
							"flex size-6 items-center justify-center rounded-full",
							BOLINHA[p.estado],
						)}
					>
						<Icone icon={icone} size={14} />
					</span>
				)}
			</span>
			<span className="flex min-w-0 flex-col gap-px pt-0.5">
				<span
					className={cn(
						apagado
							? "text-paragraph-sm text-text-sub-600"
							: "text-label-sm text-text-strong-950",
						erro && "text-error-dark",
					)}
				>
					{p.titulo}
				</span>
				<span
					className={cn(
						"text-paragraph-xs [overflow-wrap:anywhere]",
						corDetalhe,
					)}
				>
					{hora && <span className="tabular-nums md:hidden">{hora} · </span>}
					{nome}
					{p.detalhe && ` · ${p.detalhe}`}
				</span>
			</span>
			<span className={cn("pt-0.5 text-paragraph-xs tabular-nums", corDetalhe)}>
				{p.aposMs !== null && apos(p.aposMs)}
			</span>
		</>
	);
	const classe = cn(
		"grid w-full grid-cols-[104px_24px_1fr_auto] items-start gap-x-3 rounded-10 px-3 py-1.5 text-left outline-none max-md:grid-cols-[24px_1fr_auto] max-md:px-2",
		erro && "bg-error-lighter",
	);
	return (
		<li>
			{dados.length ? (
				<button
					type="button"
					onClick={alternar}
					aria-expanded={aberto}
					title={aberto ? "Esconder os dados" : "Ver os dados"}
					className={cn(
						classe,
						"cursor-pointer transition-colors duration-150 focus-visible:shadow-button-important-focus",
						erro ? "hover:bg-error-light" : "hover:bg-bg-weak-50",
					)}
				>
					{conteudo}
				</button>
			) : (
				<div className={classe}>{conteudo}</div>
			)}
			{aberto && dados.length > 0 && (
				<dl className="mb-2 ml-[152px] mr-3 mt-1 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-0.5 rounded-10 bg-bg-weak-50 px-3 py-2.5 font-mono text-paragraph-xs [overflow-wrap:anywhere] max-md:ml-11 max-md:mr-2">
					{dados.map(([k, v]) => (
						<div key={k} className="contents">
							<dt className="text-text-sub-600">{k}</dt>
							<dd className="m-0">{v}</dd>
						</div>
					))}
				</dl>
			)}
		</li>
	);
}
