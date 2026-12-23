import type { TipoFonte } from "@decidas/core";
import {
	alvoDoConector,
	alvoDoMilagre,
	type ComandoConector,
	type ComandoMilagre,
	type ConectorVM,
	type ContaConectorVM,
	type MilagreVM,
} from "@decidas/core/central";
import { manifestSlack } from "@decidas/core/slack";
import {
	Add01Icon,
	AiChat02Icon,
	Alert02Icon,
	ArrowDown01Icon,
	Cancel01Icon,
	Copy01Icon,
	Delete02Icon,
	InformationCircleIcon,
	KanbanIcon,
	Key01Icon,
	LinkSquare02Icon,
	Loading03Icon,
	Mail01Icon,
	MoreHorizontalIcon,
	PauseIcon,
	PlayIcon,
	RefreshIcon,
	Robot01Icon,
	SlackIcon,
	TelegramIcon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
	type Aviso,
	duracaoDe,
	Notificacao,
} from "#/components/central/notificacao";
import { Trilho } from "#/components/central/trilho";
import { Badge } from "#/components/ui/badge";
import { Botao } from "#/components/ui/botao";
import { Chave } from "#/components/ui/chave";
import { Icone } from "#/components/ui/icone";
import { cn } from "#/lib/cn";
import { haQuanto, nomeFonte } from "#/lib/formato";
import { sairDaConta, tocar } from "#/lib/registro-de-toques";
import { novoToque } from "#/lib/toques";
import { obterSessao } from "#/server/auth";
import {
	agirConectores,
	agirMilagre,
	carregarCentral,
	carregarConectores,
	conectarSlack,
	testarBot,
} from "#/server/central";

export const Route = createFileRoute("/conectores")({
	beforeLoad: async () => {
		const usuario = await obterSessao();
		if (!usuario) throw redirect({ to: "/entrar" });
		return { usuario };
	},
	loader: async () => {
		const [central, conectores] = await Promise.all([
			carregarCentral(),
			carregarConectores(),
		]);
		return { central, conectores };
	},
	component: Conectores,
});

/** Enquanto o worker atende um pedido, a tela se atualiza nesse ritmo. */
const ATUALIZAR_RAPIDO_MS = 3_000;
const ATUALIZAR_MS = 30_000;

type Marca = TipoFonte | "bot" | "milagre";

const LOGO: Record<Marca, { icone: IconSvgElement; cor: string }> = {
	telegram: { icone: TelegramIcon, cor: "bg-telegram" },
	gmail: { icone: Mail01Icon, cor: "bg-gmail" },
	slack: { icone: SlackIcon, cor: "bg-slack" },
	linear: { icone: KanbanIcon, cor: "bg-linear" },
	bot: { icone: Robot01Icon, cor: "bg-text-strong-950" },
	milagre: { icone: AiChat02Icon, cor: "bg-text-strong-950" },
};
const MODO: Record<TipoFonte, string> = {
	telegram: "A cada 1 min",
	gmail: "A cada 2 min",
	slack: "Tempo real",
	linear: "A cada 5 min",
};
/** Telegram e Gmail se conectam pelo Terminal (login interativo). */
const LOGIN: Partial<Record<TipoFonte, string>> = {
	telegram: "pnpm --filter @decidas/worker telegram:login",
	gmail: "pnpm --filter @decidas/worker gmail:login",
};
const LINK_CRIAR_APP = `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(manifestSlack()))}`;

type Estado =
	| "ok"
	| "erro"
	| "pausado"
	| "sincronizando"
	| "conectando"
	| "nao_conectado";

function estadoFonte(c: ConectorVM): Estado {
	if (!c.conectado) return "nao_conectado";
	if (c.pausado) return "pausado";
	if (c.sincronizando) return "sincronizando";
	if (c.erro) return "erro";
	return "ok";
}

function estadoConta(c: ContaConectorVM): Estado {
	if (c.erro) return "erro";
	if (c.pausada) return "pausado";
	if (!c.conectada) return "conectando";
	if (c.sincronizando) return "sincronizando";
	return "ok";
}

const pendencias = (n: number) =>
	`${n} ${n === 1 ? "Pendência" : "Pendências"} em 7 dias`;

