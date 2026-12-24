import type { TipoPendencia } from "@decidas/core";
import type { PendenciaVM } from "@decidas/core/central";
import {
	Agreement02Icon,
	AlarmClockIcon,
	AlertCircleIcon,
	ArrowUpRight01Icon,
	BalanceScaleIcon,
	Calendar01Icon,
	Calendar03Icon,
	Cancel01Icon,
	Clock01Icon,
	InboxIcon,
	MoreHorizontalIcon,
	Notification01Icon,
	NotificationOff02Icon,
	QuoteDownIcon,
	RepeatIcon,
	SentIcon,
	StarIcon,
	StarOffIcon,
	Sun03Icon,
	SunriseIcon,
	Tick02Icon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { cn } from "#/lib/cn";
import { COR_FONTE } from "#/lib/fonte";
import {
	haQuanto,
	metaAdiamento,
	nomeFonte,
	primeiroNome,
	quandoCobrou,
	rotuloPrazo,
} from "#/lib/formato";
import { Avatar } from "../ui/avatar";
import { Badge } from "../ui/badge";
import { Botao } from "../ui/botao";
import { Icone } from "../ui/icone";
import { Kbd } from "../ui/kbd";

const TIPO: Record<
	TipoPendencia,
	{
		rotulo: string;
		icone: IconSvgElement;
		cor: "informacao" | "destaque";
		acao: string;
	}
> = {
	pedido: {
		rotulo: "Pedido",
		icone: InboxIcon,
		cor: "informacao",
		acao: "Responder",
	},
	decisao: {
		rotulo: "Decisão",
		icone: BalanceScaleIcon,
		cor: "destaque",
		acao: "Escolha uma resposta",
	},
	promessa: {
		rotulo: "Promessa",
		icone: Agreement02Icon,
		cor: "informacao",
		acao: "Avisar a pessoa",
	},
};

const ICONE_ADIAR: Record<string, IconSvgElement> = {
	"Hoje à noite": Sun03Icon,
	"Amanhã de manhã": SunriseIcon,
	"Sexta-feira": Calendar03Icon,
	"Próxima semana": Calendar01Icon,
};

export interface CartaoProps {
	p: PendenciaVM;
	agora: Date;
	selecionado: number;
	texto: string;
	opcoesAdiamento: { rotulo: string; ate: string }[];
	menuAberto: boolean;
	ocupado: boolean;
	progresso?: React.ReactNode;
	onMenu: (aberto: boolean) => void;
	onEscolher: (i: number) => void;
	onEditar: (texto: string) => void;
	onEnviar: () => void;
	onAdiar: (ate: string, rotulo: string) => void;
	onFeito: () => void;
	onDescartar: () => void;
	onVip: (ativo: boolean) => void;
	onSilenciar: (ativo: boolean) => void;
	/** null: "Usar o Milagre" está desligado. */
	milagre: React.ReactNode;
	/** Na página de apresentação o cartão é só um exemplo, não o título da página. */
	nivelTitulo?: "h1" | "h3";
}

const ITEM_MENU =
	"flex cursor-pointer items-center gap-2 rounded-lg p-2 text-paragraph-sm outline-none transition-colors duration-200 data-[highlighted]:bg-bg-weak-50";
const CONTEUDO_MENU =
	"z-40 flex origin-[var(--radix-dropdown-menu-content-transform-origin)] animate-surgir flex-col gap-1 rounded-2xl bg-bg-white-0 p-2 shadow-regular-md ring-1 ring-inset ring-stroke-soft-200";

export function CartaoPendencia(props: CartaoProps) {
	const { p, agora, selecionado, texto } = props;
	const tipo = TIPO[p.tipo];
	const prazo = p.prazo ? rotuloPrazo(p.prazo, agora) : null;
	const fonte = nomeFonte(p.fonte);
	const Titulo = props.nivelTitulo ?? "h1";

	return (
		<section
			key={p.id}
			aria-labelledby={`titulo-${p.id}`}
			className="flex flex-col gap-5 rounded-20 bg-bg-white-0 p-6 shadow-regular-xs max-md:gap-4 max-md:p-4 ring-1 ring-inset ring-stroke-soft-200"
		>
			<div className="flex items-center justify-between gap-3 max-md:items-start">
				<div className="flex flex-wrap items-center gap-2 max-md:pt-1">
					<Badge cor={tipo.cor} icone={tipo.icone}>
						{tipo.rotulo}
					</Badge>
					{prazo && (
						<Badge
							cor={prazo.urgente ? "erro" : "neutro"}
							icone={AlarmClockIcon}
						>
							{prazo.texto}
						</Badge>
					)}
					{p.cobrancas > 0 && (
						<Badge cor="aviso" icone={RepeatIcon}>
							Cobrada {p.cobrancas}x
						</Badge>
					)}
					{p.vip && (
						<Badge cor="vip" icone={StarIcon}>
							VIP
						</Badge>
					)}
				</div>
				<div className="flex shrink-0 items-center gap-1">
					{p.link && (
						<a
							href={p.link}
							target="_blank"
							rel="noreferrer"
							className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-label-sm text-primary-darker outline-none transition-colors hover:bg-primary-alpha-10 focus-visible:shadow-button-primary-focus"
						>
							<span>
								Abrir<span className="max-md:sr-only"> no {fonte}</span>
							</span>
							<Icone icon={ArrowUpRight01Icon} size={18} />
						</a>
					)}
					{/* No Linear não há pessoa pra VIP nem conversa pra silenciar. */}
					{p.fonte !== "linear" && (
						<Menu.Root modal={false}>
							<Menu.Trigger asChild>
								<Botao
									variante="fantasma"
									tamanho="icone"
									className="size-7"
									aria-label="Mais opções"
									disabled={props.ocupado}
								>
									<Icone icon={MoreHorizontalIcon} />
								</Botao>
							</Menu.Trigger>
							<Menu.Portal>
								<Menu.Content
									align="end"
									sideOffset={8}
									className={cn(CONTEUDO_MENU, "w-[264px]")}
								>
									{p.podeVip && (
										<Menu.Item
											onSelect={() => props.onVip(!p.vip)}
											className={ITEM_MENU}
										>
											<Icone
												icon={p.vip ? StarOffIcon : StarIcon}
												className="text-text-sub-600"
											/>
											{p.vip
												? `Tirar ${primeiroNome(p.pessoa)} dos VIPs`
												: `Marcar ${primeiroNome(p.pessoa)} como VIP`}
										</Menu.Item>
									)}
									<Menu.Item
										onSelect={() => props.onSilenciar(!p.silenciada)}
										className={ITEM_MENU}
									>
										<Icone
											icon={
												p.silenciada
													? Notification01Icon
													: NotificationOff02Icon
											}
											className="text-text-sub-600"
										/>
										{p.silenciada
											? "Reativar esta conversa"
											: p.fonte === "gmail"
												? "Silenciar esta thread"
												: p.fonte === "slack" && p.emGrupo
													? "Silenciar este canal"
													: "Silenciar esta conversa"}
									</Menu.Item>
								</Menu.Content>
							</Menu.Portal>
						</Menu.Root>
					)}
				</div>
			</div>

			<div className="flex flex-col gap-4">
				<Titulo
					id={`titulo-${p.id}`}
					className="m-0 text-title-h5 text-balance"
				>
					{p.titulo}
				</Titulo>
				<div className="flex items-center gap-3">
					<Avatar nome={p.pessoa} />
					<div className="flex min-w-0 flex-col">
						<span className="text-label-sm">{p.pessoa}</span>
						<span className="flex min-w-0 items-center gap-1 text-paragraph-xs text-text-sub-600">
							<span
								className={cn(
									"inline-block size-1.5 shrink-0 rounded-full",
									COR_FONTE[p.fonte],
								)}
							/>
							<span className="truncate">
								{fonte}
								{p.canal && ` · ${p.canal}`} · {haQuanto(p.criadaEm, agora)}
							</span>
						</span>
					</div>
				</div>
				{p.trecho && (
					<blockquote className="m-0 flex gap-2.5 rounded-xl bg-bg-weak-50 px-3.5 py-3 text-paragraph-sm text-text-sub-600">
						<Icone
							icon={QuoteDownIcon}
							size={18}
							className="mt-px shrink-0 text-text-soft-400"
						/>
						<span className="min-w-0 break-words">{p.trecho}</span>
					</blockquote>
				)}
				{p.falhaEnvio && (
					<div
						role="alert"
						className="flex items-start gap-2 rounded-lg bg-error-lighter px-2.5 py-2"
					>
						<Icone
							icon={AlertCircleIcon}
							size={16}
							className="mt-0.5 shrink-0 text-error-base"
						/>
						<span className="text-paragraph-sm">
							{p.falhaEnvio.incerta
								? `Não sei se sua resposta saiu (${p.falhaEnvio.motivo}). Confira na conversa antes de reenviar.`
								: `Não consegui enviar sua resposta (${p.falhaEnvio.motivo}). Tente de novo ou responda direto no ${fonte}.`}
						</span>
					</div>
				)}
				{p.ultimaCobranca && (
					<div className="flex items-center gap-2 rounded-lg bg-warning-lighter px-2.5 py-2">
						<Icone
							icon={RepeatIcon}
							size={16}
							className="shrink-0 text-warning-base"
						/>
						<span className="text-paragraph-sm">
							Cobrou {quandoCobrou(p.ultimaCobranca.em, agora)}: “
							{p.ultimaCobranca.trecho}”
						</span>
					</div>
				)}
			</div>

			<div className="-mx-6 h-px max-md:-mx-4 bg-stroke-soft-200" />

			{p.rascunhos.length > 0 && (
				<div className="flex flex-col gap-3">
					<span
						id={`opcoes-${p.id}`}
						className="text-subheading-xs uppercase text-text-soft-400"
					>
						{tipo.acao}
					</span>
					<fieldset
						aria-labelledby={`opcoes-${p.id}`}
						className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
					>
						{p.rascunhos.map((r, i) =>
							i === selecionado ? (
								<div
									key={r}
									className="flex items-start gap-3 rounded-xl bg-bg-white-0 px-3.5 py-3 shadow-button-primary-focus ring-1 ring-inset ring-primary-base"
								>
									<input
										type="radio"
										name={`rascunho-${p.id}`}
										checked
										readOnly
										aria-label={`Rascunho ${i + 1}`}
										className="sr-only"
									/>
									<Radio ativo />
									<div className="flex min-w-0 flex-1 flex-col gap-1">
										<textarea
											aria-label="Texto da resposta"
											value={texto}
											rows={2}
											onChange={(e) => props.onEditar(e.target.value)}
											onKeyDown={(e) => {
												if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
													e.preventDefault();
													props.onEnviar();
												} else if (e.key === "Escape") e.currentTarget.blur();
											}}
											className="min-h-10 w-full resize-none border-0 bg-transparent p-0 text-paragraph-sm text-text-strong-950 outline-none [field-sizing:content]"
										/>
										<div className="flex items-center justify-between">
											<span className="text-paragraph-xs text-text-soft-400">
												Você pode editar antes de enviar
											</span>
											<Kbd>{i + 1}</Kbd>
										</div>
									</div>
								</div>
							) : (
								<label
									key={r}
									className="group flex w-full cursor-pointer items-start gap-3 rounded-xl bg-bg-white-0 px-3.5 py-3 text-left shadow-regular-xs ring-1 ring-inset ring-stroke-soft-200 transition-[background-color,box-shadow] duration-200 ease-out hover:bg-bg-weak-50 hover:shadow-none hover:ring-transparent has-[:focus-visible]:shadow-button-important-focus has-[:focus-visible]:ring-stroke-strong-950"
								>
									<input
										type="radio"
										name={`rascunho-${p.id}`}
										checked={false}
										onChange={() => props.onEscolher(i)}
										className="sr-only"
									/>
									<Radio />
									<span className="min-w-0 flex-1 text-paragraph-sm">{r}</span>
									<Kbd>{i + 1}</Kbd>
								</label>
							),
						)}
					</fieldset>
				</div>
			)}

			{props.milagre}

			{/* No celular fica preso embaixo, ao alcance do polegar. */}
			<div className="flex items-center gap-2 max-md:sticky max-md:-bottom-4 max-md:-mx-[15px] max-md:-mb-[15px] max-md:grid max-md:grid-cols-3 max-md:rounded-b-[19px] max-md:bg-bg-white-0 max-md:p-[15px] max-md:pt-3 max-md:shadow-[0_-1px_0_var(--color-stroke-soft-200)] max-md:[&>button]:h-11 max-md:[&>button]:px-1.5 max-md:[&_svg]:shrink-0 max-md:[&>button]:gap-2 max-md:[&>button]:px-2">
				{p.rascunhos.length > 0 && (
					<Botao
						className="max-md:col-span-3"
						onClick={props.onEnviar}
						disabled={props.ocupado || !texto.trim()}
					>
						<Icone icon={SentIcon} />
						Enviar no {fonte}
						<Kbd inverso>⏎</Kbd>
					</Botao>
				)}
				<Menu.Root open={props.menuAberto} onOpenChange={props.onMenu}>
					<Menu.Trigger asChild>
						<Botao variante="contorno" disabled={props.ocupado}>
							<Icone icon={Clock01Icon} />
							Adiar
							<Kbd>A</Kbd>
						</Botao>
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Content
							align="start"
							sideOffset={8}
							className={cn(CONTEUDO_MENU, "w-[248px]")}
						>
							<Menu.Label className="px-2 py-1 text-subheading-xs uppercase text-text-soft-400">
								Adiar até
							</Menu.Label>
							{props.opcoesAdiamento.map((o) => (
								<Menu.Item
									key={o.rotulo}
									onSelect={() => props.onAdiar(o.ate, o.rotulo)}
									className={ITEM_MENU}
								>
									<Icone
										icon={ICONE_ADIAR[o.rotulo] ?? Calendar03Icon}
										className="text-text-sub-600"
									/>
									{o.rotulo}
									<span className="ml-auto text-paragraph-xs text-text-soft-400">
										{metaAdiamento(o.ate, agora)}
									</span>
								</Menu.Item>
							))}
						</Menu.Content>
					</Menu.Portal>
				</Menu.Root>
				<span className="min-w-0 flex-1 max-md:hidden" />
				<Botao
					variante="fantasma"
					className="gap-2 px-3"
					onClick={props.onFeito}
					disabled={props.ocupado}
				>
					<Icone icon={Tick02Icon} />
					Já fiz
					<Kbd>F</Kbd>
				</Botao>
				<Botao
					variante="fantasma"
					className="gap-2 px-3"
					onClick={props.onDescartar}
					disabled={props.ocupado}
				>
					<Icone icon={Cancel01Icon} />
					Descartar
					<Kbd>D</Kbd>
				</Botao>
			</div>
		</section>
	);
}

function Radio({ ativo }: { ativo?: boolean }) {
	return (
		<span className="relative mt-0 size-5 shrink-0" aria-hidden>
			<span
				className={cn(
					"absolute inset-0.5 rounded-full transition-colors duration-200 ease-out",
					ativo
						? "bg-primary-base"
						: "bg-bg-soft-200 group-hover:bg-bg-sub-300",
				)}
			/>
			<span
				className={cn(
					"absolute rounded-full bg-bg-white-0 drop-shadow-[0_2px_1px_rgba(27,28,29,0.12)]",
					ativo ? "inset-1.5" : "inset-[3.5px]",
				)}
			/>
		</span>
	);
}
