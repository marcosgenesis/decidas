import { ArrowUpRight01Icon } from "@hugeicons/core-free-icons";
import { Icone } from "#/components/ui/icone";
import { cn } from "#/lib/cn";

const REPOSITORIO = "https://github.com/marcosgenesis/decidas";
export const COMANDOS = `git clone ${REPOSITORIO}.git
cd decidas && pnpm install
pnpm dev:web`;

export function Marca() {
	return (
		<span className="inline-flex items-center gap-2.5 text-lg font-semibold tracking-[-0.02em]">
			<svg viewBox="0 0 100 100" className="size-7" aria-hidden="true">
				<path
					fill="currentColor"
					fillRule="evenodd"
					d="M44 22.8H65.5V18.2C65.5 12.5 70.2 8 76.3 8C82.4 8 87 12.5 87 18.2V64.6C87 82 77.3 92 60 92H44C25 92 13.5 80.3 13.5 61.5V54.8C13.5 35.7 25.2 22.8 44 22.8Z M47.7 39.8H56.4C66.4 39.8 71.4 46.1 71.4 56.5S66.4 73.3 56.4 73.3H47.7C37.7 73.3 32.5 67 32.5 56.5S37.7 39.8 47.7 39.8Z"
				/>
			</svg>
			Decidas
		</span>
	);
}

export function LinkGitHub({
	children,
	className,
}: {
	children: React.ReactNode;
	className?: string;
}) {
	return (
		<a
			href={REPOSITORIO}
			target="_blank"
			rel="noreferrer"
			className={cn(
				"inline-flex items-center gap-1 rounded-lg text-label-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current",
				className,
			)}
		>
			{children}
			<Icone icon={ArrowUpRight01Icon} size={18} />
		</a>
	);
}

/** Botão preto grande, legível tanto no laranja quanto no verde-limão. */
export const BOTAO_PRETO =
	"inline-flex h-13 cursor-pointer items-center justify-center gap-2 rounded-xl bg-static-black px-5.5 text-label-md text-static-white outline-none transition-[background-color,transform] duration-200 ease-out hover:bg-bg-surface-800 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-static-black";

/** Título das seções coloridas. */
export const TITULO =
	"m-0 text-[clamp(44px,6vw,84px)] leading-[0.98] font-bold tracking-[-0.045em] text-balance";