function Conectores() {
	const { central, conectores: vm } = Route.useLoaderData();
	const router = useRouter();
	const agora = new Date(vm.agora);
	const [ocupado, setOcupado] = useState(false);
	const [aviso, setAviso] = useState<Aviso | null>(null);
	const [slackAberto, setSlackAberto] = useState(true);
	/** Painel do Slack: null fechado; "novo" ou a conta a reconectar. */
	const [painel, setPainel] = useState<"novo" | ContaConectorVM | null>(null);
	const seq = useRef(0);

	const avisar = (a: Omit<Aviso, "id">) =>
		setAviso({ ...a, id: ++seq.current });
	useEffect(() => {
		if (!aviso) return;
		const t = setTimeout(() => setAviso(null), duracaoDe(aviso));
		return () => clearTimeout(t);
	}, [aviso]);

	const linear = vm.conectores.find((c) => c.fonte === "linear");
	const lidos = vm.conectores.filter(
		(c) => c.fonte !== "linear" || vm.milagre.ligado,
	);
	const esperando =
		vm.milagre.conferindo ||
		lidos.some(
			(c) =>
				c.sincronizando ||
				c.contas.some(
					(x) => x.sincronizando || estadoConta(x) === "conectando",
				),
		);
	useEffect(() => {
		const t = setInterval(
			() => void router.invalidate(),
			esperando ? ATUALIZAR_RAPIDO_MS : ATUALIZAR_MS,
		);
		return () => clearInterval(t);
	}, [esperando, router]);

	async function executar(
		cmd: Exclude<ComandoConector, { tipo: "registrar_conta" }>,
		a?: Omit<Aviso, "id">,
	) {
		setOcupado(true);
		try {
			await tocar(novoToque(), alvoDoConector(cmd), (toque) =>
				agirConectores({ data: { ...cmd, toque } }),
			);
			if (a) avisar(a);
			await router.invalidate();
		} catch (e) {
			avisar({ titulo: "Não deu certo", descricao: mensagemDe(e), erro: true });
		} finally {
			setOcupado(false);
		}
	}

	async function noMilagre(
		cmd: Exclude<ComandoMilagre, { tipo: "abrir_chat" }>,
		a: Omit<Aviso, "id">,
	) {
		setOcupado(true);
		try {
			await tocar(novoToque(), alvoDoMilagre(cmd), (toque) =>
				agirMilagre({ data: { ...cmd, toque } }),
			);
			avisar(a);
			await router.invalidate();
		} catch (e) {
			avisar({ titulo: "Não deu certo", descricao: mensagemDe(e), erro: true });
		} finally {
			setOcupado(false);
		}
	}

	const sincronizar = (fonte: TipoFonte, nome: string, contaId?: string) =>
		executar(
			{ tipo: "sincronizar", fonte, contaId },
			{
				titulo: `Lendo ${nome} agora`,
				descricao: "Leva alguns segundos. O que for novo vai pro Foco.",
			},
		);

	const pausar = (
		fonte: TipoFonte,
		nome: string,
		pausado: boolean,
		contaId?: string,
	) =>
		executar(
			{ tipo: "pausar", fonte, contaId, pausado },
			{
				titulo: pausado ? `${nome} pausado` : `${nome} retomado`,
				descricao: pausado
					? "Mensagens novas não viram Pendência até você retomar."
					: "Vou buscar o que chegou enquanto estava pausado.",
				desfazer: async () => {
					setAviso(null);
					await executar({ tipo: "pausar", fonte, contaId, pausado: !pausado });
				},
			},
		);

	const remover = (fonte: "slack" | "linear", c: ContaConectorVM) =>
		executar(
			{ tipo: "remover_conta", fonte, contaId: c.id },
			{
				titulo: `${c.nome} removido`,
				descricao:
					fonte === "slack"
						? "Tokens apagados do Keychain. As Pendências continuam."
						: "Parei de ler as issues dele. As Pendências continuam.",
			},
		);

	async function copiarLogin(fonte: TipoFonte) {
		const cmd = LOGIN[fonte];
		if (!cmd) return;
		await navigator.clipboard.writeText(cmd);
		avisar({
			titulo: "Comando copiado",
			descricao: "Cole no Terminal, na pasta do Decidas, e siga as instruções.",
		});
	}

	async function irProLogin() {
		await sairDaConta();
		await router.navigate({ to: "/entrar" });
	}

	async function testar() {
		setOcupado(true);
		try {
			await testarBot();
			avisar({
				titulo: "Teste enviado",
				descricao: "Olha no Telegram: o Bot mandou uma mensagem pra você.",
			});
		} catch (e) {
			avisar({
				titulo: "O teste não chegou",
				descricao: mensagemDe(e),
				erro: true,
			});
		} finally {
			setOcupado(false);
		}
	}

	return (
		<div className="flex h-dvh max-md:flex-col-reverse">
			<Trilho
				pagina="conectores"
				naFila={central.fila.length}
				adiadas={central.adiadas}
				fontes={central.fontes}
				onSair={central.demonstracao ? undefined : irProLogin}
			/>
			<main className="flex min-h-0 min-w-0 flex-1 flex-col items-center overflow-auto px-6 pb-10 pt-7 max-md:px-3 max-md:pb-4 max-md:pt-[calc(1rem+env(safe-area-inset-top))]">
				<div className="flex w-full max-w-[760px] flex-col gap-5">
					<header className="px-1">
						<h1 className="m-0 text-title-h5">Conectores</h1>
						<p className="m-0 mt-1 text-paragraph-sm text-text-sub-600">
							De onde o Decidas lê e por onde ele te avisa.
						</p>
					</header>

					<Secao titulo="Fontes">
						{vm.conectores
							.filter((c) => c.fonte !== "linear")
							.map((c) =>
								c.fonte === "slack" ? (
									<LinhaSlack
										key={c.fonte}
										c={c}
										aberto={slackAberto}
										onAbrir={() => setSlackAberto((a) => !a)}
									>
										{c.contas.map((x) => (
											<LinhaConta
												key={x.id}
												fonte="slack"
												c={x}
												agora={agora}
												ocupado={ocupado}
												noMac={vm.noMac}
												onSincronizar={() => sincronizar("slack", x.nome, x.id)}
												onPausar={(p) => pausar("slack", x.nome, p, x.id)}
												onRemover={() => remover("slack", x)}
												onReconectar={() => setPainel(x)}
											/>
										))}
										{vm.noMac && (
											<div>
												<Botao
													variante="link"
													tamanho="link"
													className="ml-0.5 mt-1.5"
													onClick={() => setPainel("novo")}
												>
													<Icone icon={Add01Icon} size={18} />
													Adicionar workspace
												</Botao>
											</div>
										)}
									</LinhaSlack>
								) : (
									<LinhaFonte
										key={c.fonte}
										c={c}
										agora={agora}
										ocupado={ocupado}
										onSincronizar={() =>
											sincronizar(c.fonte, nomeFonte(c.fonte))
										}
										onPausar={(p) => pausar(c.fonte, nomeFonte(c.fonte), p)}
										onCopiarLogin={() => copiarLogin(c.fonte)}
									/>
								),
							)}
					</Secao>

					<Secao titulo="Milagre">
						<LinhaMilagre
							m={vm.milagre}
							ocupado={ocupado}
							onMudar={(ligado) =>
								noMilagre(
									{ tipo: "ligar", ligado },
									ligado
										? {
												titulo: "Milagre ligado",
												descricao:
													"Escolha embaixo o que ler do Linear. No Foco, cada Pendência ganhou “Abrir no Milagre”.",
											}
										: {
												titulo: "Milagre desligado",
												descricao:
													"Parei de ler o Linear. As Pendências que já existem continuam.",
											},
								)
							}
						/>
						{vm.milagre.ligado && (
							<div className="flex animate-entrar flex-col pb-3 pl-[68px] pr-4 pt-3 max-md:px-2">
								{linear?.contas.map((x) => (
									<LinhaConta
										key={x.id}
										fonte="linear"
										c={x}
										agora={agora}
										ocupado={ocupado}
										noMac={vm.noMac}
										onSincronizar={() => sincronizar("linear", x.nome, x.id)}
										onPausar={(p) => pausar("linear", x.nome, p, x.id)}
										onRemover={() => remover("linear", x)}
									/>
								))}
								{vm.milagre.disponiveis.map((w) => (
									<div
										key={w.id}
										className="flex items-center gap-2.5 rounded-10 px-2.5 py-2 [&+&]:mt-0.5"
									>
										<Logo de="linear" pequeno />
										<div className="flex min-w-0 flex-1 flex-col">
											<span className="truncate text-label-sm">{w.nome}</span>
											<span className="truncate text-paragraph-xs text-text-sub-600">
												No Milagre, mas o Decidas não lê
											</span>
										</div>
										<Botao
											variante="contorno"
											tamanho="xs"
											disabled={ocupado}
											aria-label={`Ler issues de ${w.nome}`}
											onClick={() =>
												noMilagre(
													{ tipo: "ler_workspace", id: w.id },
													{
														titulo: `Lendo ${w.nome}`,
														descricao:
															"As issues suas que ainda não começaram vão pro Foco.",
													},
												)
											}
										>
											Ler issues
										</Botao>
									</div>
								))}
								{!linear?.contas.length && !vm.milagre.disponiveis.length && (
									<span className="px-2.5 py-2 text-paragraph-xs text-text-sub-600">
										{vm.milagre.conferindo
											? "Procurando seus workspaces do Linear…"
											: "Nenhum workspace do Linear encontrado."}
									</span>
								)}
							</div>
						)}
					</Secao>

					<Secao titulo="Avisos">
						<Linha>
							<Logo de="bot" />
							<div className="flex min-w-0 flex-1 flex-col gap-1">
								<div className="flex flex-wrap items-center gap-2">
									<span className="text-label-md">Bot no Telegram</span>
									{vm.noMac && (
										<StatusBadge
											estado={vm.bot.configurado ? "ok" : "nao_conectado"}
										/>
									)}
								</div>
								<Meta
									partes={[
										"Resumos às 9h, 13h e 17h30 nos dias úteis",
										"Alertas de VIP e prazo na hora",
									]}
								/>
							</div>
							{vm.noMac && (
								<Botao
									variante="contorno"
									tamanho="xs"
									disabled={ocupado || !vm.bot.configurado}
									onClick={testar}
								>
									Mandar teste
								</Botao>
							)}
						</Linha>
					</Secao>

					<p className="m-0 flex items-start gap-2 px-1 text-paragraph-sm text-text-sub-600">
						<Icone
							icon={InformationCircleIcon}
							size={16}
							className="mt-0.5 shrink-0 text-text-soft-400"
						/>
						{vm.noMac
							? "Tokens e sessões ficam só no Keychain deste Mac. Remover um workspace apaga os tokens dele; as Pendências que já existem continuam."
							: "Tokens e sessões ficam só no seu Mac. Pra conectar, reconectar ou remover uma conta, abra a Central nele: http://localhost:3000."}
					</p>
					{!central.demonstracao && (
						<Botao
							variante="contorno"
							className="self-center md:hidden"
							onClick={irProLogin}
						>
							Sair da conta
						</Botao>
					)}
				</div>
			</main>
			<PainelSlack
				painel={painel}
				onFechar={() => setPainel(null)}
				onConectado={async (nome, reconectou) => {
					setPainel(null);
					setSlackAberto(true);
					avisar({
						titulo: reconectou ? `${nome} reconectado` : `${nome} conectado`,
						descricao: reconectou
							? "Buscando o que chegou enquanto estava fora."
							: "Lendo os últimos 14 dias. As Pendências aparecem no Foco em alguns minutos.",
					});
					await router.invalidate();
				}}
			/>
			<Notificacao aviso={aviso} fechar={() => setAviso(null)} />
		</div>
	);
}

