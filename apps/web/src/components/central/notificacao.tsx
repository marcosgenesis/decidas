import {
	Alert02Icon,
	Cancel01Icon,
	CheckmarkCircle02Icon,
} from "@hugeicons/core-free-icons";
import { cn } from "#/lib/cn";
import { Botao } from "../ui/botao";
import { Icone } from "../ui/icone";

export interface Aviso {
	id: number;
	titulo: string;
	descricao?: string;
	erro?: boolean;
	duracao?: number;
	desfazer?: () => void;
	link?: { rotulo: string; href: string };
}

const DURACAO_AVISO_MS = 5_000;
const DURACAO_ERRO_MS = 15_000;

/** Erro fica mais tempo: se sumir antes de ler, parece que deu certo. */
export const duracaoDe = (a: Pick<Aviso, "duracao" | "erro">) =>
	a.duracao ?? (a.erro ? DURACAO_ERRO_MS : DURACAO_AVISO_MS);

export function Notificacao({
	aviso,
	fechar,
}: {
	aviso: Aviso | null;
	fechar: () => void;
}) {
	return (
		<div
			// No celular vai pro topo: embaixo cobriria os botões.
			className="fixed bottom-6 right-6 z-50 w-[400px] max-w-[calc(100vw-48px)] max-md:inset-x-3 max-md:bottom-auto max-md:top-[calc(0.75rem+env(safe-area-inset-top))] max-md:w-auto max-md:max-w-none"
			aria-live="polite"
		>
			{aviso && (
				<div
					key={aviso.id}
					className="flex animate-entrar items-start gap-3 rounded-xl bg-bg-white-0 px-3.5 pb-4 pt-3.5 shadow-regular-md max-md:py-3 ring-1 ring-inset ring-stroke-soft-200"
				>
					<Icone
						icon={aviso.erro ? Alert02Icon : CheckmarkCircle02Icon}
						className={aviso.erro ? "text-error-base" : "text-success-base"}
					/>
					{/* No celular fica numa linha só, pra não cobrir a próxima Pendência. */}
					<div
						className={cn(
							"flex min-w-0 flex-1 flex-col gap-1",
							!aviso.erro &&
								"max-md:flex-row max-md:justify-between max-md:gap-3",
						)}
					>
						<span className="text-label-sm">{aviso.titulo}</span>
						{aviso.descricao && (
							<span
								className={cn(
									"line-clamp-2 text-paragraph-sm text-text-sub-600",
									!aviso.erro && "max-md:hidden",
								)}
							>
								{aviso.descricao}
							</span>
						)}
						{(aviso.desfazer || aviso.link) && (
							<div className="flex h-5 shrink-0 items-center gap-3">
								{aviso.desfazer && (
									<Botao
										variante="link"
										tamanho="link"
										className="-ml-2"
										onClick={aviso.desfazer}
									>
										Desfazer
									</Botao>
								)}
								{aviso.link && (
									<a
										href={aviso.link.href}
										target="_blank"
										rel="noreferrer"
										className="text-label-sm text-text-sub-600 hover:underline max-md:hidden"
									>
										{aviso.link.rotulo}
									</a>
								)}
							</div>
						)}
					</div>
					<button
						type="button"
						onClick={fechar}
						aria-label="Fechar"
						className="flex size-5 cursor-pointer items-center justify-center rounded-md text-text-soft-400 hover:text-text-sub-600"
					>
						<Icone icon={Cancel01Icon} size={18} />
					</button>
				</div>
			)}
		</div>
	);
}
