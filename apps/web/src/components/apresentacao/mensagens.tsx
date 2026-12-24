import { StarIcon } from "@hugeicons/core-free-icons";
import { iniciais } from "#/components/ui/avatar";
import { Icone } from "#/components/ui/icone";
import { cn } from "#/lib/cn";

/*
 * Mensagens de exemplo com a cara do aplicativo de onde vêm. As cores são as
 * de cada aplicativo, não as do Decidas.
 */

export type Mensagem =
	| {
			fonte: "telegram";
			quem: string;
			/** Em grupo, quem falou. */
			autor?: string;
			texto: string;
			hora: string;
			naoLidas: number;
			cor: string;
	  }
	| {
			fonte: "slack";
			quem: string;
			canal?: string;
			app?: boolean;
			texto: string;
			hora: string;
			reacao?: [string, number];
			cor: string;
	  }
	| {
			fonte: "gmail";
			quem: string;
			assunto: string;
			texto: string;
			hora: string;
	  }
	| { fonte: "linear"; codigo: string; texto: string; etiqueta: string };

const CAIXA = "bg-bg-white-0 text-text-strong-950";

export function CartaoMensagem({ m }: { m: Mensagem }) {
	switch (m.fonte) {
		case "telegram":
			return <Telegram m={m} />;
		case "slack":
			return <Slack m={m} />;
		case "gmail":
			return <Gmail m={m} />;
		case "linear":
			return <Linear m={m} />;
	}
}

type De<F extends Mensagem["fonte"]> = { m: Extract<Mensagem, { fonte: F }> };

/** Notificação de conversa: avatar redondo com o selo do aplicativo. */
function Telegram({ m }: De<"telegram">) {
	return (
		<div className={cn(CAIXA, "flex gap-2.5 rounded-2xl p-2.5 pr-3")}>
			<span className="relative size-10 shrink-0 self-start">
				<span
					className="flex size-full items-center justify-center rounded-full text-label-sm text-static-white"
					style={{ backgroundColor: m.cor }}
				>
					{iniciais(m.quem)}
				</span>
				<LogoTelegram className="absolute -right-1 -bottom-1 size-4.5 rounded-full bg-static-white ring-2 ring-static-white" />
			</span>
			<div className="min-w-0 flex-1">
				<div className="flex items-baseline justify-between gap-2">
					<b className="truncate text-label-sm font-semibold">{m.quem}</b>
					<span className="text-[11px] text-text-sub-600">{m.hora}</span>
				</div>
				<div className="flex items-end justify-between gap-2">
					<p className="m-0 text-[13px] leading-[18px] text-text-sub-600 max-lg:truncate">
						{m.autor && (
							<span className="text-text-strong-950">{m.autor}: </span>
						)}
						{m.texto}
					</p>
					<span className="flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-full bg-telegram px-1 text-[11px] font-medium text-static-white">
						{m.naoLidas}
					</span>
				</div>
			</div>
		</div>
	);
}

/** Mensagem no canal: avatar quadrado, nome com hora e reação. */
function Slack({ m }: De<"slack">) {
	return (
		<div className={cn(CAIXA, "overflow-hidden rounded-xl")}>
			<div className="flex items-center gap-1.5 bg-[#4a154b] px-3 py-1.5 text-[12px] leading-4 font-semibold text-static-white max-lg:py-1">
				<LogoSlack className="size-3" />
				{m.canal ? `# ${m.canal}` : m.quem}
			</div>
			<div className="flex gap-2 px-3 pt-2 pb-2.5 max-lg:py-1.5">
				<span
					className="flex size-8 shrink-0 items-center justify-center rounded-lg text-label-xs text-static-white"
					style={{ backgroundColor: m.cor }}
				>
					{iniciais(m.quem)}
				</span>
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-1.5 leading-4.5">
						<b className="truncate text-[13px] font-bold">{m.quem}</b>
						{m.app && (
							<span className="rounded-[3px] bg-bg-soft-200 px-1 text-[9px] leading-3.5 font-semibold text-text-sub-600">
								APP
							</span>
						)}
						<span className="text-[11px] text-text-sub-600">{m.hora}</span>
					</div>
					<p className="m-0 text-[13px] leading-[18px] max-lg:truncate">
						{m.texto}
					</p>
					{m.reacao && (
						<span className="mt-1.5 inline-flex h-5.5 items-center gap-1 rounded-full bg-bg-weak-50 px-2 text-[11px] text-text-sub-600 ring-1 ring-inset ring-stroke-soft-200 max-lg:hidden">
							{m.reacao[0]} {m.reacao[1]}
						</span>
					)}
				</div>
			</div>
		</div>
	);
}

/** Linha não lida da caixa de entrada: remetente e assunto em negrito. */
function Gmail({ m }: De<"gmail">) {
	return (
		<div className={cn(CAIXA, "flex gap-3 rounded-2xl p-3 max-lg:py-2.5")}>
			<LogoGmail className="mt-1 w-5.5 shrink-0 self-start" />
			<div className="min-w-0 flex-1 text-[13px] leading-[18px]">
				<div className="flex items-baseline justify-between gap-2">
					<b className="truncate text-sm font-bold">{m.quem}</b>
					<span className="text-[11px] font-bold text-[#0b57d0]">{m.hora}</span>
				</div>
				<p className="m-0 truncate font-bold">{m.assunto}</p>
				<div className="flex items-center justify-between gap-2 text-text-sub-600 max-lg:hidden">
					<p className="m-0 truncate">{m.texto}</p>
					<Icone icon={StarIcon} size={16} className="shrink-0" />
				</div>
			</div>
		</div>
	);
}