function Secao({
	titulo,
	children,
}: {
	titulo: string;
	children: React.ReactNode;
}) {
	return (
		<section className="flex flex-col gap-3">
			<h2 className="m-0 px-1 text-subheading-xs uppercase text-text-soft-400">
				{titulo}
			</h2>
			<div className="flex flex-col rounded-2xl bg-bg-white-0 shadow-regular-xs ring-1 ring-inset ring-stroke-soft-200">
				{children}
			</div>
		</section>
	);
}

function Linha({ children }: { children: React.ReactNode }) {
	return (
		<div className="flex min-h-[72px] items-center gap-3 px-4 py-3.5 [&+*]:shadow-[inset_0_1px_0_var(--color-stroke-soft-200)]">
			{children}
		</div>
	);
}

function Logo({ de, pequeno }: { de: Marca; pequeno?: boolean }) {
	const { icone, cor } = LOGO[de];
	return (
		<span
			className={cn(
				"flex shrink-0 items-center justify-center text-static-white",
				pequeno ? "size-7 rounded-lg" : "size-10 rounded-10",
				cor,
			)}
		>
			<Icone icon={icone} size={pequeno ? 16 : 22} />
		</span>
	);
}

const BADGE: Record<
	Estado,
	{ cor: "sucesso" | "erro" | "neutro" | "informacao"; texto: string }
