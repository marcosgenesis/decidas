import {
	Alert02Icon,
	Cancel01Icon,
	CheckmarkCircle02Icon,
} from "@hugeicons/core-free-icons";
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
			className="fixed bottom-6 right-6 z-50 w-[400px] max-w-[calc(100vw-48px)]"
			aria-live="polite"
		>
			{aviso && (
				<div
					key={aviso.id}
					className="flex animate-entrar items-start gap-3 rounded-xl bg-bg-white-0 px-3.5 pb-4 pt-3.5 shadow-regular-md ring-1 ring-inset ring-stroke-soft-200"
				>
					<Icone
						icon={aviso.erro ? Alert02Icon : CheckmarkCircle02Icon}
						className={aviso.erro ? "text-error-base" : "text-success-base"}
					/>
					<div className="flex min-w-0 flex-1 flex-col gap-1">
						<span className="text-label-sm">{aviso.titulo}</span>
						{aviso.descricao && (
							<span className="line-clamp-2 text-paragraph-sm text-text-sub-600">
								{aviso.descricao}
							</span>
						)}
						{(aviso.desfazer || aviso.link) && (
							<div className="flex items-center gap-3">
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
										className="text-label-sm text-text-sub-600 hover:underline"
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
