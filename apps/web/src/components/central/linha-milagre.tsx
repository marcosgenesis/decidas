import type { ChatVM } from "@decidas/core/central";
import {
	AiChat02Icon,
	AlertCircleIcon,
	ArrowUpRight01Icon,
	Loading03Icon,
} from "@hugeicons/core-free-icons";
import { Botao } from "../ui/botao";
import { Icone } from "../ui/icone";
import { Kbd } from "../ui/kbd";

/** Pede um Chat no Milagre sobre a Pendência e acompanha até ele abrir. */
export function LinhaMilagre({
	chat,
	pedindo,
	ocupado,
	onAbrir,
}: {
	chat: ChatVM | null;
	/** O pedido ainda está indo pro servidor. */
	pedindo: boolean;
	ocupado: boolean;
	onAbrir: () => void;
}) {
	const abrindo = pedindo || chat?.status === "abrindo";
	const falhou = !abrindo && chat?.status === "falhou";
	const link = !abrindo && chat?.status === "aberto" ? chat.link : null;
	return (
		<div
			aria-live="polite"
			className="flex min-h-11 items-center gap-2.5 rounded-xl py-1.5 pl-3.5 pr-2 ring-1 ring-inset ring-stroke-soft-200"
		>
			<Icone
				icon={abrindo ? Loading03Icon : falhou ? AlertCircleIcon : AiChat02Icon}
				size={18}
				className={
					abrindo
						? "shrink-0 animate-spin text-text-soft-400 motion-reduce:animate-none"
						: falhou
							? "shrink-0 text-error-base"
							: "shrink-0 text-text-sub-600"
				}
			/>
			<span className="min-w-0 flex-1 text-paragraph-sm text-text-sub-600">
				{abrindo
					? "Abrindo um Chat no Milagre…"
					: falhou
						? `O Chat não abriu: ${chat?.erro ?? "motivo desconhecido"}.`
						: link
							? "Chat aberto no Milagre"
							: "Resolver isto com um agente"}
			</span>
			{!abrindo && (
				<Botao
					variante={link ? "fantasma" : "link"}
					tamanho="link"
					onClick={onAbrir}
					disabled={ocupado}
				>
					{link
						? "Abrir outro"
						: falhou
							? "Tentar de novo"
							: "Abrir no Milagre"}
					{!link && <Kbd>M</Kbd>}
				</Botao>
			)}
			{link && (
				<a
					href={link}
					className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-label-sm text-primary-darker outline-none transition-colors hover:bg-primary-alpha-10 focus-visible:shadow-button-primary-focus"
				>
					Ver Chat
					<Icone icon={ArrowUpRight01Icon} size={18} />
				</a>
			)}
		</div>
	);
}