> = {
	ok: { cor: "sucesso", texto: "Conectado" },
	erro: { cor: "erro", texto: "Com problema" },
	pausado: { cor: "neutro", texto: "Pausado" },
	sincronizando: { cor: "informacao", texto: "Sincronizando" },
	conectando: { cor: "informacao", texto: "Conectando" },
	nao_conectado: { cor: "neutro", texto: "Não conectado" },
};

function StatusBadge({ estado, texto }: { estado: Estado; texto?: string }) {
	const b = BADGE[estado];
	const vivo = estado === "sincronizando" || estado === "conectando";
	return (
		<Badge cor={b.cor}>
			<span
				className={cn(
					"size-1.5 rounded-full bg-current",
					vivo && "animate-pulse motion-reduce:animate-none",
				)}
			/>
			{texto ?? b.texto}
		</Badge>
	);
}

function Meta({ partes, erro }: { partes: string[]; erro?: boolean }) {
	const cor = erro ? "text-error-dark" : "text-text-sub-600";
	return (
		<>
			<span className={cn("text-paragraph-xs md:hidden", cor)}>
				{partes.join(" · ")}
			</span>
			<div
				className={cn(
					"flex min-w-0 items-center gap-1.5 text-paragraph-xs max-md:hidden",
					cor,
				)}
			>
				{partes.map((p, i) => (
					<span key={p} className="flex min-w-0 items-center gap-1.5">
						{i > 0 && <span className="text-bg-sub-300">·</span>}
						<span
							className={cn(
								"whitespace-nowrap",
								i === partes.length - 1 && "truncate",
							)}
						>
							{p}
						</span>
					</span>
				))}
			</div>
		</>
	);
}

function textoSync(estado: Estado, em: string | null, agora: Date) {
	if (estado === "sincronizando") return "lendo agora…";
	if (estado === "conectando") return "conectando…";
	if (estado === "pausado") return "pausado";
	if (!em) return "ainda não leu";
	const quando = haQuanto(em, agora);
	return estado === "erro"
		? `última leitura ${quando}`
		: quando === "agora"
			? "sincronizado agora"
			: `sincronizado ${quando}`;
}

function BotaoSincronizar({
	estado,
	ocupado,
	onClick,
}: {
	estado: Estado;
	ocupado: boolean;
	onClick: () => void;
}) {
	const girando = estado === "sincronizando";
	return (
		<Botao
			variante="fantasma"
			tamanho="icone"
			title="Sincronizar agora"
			aria-label="Sincronizar agora"
			disabled={ocupado || girando || estado === "pausado"}
			onClick={onClick}
		>
			<Icone
				icon={girando ? Loading03Icon : RefreshIcon}
				size={18}
				className={cn(girando && "animate-spin motion-reduce:animate-none")}
			/>
		</Botao>
	);
}

const ITEM_MENU =
	"flex cursor-pointer items-center gap-2 rounded-lg p-2 text-paragraph-sm text-text-sub-600 outline-none transition-colors duration-200 data-[highlighted]:bg-bg-weak-50 data-[highlighted]:text-text-strong-950";
const CONTEUDO_MENU =
	"z-40 flex w-[236px] origin-[var(--radix-dropdown-menu-content-transform-origin)] animate-surgir flex-col gap-1 rounded-2xl bg-bg-white-0 p-2 shadow-regular-md ring-1 ring-inset ring-stroke-soft-200";

