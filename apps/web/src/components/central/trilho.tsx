import type { FonteVM } from "@decidas/core/central";
import {
	CheckmarkCircle02Icon,
	Clock01Icon,
	Logout01Icon,
	PlugSocketIcon,
	RefreshIcon,
	Settings02Icon,
	StarIcon,
	Target02Icon,
	WorkHistoryIcon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { cn } from "#/lib/cn";
import { nomeFonte } from "#/lib/formato";
import { Icone } from "../ui/icone";

type Rota = "/" | "/pessoas" | "/conectores" | "/historico";

function Item({
	icone,
	rotulo,
	ativo,
	contagem,
	children,
	onClick,
	para,
}: {
	onClick?: () => void;
	/** Rota: vira link em vez de botão. */
	para?: Rota;
	icone: IconSvgElement;
	rotulo: string;
	ativo?: boolean;
	contagem?: number;
	children?: React.ReactNode;
}) {
	const props = {
		title: rotulo,
		"aria-label": contagem ? `${rotulo} (${contagem})` : rotulo,
		"aria-current": ativo ? ("page" as const) : undefined,
		className: cn(
			"relative flex size-10 cursor-pointer items-center justify-center rounded-10 outline-none transition-colors duration-200 ease-out",
			"focus-visible:shadow-button-important-focus",
			ativo
				? "bg-bg-weak-50 text-primary-base"
				: "text-text-sub-600 hover:bg-bg-weak-50 hover:text-text-strong-950",
		),
	};
	const conteudo = (
		<>
			<Icone icon={icone} />
			{!!contagem && (
				<span className="absolute -right-0.5 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary-base px-1 text-subheading-2xs tabular-nums text-static-white shadow-[0_0_0_2px_#fff]">
					{contagem}
				</span>
			)}
			{children}
		</>
	);
	return para ? (
		<Link to={para} {...props}>
			{conteudo}
		</Link>
	) : (
		<button type="button" onClick={onClick} {...props}>
			{conteudo}
		</button>
	);
}

/** Aba da barra de baixo, no celular. */
function Aba({
	icone,
	rotulo,
	para,
	ativo,
	contagem,
	ponto,
}: {
	icone: IconSvgElement;
	rotulo: string;
	para: Rota;
	ativo: boolean;
	contagem?: number;
	/** Cor do ponto de estado das Fontes. */
	ponto?: string;
}) {
	return (
		<Link
			to={para}
			aria-current={ativo ? "page" : undefined}
			className={cn(
				"flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-subheading-2xs outline-none focus-visible:bg-bg-weak-50",
				ativo ? "text-primary-base" : "text-text-sub-600",
			)}
		>
			<span className="relative">
				<Icone icon={icone} size={22} />
				{!!contagem && (
					<span className="absolute -right-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary-base px-1 text-subheading-2xs tabular-nums text-static-white shadow-[0_0_0_2px_#fff]">
						{contagem}
					</span>
				)}
				{ponto && (
					<span
						className={cn(
							"absolute -right-1 -top-0.5 size-2 rounded-full shadow-[0_0_0_2px_#fff]",
							ponto,
						)}
					/>
				)}
			</span>
			{rotulo}
		</Link>
	);
}

export function Marca({ className }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 100 100"
			role="img"
			aria-label="Decidas"
			className={cn("size-8 shrink-0", className)}
		>
			<path
				fill="#0B0B0B"
				fillRule="evenodd"
				d="M44 22.8H65.5V18.2C65.5 12.5 70.2 8 76.3 8C82.4 8 87 12.5 87 18.2V64.6C87 82 77.3 92 60 92H44C25 92 13.5 80.3 13.5 61.5V54.8C13.5 35.7 25.2 22.8 44 22.8Z M47.7 39.8H56.4C66.4 39.8 71.4 46.1 71.4 56.5S66.4 73.3 56.4 73.3H47.7C37.7 73.3 32.5 67 32.5 56.5S37.7 39.8 47.7 39.8Z"
			/>
		</svg>
	);
}

export function Trilho({
	naFila,
	adiadas,
	fontes,
	onSair,
	pagina = "foco",
}: {
	pagina?: "foco" | "pessoas" | "conectores" | "historico";
	naFila: number;
	adiadas: number;
	fontes: FonteVM[];
	onSair?: () => void;
}) {
	const comErro = fontes.filter((f) => f.erro || !f.ativo);
	const sync =
		fontes.length === 0
			? "Nenhuma Fonte conectada"
			: comErro.length
				? `Problema em ${comErro.map((f) => nomeFonte(f.fonte)).join(" e ")}`
				: `${fontes.map((f) => nomeFonte(f.fonte)).join(" e ")} sincronizados`;
	const corSync =
		fontes.length === 0
			? "bg-bg-sub-300"
			: comErro.length
				? "bg-warning-base"
				: "bg-success-base";
	return (
		<>
			<nav
				aria-label="Navegação"
				className="flex shrink-0 bg-bg-white-0 pb-[env(safe-area-inset-bottom)] shadow-[inset_0_1px_0_var(--color-stroke-soft-200)] md:hidden"
			>
				<Aba
					icone={Target02Icon}
					rotulo="Foco"
					para="/"
					ativo={pagina === "foco"}
					contagem={naFila}
				/>
				<Aba
					icone={StarIcon}
					rotulo="Pessoas"
					para="/pessoas"
					ativo={pagina === "pessoas"}
				/>
				<Aba
					icone={PlugSocketIcon}
					rotulo="Conectores"
					para="/conectores"
					ativo={pagina === "conectores"}
					ponto={corSync}
				/>
				<Aba
					icone={WorkHistoryIcon}
					rotulo="Histórico"
					para="/historico"
					ativo={pagina === "historico"}
				/>
			</nav>
			<aside className="flex w-[72px] shrink-0 flex-col items-center gap-6 bg-bg-white-0 py-5 shadow-[inset_-1px_0_0_var(--color-stroke-soft-200)] max-md:hidden">
				<Marca />
				<nav className="flex flex-col gap-2" aria-label="Navegação">
					<Item
						icone={Target02Icon}
						rotulo="Foco"
						para="/"
						ativo={pagina === "foco"}
						contagem={naFila}
					/>
					<Item icone={Clock01Icon} rotulo="Adiadas" contagem={adiadas} />
					<Item icone={CheckmarkCircle02Icon} rotulo="Resolvidas" />
					<Item
						icone={StarIcon}
						rotulo="Pessoas e conversas"
						para="/pessoas"
						ativo={pagina === "pessoas"}
					/>
					<Item
						icone={PlugSocketIcon}
						rotulo="Conectores"
						para="/conectores"
						ativo={pagina === "conectores"}
					/>
					<Item
						icone={WorkHistoryIcon}
						rotulo="Histórico de ações"
						para="/historico"
						ativo={pagina === "historico"}
					/>
				</nav>
				<div className="mt-auto flex flex-col gap-2">
					<Item icone={RefreshIcon} rotulo={sync} para="/conectores">
						<span
							className={cn(
								"absolute right-[9px] top-[9px] size-2 rounded-full shadow-[0_0_0_2px_#fff]",
								corSync,
							)}
						/>
					</Item>
					<Item icone={Settings02Icon} rotulo="Configurações" />
					{onSair && (
						<Item icone={Logout01Icon} rotulo="Sair" onClick={onSair} />
					)}
				</div>
			</aside>
		</>
	);
}