/** Cartão do quadro: código, título, prioridade e etiqueta. */
function Linear({ m }: De<"linear">) {
	return (
		<div
			className={cn(
				CAIXA,
				"rounded-lg p-3 text-[13px] leading-[18px] ring-1 ring-stroke-soft-200",
			)}
		>
			<div className="flex items-center justify-between text-[12px] text-text-sub-600">
				{m.codigo}
				<span className="flex size-5 items-center justify-center rounded-full bg-linear text-[9px] font-medium text-static-white">
					EU
				</span>
			</div>
			<p className="mt-1 mb-2.5 flex gap-2 font-medium">
				{/* Círculo vazio: a issue está em "a fazer". */}
				<span className="mt-0.5 size-3.5 shrink-0 rounded-full border-[1.5px] border-bg-sub-300" />
				{m.texto}
			</p>
			<div className="flex gap-1.5 text-[11px] text-text-sub-600">
				<span className="flex h-5.5 w-6.5 items-center justify-center rounded-md ring-1 ring-inset ring-stroke-soft-200">
					<svg viewBox="0 0 14 14" className="size-3.5" aria-hidden="true">
						<path
							fill="currentColor"
							d="M1 8h3v5H1zM5.5 5h3v8h-3zM10 1h3v12h-3z"
						/>
					</svg>
				</span>
				<span className="flex h-5.5 items-center gap-1.5 rounded-full px-2 ring-1 ring-inset ring-stroke-soft-200">
					<span className="size-2 rounded-full bg-[#eb5757]" />
					{m.etiqueta}
				</span>
			</div>
		</div>
	);
}

function LogoTelegram({ className }: { className?: string }) {
	return (
		<svg viewBox="0 0 24 24" className={className} aria-hidden="true">
			<path
				className="fill-telegram"
				d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"
			/>
		</svg>
	);
}

function LogoSlack({ className }: { className?: string }) {
	return (
		<svg viewBox="0 0 122.8 122.8" className={className} aria-hidden="true">
			<path
				fill="#e01e5a"
				d="M25.8 77.6c0 7.1-5.8 12.9-12.9 12.9S0 84.7 0 77.6s5.8-12.9 12.9-12.9h12.9v12.9zm6.5 0c0-7.1 5.8-12.9 12.9-12.9s12.9 5.8 12.9 12.9v32.3c0 7.1-5.8 12.9-12.9 12.9s-12.9-5.8-12.9-12.9V77.6z"
			/>
			<path
				fill="#36c5f0"
				d="M45.2 25.8c-7.1 0-12.9-5.8-12.9-12.9S38.1 0 45.2 0s12.9 5.8 12.9 12.9v12.9H45.2zm0 6.5c7.1 0 12.9 5.8 12.9 12.9s-5.8 12.9-12.9 12.9H12.9C5.8 58.1 0 52.3 0 45.2s5.8-12.9 12.9-12.9h32.3z"
			/>
			<path
				fill="#2eb67d"
				d="M97 45.2c0-7.1 5.8-12.9 12.9-12.9s12.9 5.8 12.9 12.9-5.8 12.9-12.9 12.9H97V45.2zm-6.5 0c0 7.1-5.8 12.9-12.9 12.9s-12.9-5.8-12.9-12.9V12.9C64.7 5.8 70.5 0 77.6 0s12.9 5.8 12.9 12.9v32.3z"
			/>
			<path
				fill="#ecb22e"
				d="M77.6 97c7.1 0 12.9 5.8 12.9 12.9s-5.8 12.9-12.9 12.9-12.9-5.8-12.9-12.9V97h12.9zm0-6.5c-7.1 0-12.9-5.8-12.9-12.9s5.8-12.9 12.9-12.9h32.3c7.1 0 12.9 5.8 12.9 12.9s-5.8 12.9-12.9 12.9H77.6z"
			/>
		</svg>
	);
}

function LogoGmail({ className }: { className?: string }) {
	return (
		<svg viewBox="52 42 88 66" className={className} aria-hidden="true">
			<path fill="#4285f4" d="M58 108h14V74L52 59v43c0 3.32 2.69 6 6 6" />
			<path fill="#34a853" d="M120 108h14c3.32 0 6-2.69 6-6V59l-20 15" />
			<path fill="#fbbc04" d="M120 48v26l20-15v-8c0-7.42-8.47-11.65-14.4-7.2" />
			<path fill="#ea4335" d="M72 74V48l24 18 24-18v26L96 92" />
			<path
				fill="#c5221f"
				d="M52 51v8l20 15V48l-5.6-4.2c-5.94-4.45-14.4-.22-14.4 7.2"
			/>
		</svg>
	);
}