function MenuMais({
	ocupado,
	children,
}: {
	ocupado: boolean;
	children: React.ReactNode;
}) {
	return (
		<Menu.Root modal={false}>
			<Menu.Trigger asChild>
				<Botao
					variante="fantasma"
					tamanho="icone"
					aria-label="Mais opções"
					disabled={ocupado}
				>
					<Icone icon={MoreHorizontalIcon} size={18} />
				</Botao>
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Content align="end" sideOffset={6} className={CONTEUDO_MENU}>
					{children}
				</Menu.Content>
			</Menu.Portal>
		</Menu.Root>
	);
}

function ItemPausar({
	pausado,
	onPausar,
}: {
	pausado: boolean;
	onPausar: (pausado: boolean) => void;
}) {
	return (
		<Menu.Item onSelect={() => onPausar(!pausado)} className={ITEM_MENU}>
			<Icone icon={pausado ? PlayIcon : PauseIcon} size={18} />
			{pausado ? "Retomar leitura" : "Pausar leitura"}
		</Menu.Item>
	);
}

function LinhaFonte({
	c,
	agora,
	ocupado,
	onSincronizar,
	onPausar,
	onCopiarLogin,
}: {
	c: ConectorVM;
	agora: Date;
	ocupado: boolean;
	onSincronizar: () => void;
	onPausar: (pausado: boolean) => void;
	onCopiarLogin: () => void;
}) {
	const estado = estadoFonte(c);
	const nome = nomeFonte(c.fonte);
	return (
		<Linha>
			<Logo de={c.fonte} />
			<div className="flex min-w-0 flex-1 flex-col gap-1">
				<div className="flex flex-wrap items-center gap-2">
					<span className="text-label-md">{nome}</span>
					<StatusBadge estado={estado} />
				</div>
				{estado === "nao_conectado" ? (
					<Meta partes={["Conecte pelo Terminal: copie o comando ao lado"]} />
				) : estado === "erro" && c.erro ? (
					<span
						className="truncate text-paragraph-xs text-error-dark"
						title={c.erro}
					>
						{c.erro}
					</span>
				) : (
					<Meta
						partes={[
							c.conta ?? "Sua conta",
							MODO[c.fonte],
							textoSync(estado, c.sincronizadoEm, agora),
						]}
					/>
				)}
			</div>
			{estado !== "nao_conectado" && (
				<span className="w-[170px] shrink-0 text-right text-paragraph-sm text-text-sub-600 max-md:hidden">
					{pendencias(c.pendencias7d)}
				</span>
			)}
			<div className="flex min-w-[68px] shrink-0 items-center justify-end gap-1 max-md:min-w-0">
				{estado === "nao_conectado" ? (
					<Botao variante="contorno" tamanho="xs" onClick={onCopiarLogin}>
						<Icone icon={Copy01Icon} size={16} />
						Copiar comando
					</Botao>
				) : (
					<>
						<BotaoSincronizar
							estado={estado}
							ocupado={ocupado}
							onClick={onSincronizar}
						/>
						<MenuMais ocupado={ocupado}>
							<ItemPausar pausado={c.pausado} onPausar={onPausar} />
							<Menu.Item onSelect={onCopiarLogin} className={ITEM_MENU}>
								<Icone icon={Key01Icon} size={18} />
								Copiar comando de login
							</Menu.Item>
						</MenuMais>
					</>
				)}
			</div>
		</Linha>
	);
}

function LinhaSlack({
	c,
	aberto,
	onAbrir,
	children,
}: {
	c: ConectorVM;
	aberto: boolean;
	onAbrir: () => void;
	children: React.ReactNode;
}) {
	const n = c.contas.length;
	const comErro = c.contas.filter((x) => x.erro).length;
	const conectando = c.contas.some((x) => estadoConta(x) === "conectando");
	const badge =
		n === 0 ? (
			<StatusBadge estado="nao_conectado" />
		) : comErro === n ? (
			<StatusBadge estado="erro" texto="Desconectado" />
		) : comErro ? (
			<StatusBadge estado="erro" texto={`${comErro} com problema`} />
		) : conectando ? (
			<StatusBadge estado="conectando" />
		) : (
			<StatusBadge estado="ok" />
		);
	return (
		<>
			<Linha>
				<Logo de="slack" />
				<div className="flex min-w-0 flex-1 flex-col gap-1">
					<div className="flex flex-wrap items-center gap-2">
						<span className="text-label-md">Slack</span>
						{badge}
					</div>
					<Meta
						partes={
							n
								? [
										`${n} ${n === 1 ? "workspace" : "workspaces"}`,
										MODO.slack,
										"DMs, menções e suas threads",
									]
								: ["Conecte um workspace pra começar"]
						}
					/>
				</div>
				<span className="w-[170px] shrink-0 text-right text-paragraph-sm text-text-sub-600 max-md:hidden">
					{n > 0 && pendencias(c.pendencias7d)}
				</span>
				<div className="flex min-w-[68px] shrink-0 items-center justify-end gap-1 max-md:min-w-0">
					<Botao
						variante="fantasma"
						tamanho="icone"
						aria-expanded={aberto}
						aria-label={aberto ? "Esconder workspaces" : "Mostrar workspaces"}
						onClick={onAbrir}
					>
						<Icone
							icon={ArrowDown01Icon}
							size={18}
							className={cn(
								"transition-transform duration-200 ease-out",
								aberto && "rotate-180",
							)}
						/>
					</Botao>
				</div>
			</Linha>
			{aberto && (
				<div className="flex animate-entrar flex-col pb-3 pl-[68px] pr-4 max-md:px-2">
					{children}
				</div>
			)}
		</>
	);
}

function LinhaMilagre({
	m,
	ocupado,
	onMudar,
}: {
	m: MilagreVM;
	ocupado: boolean;
	onMudar: (ligado: boolean) => void;
}) {
	return (
		<Linha>
			<Logo de="milagre" />
			<div className="flex min-w-0 flex-1 flex-col gap-1">
				<div className="flex flex-wrap items-center gap-2">
					<span id="usar-milagre" className="text-label-md">
						Usar o Milagre
					</span>
					{m.ligado && (
						<StatusBadge
							estado={m.erro ? "erro" : m.conferindo ? "conectando" : "ok"}
						/>
					)}
				</div>
				{m.ligado && m.erro ? (
					<span className="text-paragraph-xs text-error-dark">{m.erro}.</span>
				) : (
					<span className="text-paragraph-xs text-text-sub-600">
						Lê suas issues do Linear e abre Chats a partir das Pendências. Só
						funciona com o Milagre aberto no Mac.
					</span>
				)}
			</div>
			<Chave
				aria-labelledby="usar-milagre"
				ligada={m.ligado}
				disabled={ocupado}
				onMudar={onMudar}
			/>
		</Linha>
	);
}

function LinhaConta({
	fonte,
	c,
	agora,
	ocupado,
	noMac,
	onSincronizar,
	onPausar,
	onRemover,
	onReconectar,
}: {
	fonte: "slack" | "linear";
	c: ContaConectorVM;
	agora: Date;
	ocupado: boolean;
	/** Tokens só mudam no Mac: fora dele, some reconectar e remover. */
	noMac: boolean;
	onSincronizar: () => void;
	onPausar: (pausado: boolean) => void;
	onRemover: () => void;
	/** O login do Linear é do Milagre: aqui não há o que reconectar. */
	onReconectar?: () => void;
}) {
	const estado = estadoConta(c);
	const podeRemover = noMac || fonte === "linear";
	const [confirmar, setConfirmar] = useState(false);
	return (
		<div
			className={cn(
				"flex items-center gap-2.5 rounded-10 px-2.5 py-2 transition-colors [&+&]:mt-0.5",
				estado === "erro" ? "bg-error-lighter" : "hover:bg-bg-weak-50",
			)}
		>
			<Logo de={fonte} pequeno />
			<div className="flex min-w-0 flex-1 flex-col">
				<span className="flex items-center gap-2">
					<span className="truncate text-label-sm">{c.nome}</span>
					{estado === "pausado" && <StatusBadge estado="pausado" />}
					{estado === "conectando" && <StatusBadge estado="conectando" />}
				</span>
				{estado === "erro" ? (
					<span className="truncate text-paragraph-xs text-error-dark">
						{c.erro}
					</span>
				) : (
					<span className="truncate text-paragraph-xs text-text-sub-600">
						{[
							c.detalhe && `${c.detalhe}.slack.com`,
							fonte === "slack" && estado === "ok" && c.sincronizadaEm
								? `em tempo real, conferido ${haQuanto(c.sincronizadaEm, agora)}`
								: textoSync(estado, c.sincronizadaEm, agora),
						]
							.filter(Boolean)
							.join(" · ")}
					</span>
				)}
			</div>
			<span className="w-[120px] shrink-0 text-right text-paragraph-xs text-text-sub-600 max-md:hidden">
				{c.pendencias7d} em 7 dias
			</span>
			<div className="flex min-w-[68px] shrink-0 items-center justify-end gap-1 max-md:min-w-0">
				{estado === "erro" && onReconectar && !noMac ? null : estado ===
						"erro" && onReconectar ? (
					<Botao
						tamanho="xs"
						className="bg-error-base hover:bg-error-dark"
						disabled={ocupado}
						onClick={onReconectar}
					>
						Reconectar
					</Botao>
				) : (
					<BotaoSincronizar
						estado={estado}
						ocupado={ocupado || estado === "conectando"}
						onClick={onSincronizar}
					/>
				)}
				{(podeRemover || estado !== "erro") && (
					<Menu.Root
						modal={false}
						onOpenChange={(a) => !a && setConfirmar(false)}
					>
						<Menu.Trigger asChild>
							<Botao
								variante="fantasma"
								tamanho="icone"
								aria-label={`Mais opções de ${c.nome}`}
								disabled={ocupado}
							>
								<Icone icon={MoreHorizontalIcon} size={18} />
							</Botao>
						</Menu.Trigger>
						<Menu.Portal>
							<Menu.Content
								align="end"
								sideOffset={6}
								className={CONTEUDO_MENU}
							>
								{estado !== "erro" && (
									<ItemPausar pausado={c.pausada} onPausar={onPausar} />
								)}
								{podeRemover && (
									<>
										{onReconectar && (
											<Menu.Item onSelect={onReconectar} className={ITEM_MENU}>
												<Icone icon={Key01Icon} size={18} />
												Trocar tokens
											</Menu.Item>
										)}
										<Menu.Item
											onSelect={(e) => {
												// 1º clique pede confirmação; o 2º remove.
												if (!confirmar) {
													e.preventDefault();
													setConfirmar(true);
												} else onRemover();
											}}
											className={cn(
												ITEM_MENU,
												"text-error-base data-[highlighted]:text-error-base",
												confirmar &&
													"bg-error-lighter data-[highlighted]:bg-error-lighter",
											)}
										>
											<Icone icon={Delete02Icon} size={18} />
											{confirmar
												? "Clique de novo pra remover"
												: "Remover workspace"}
										</Menu.Item>
									</>
								)}
							</Menu.Content>
						</Menu.Portal>
					</Menu.Root>
				)}
			</div>
		</div>
	);
}

/** Painel lateral: conecta um workspace novo ou troca os tokens de um. */
function PainelSlack({
	painel,
	onFechar,
	onConectado,
}: {
	painel: "novo" | ContaConectorVM | null;
	onFechar: () => void;
	onConectado: (nome: string, reconectou: boolean) => void;
}) {
	const reconectar = painel && painel !== "novo" ? painel : null;
	const [app, setApp] = useState("");
	const [usuario, setUsuario] = useState("");
	const [criou, setCriou] = useState(false);
	const [enviando, setEnviando] = useState(false);
	const [erro, setErro] = useState<string | null>(null);

	// Tokens não ficam no estado depois de fechar.
	useEffect(() => {
		if (painel) return;
		setApp("");
		setUsuario("");
		setCriou(false);
		setErro(null);
	}, [painel]);

	const okApp = app.trim().startsWith("xapp-");
	const okUsuario = usuario.trim().startsWith("xoxp-");

	async function conectar(e: React.FormEvent) {
		e.preventDefault();
		setEnviando(true);
		setErro(null);
		try {
			const r = await conectarSlack({
				data: { app: app.trim(), usuario: usuario.trim() },
			});
			if (r.ok) onConectado(r.nome, !!reconectar);
			else setErro(r.erro);
		} catch (e) {
			setErro(mensagemDe(e));
		} finally {
			setEnviando(false);
		}
	}

	async function copiarManifest() {
		await navigator.clipboard.writeText(
			JSON.stringify(manifestSlack(), null, 2),
		);
		setCriou(true);
	}

	return (
		<Dialog.Root open={!!painel} onOpenChange={(a) => !a && onFechar()}>
			<Dialog.Portal>
				<Dialog.Overlay className="fixed inset-0 z-40 bg-[#0e121b33]" />
				<Dialog.Content
					aria-describedby={undefined}
					onOpenAutoFocus={(e) => {
						// Reconectar: direto pro campo. Novo: o 1º passo é abrir o Slack.
						if (!reconectar) return;
						e.preventDefault();
						document.getElementById("token-app")?.focus();
					}}
					className="fixed bottom-3 right-3 top-3 z-50 flex w-[440px] max-w-[calc(100vw-24px)] animate-entrar flex-col rounded-20 bg-bg-white-0 shadow-regular-md ring-1 ring-inset ring-stroke-soft-200 outline-none"
				>
					<form onSubmit={conectar} className="flex h-full flex-col">
						<div className="flex items-center gap-3 p-5 shadow-[inset_0_-1px_0_var(--color-stroke-soft-200)]">
							<Logo de="slack" />
							<div className="flex min-w-0 flex-1 flex-col">
								<Dialog.Title className="m-0 text-label-md">
									{reconectar
										? `Trocar tokens de ${reconectar.nome}`
										: "Conectar workspace do Slack"}
								</Dialog.Title>
								<span className="text-paragraph-xs text-text-sub-600">
									Um app interno seu, só nesse workspace
								</span>
							</div>
							<Dialog.Close asChild>
								<Botao variante="fantasma" tamanho="icone" aria-label="Fechar">
									<Icone icon={Cancel01Icon} size={18} />
								</Botao>
							</Dialog.Close>
						</div>

						<div className="flex flex-1 flex-col gap-5 overflow-auto p-5">
							{reconectar?.erro && (
								<div className="flex items-start gap-3 rounded-xl bg-error-lighter p-3 text-paragraph-sm text-error-dark">
									<Icone
										icon={Alert02Icon}
										className="shrink-0 text-error-base"
									/>
									{reconectar.erro}. Gere tokens novos no mesmo app e cole
									abaixo.
								</div>
							)}
							{!reconectar && (
								<Passo
									n={1}
									feito={criou}
									titulo="Crie o app a partir do manifest"
								>
									<span className="text-paragraph-xs text-text-sub-600">
										Abre o Slack já com as permissões certas. Escolha o
										workspace e confirme.
									</span>
									<div className="flex gap-2">
										<a
											href={LINK_CRIAR_APP}
											target="_blank"
											rel="noreferrer"
											onClick={() => setCriou(true)}
											className="inline-flex h-8 items-center gap-2 rounded-lg bg-bg-white-0 px-2.5 text-label-sm text-text-sub-600 shadow-regular-xs ring-1 ring-inset ring-stroke-soft-200 outline-none transition-colors hover:bg-bg-weak-50 hover:text-text-strong-950 focus-visible:shadow-button-important-focus"
										>
											<Icone icon={LinkSquare02Icon} size={16} />
											Abrir no Slack
										</a>
										<Botao
											variante="fantasma"
											tamanho="xs"
											onClick={copiarManifest}
										>
											<Icone icon={Copy01Icon} size={16} />
											Copiar manifest
										</Botao>
									</div>
								</Passo>
							)}
							<Passo
								n={reconectar ? 1 : 2}
								feito={okApp}
								titulo="Token do app (xapp-…)"
							>
								<span className="text-paragraph-xs text-text-sub-600">
									Basic Information › App-Level Tokens › Generate, com o escopo{" "}
									<b className="font-medium">connections:write</b>.
								</span>
								<CampoToken
									id="token-app"
									valor={app}
									onChange={setApp}
									prefixo="xapp-"
									dica="Permite receber mensagens em tempo real"
								/>
							</Passo>
							<Passo
								n={reconectar ? 2 : 3}
								feito={okUsuario}
								titulo="Token do usuário (xoxp-…)"
							>
								<span className="text-paragraph-xs text-text-sub-600">
									Install App › Install to Workspace › User OAuth Token.
								</span>
								<CampoToken
									id="token-usuario"
									valor={usuario}
									onChange={setUsuario}
									prefixo="xoxp-"
									dica="Lê e responde como você"
								/>
							</Passo>
							{erro && (
								<div
									role="alert"
									className="flex items-start gap-3 rounded-xl bg-error-lighter p-3 text-paragraph-sm text-error-dark"
								>
									<Icone
										icon={Alert02Icon}
										className="shrink-0 text-error-base"
									/>
									{erro}
								</div>
							)}
							<p className="m-0 flex items-start gap-2 text-paragraph-xs text-text-sub-600">
								<Icone
									icon={Key01Icon}
									size={16}
									className="shrink-0 text-text-soft-400"
								/>
								Os tokens vão direto pro Keychain deste Mac. Não passam pelo
								Supabase nem aparecem em log.
							</p>
						</div>

						<div className="flex gap-3 px-5 py-4 shadow-[inset_0_1px_0_var(--color-stroke-soft-200)]">
							<Dialog.Close asChild>
								<Botao variante="contorno" tamanho="sm" className="flex-1">
									Cancelar
								</Botao>
							</Dialog.Close>
							<Botao
								type="submit"
								tamanho="sm"
								className="flex-1"
								disabled={!okApp || !okUsuario || enviando}
							>
								{enviando && (
									<Icone
										icon={Loading03Icon}
										size={18}
										className="animate-spin motion-reduce:animate-none"
									/>
								)}
								{enviando
									? "Verificando…"
									: reconectar
										? "Trocar tokens"
										: "Conectar"}
							</Botao>
						</div>
					</form>
				</Dialog.Content>
			</Dialog.Portal>
		</Dialog.Root>
	);
}

function Passo({
	n,
	feito,
	titulo,
	children,
}: {
	n: number;
	feito: boolean;
	titulo: string;
	children: React.ReactNode;
}) {
	return (
		<div className="flex gap-3">
			<span
				className={cn(
					"flex size-6 shrink-0 items-center justify-center rounded-full text-label-xs",
					feito
						? "bg-success-base text-static-white"
						: "bg-bg-weak-50 text-text-sub-600 ring-1 ring-inset ring-stroke-soft-200",
				)}
			>
				{feito ? "✓" : n}
			</span>
			<div className="flex min-w-0 flex-1 flex-col gap-2">
				<span className="text-label-sm">{titulo}</span>
				{children}
			</div>
		</div>
	);
}

function CampoToken({
	id,
	valor,
	onChange,
	prefixo,
	dica,
}: {
	id: string;
	valor: string;
	onChange: (v: string) => void;
	prefixo: string;
	dica: string;
}) {
	const errado = valor.trim() !== "" && !valor.trim().startsWith(prefixo);
	return (
		<div className="flex flex-col gap-1">
			<input
				id={id}
				type="password"
				autoComplete="off"
				spellCheck={false}
				placeholder={`${prefixo}…`}
				value={valor}
				onChange={(e) => onChange(e.target.value)}
				aria-invalid={errado}
				aria-describedby={`${id}-dica`}
				className={cn(
					"h-10 rounded-10 border-0 bg-bg-white-0 px-3 font-mono text-[13px] text-text-strong-950 shadow-regular-xs outline-none ring-1 ring-inset transition-shadow duration-200 placeholder:text-text-soft-400 focus:shadow-button-important-focus",
					errado
						? "ring-error-base"
						: "ring-stroke-soft-200 focus:ring-stroke-strong-950",
				)}
			/>
			<span
				id={`${id}-dica`}
				className={cn(
					"text-paragraph-xs",
					errado ? "text-error-base" : "text-text-soft-400",
				)}
			>
				{errado ? `Esse não começa com ${prefixo}` : dica}
			</span>
		</div>
	);
}

function mensagemDe(e: unknown): string {
	return e instanceof Error ? e.message : "Erro inesperado";
}
