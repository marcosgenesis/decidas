import type { TipoFonte } from "@decidas/core";
import {
	alvoDePessoas,
	type CandidatoVipVM,
	type ComandoPessoas,
	type ConversaSilenciadaVM,
	type PessoaVipVM,
} from "@decidas/core/central";
import {
	InformationCircleIcon,
	Mail01Icon,
	MessageMultiple01Icon,
	Notification01Icon,
	NotificationOff02Icon,
	Search01Icon,
	StarIcon,
	StarOffIcon,
} from "@hugeicons/core-free-icons";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
	type Aviso,
	duracaoDe,
	Notificacao,
} from "#/components/central/notificacao";
import { Trilho } from "#/components/central/trilho";
import { Avatar } from "#/components/ui/avatar";
import { Botao } from "#/components/ui/botao";
import { Icone } from "#/components/ui/icone";
import { cn } from "#/lib/cn";
import { COR_FONTE } from "#/lib/fonte";
import { haQuanto, nomeFonte } from "#/lib/formato";
import { sairDaConta, tocar } from "#/lib/registro-de-toques";
import { novoToque } from "#/lib/toques";
import { obterSessao } from "#/server/auth";
import {
	agirPessoas,
	carregarCentral,
	carregarPessoas,
} from "#/server/central";

export const Route = createFileRoute("/pessoas")({
	beforeLoad: async () => {
		const usuario = await obterSessao();
		if (!usuario) throw redirect({ to: "/entrar" });
		return { usuario };
	},
	loader: async () => {
		const [central, pessoas] = await Promise.all([
			carregarCentral(),
			carregarPessoas(),
		]);
		return { central, pessoas };
	},
	component: Pessoas,
});

type Aba = "vip" | "silenciadas";

const salvar = (cmd: ComandoPessoas) =>
	tocar(novoToque(), alvoDePessoas(cmd), (toque) =>
		agirPessoas({ data: { ...cmd, toque } }),
	);

function Pessoas() {
	const { central, pessoas } = Route.useLoaderData();
	const router = useRouter();
	const agora = new Date(central.agora);
	const [aba, setAba] = useState<Aba>("vip");
	const [ocupado, setOcupado] = useState(false);
	const [aviso, setAviso] = useState<Aviso | null>(null);
	const seq = useRef(0);

	const avisar = (a: Omit<Aviso, "id">) =>
		setAviso({ ...a, id: ++seq.current });
	useEffect(() => {
		if (!aviso) return;
		const t = setTimeout(() => setAviso(null), duracaoDe(aviso));
		return () => clearTimeout(t);
	}, [aviso]);

	/** Executa e oferece Desfazer com o comando inverso. */
	async function executar(
		cmd: ComandoPessoas,
		titulo: string,
		descricao: string | undefined,
		inverso: (pessoaId: string | null) => ComandoPessoas,
	) {
		setOcupado(true);
		try {
			const { pessoaId } = await salvar(cmd);
			avisar({
				titulo,
				descricao,
				desfazer: async () => {
					setAviso(null);
					try {
						await salvar(inverso(pessoaId));
						await router.invalidate();
					} catch (e) {
						avisar({
							titulo: "Não deu pra desfazer",
							descricao: mensagemDe(e),
							erro: true,
						});
					}
				},
			});
			await router.invalidate();
		} catch (e) {
			avisar({ titulo: "Não deu certo", descricao: mensagemDe(e), erro: true });
		} finally {
			setOcupado(false);
		}
	}

	const marcarVip = (c: CandidatoVipVM) =>
		executar(
			{
				tipo: "vip_contato",
				fonte: c.fonte,
				contatoId: c.contatoId,
				nome: c.nome,
			},
			`${c.nome} agora é VIP`,
			"Pendências dela vão pro topo e chegam como Alerta no Telegram.",
			(pessoaId) =>
				pessoaId
					? { tipo: "vip_pessoa", pessoaId, vip: false }
					: {
							tipo: "vip_contato",
							fonte: c.fonte,
							contatoId: c.contatoId,
							nome: c.nome,
							vip: false,
						},
		);
	const tirarVip = (p: PessoaVipVM) =>
		executar(
			{ tipo: "vip_pessoa", pessoaId: p.id, vip: false },
			`${p.nome} não é mais VIP`,
			undefined,
			() => ({ tipo: "vip_pessoa", pessoaId: p.id, vip: true }),
		);
	const reativar = (c: ConversaSilenciadaVM) => {
		const cmd = {
			tipo: "silenciar",
			fonte: c.fonte,
			conversaId: c.conversaId,
			nome: c.nome,
		} as const;
		return executar(
			{ ...cmd, ativo: false },
			`“${c.nome}” reativada`,
			"Mensagens novas voltam a passar pela triagem.",
			() => ({ ...cmd, ativo: true }),
		);
	};

	const ehVip = aba === "vip";

	return (
		<div className="flex h-dvh max-md:flex-col-reverse">
			<Trilho
				pagina="pessoas"
				naFila={central.fila.length}
				adiadas={central.adiadas}
				fontes={central.fontes}
				onSair={
					central.demonstracao
						? undefined
						: async () => {
								await sairDaConta();
								await router.navigate({ to: "/entrar" });
							}
				}
			/>
			<main className="flex min-h-0 min-w-0 flex-1 flex-col items-center overflow-auto px-6 pb-10 pt-7 max-md:px-3 max-md:pb-4 max-md:pt-[calc(1rem+env(safe-area-inset-top))]">
				<div className="flex w-full max-w-[720px] flex-col gap-5">
					<header className="px-1">
						<h1 className="m-0 text-title-h5">Pessoas e conversas</h1>
						<p className="m-0 mt-1 text-paragraph-sm text-text-sub-600">
							Quem passa na frente e o que o Decidas deve ignorar.
						</p>
					</header>

					<div className="flex items-center justify-between gap-3 max-md:flex-col max-md:items-stretch">
						<div
							role="tablist"
							aria-label="Listas"
							className="flex gap-1 rounded-10 bg-bg-weak-50 p-1 ring-1 ring-inset ring-stroke-soft-200"
						>
							<Aba
								ativa={ehVip}
								onClick={() => setAba("vip")}
								icone={StarIcon}
								rotulo="VIP"
								n={pessoas.vips.length}
							/>
							<Aba
								ativa={!ehVip}
								onClick={() => setAba("silenciadas")}
								icone={NotificationOff02Icon}
								rotulo="Silenciadas"
								n={pessoas.silenciadas.length}
							/>
						</div>
						{ehVip && (
							<BuscaCandidato
								candidatos={pessoas.candidatos}
								agora={agora}
								disabled={ocupado}
								onEscolher={marcarVip}
							/>
						)}
					</div>

					<p className="m-0 flex items-start gap-2 px-1 text-paragraph-sm text-text-sub-600">
						<Icone
							icon={InformationCircleIcon}
							size={16}
							className="mt-0.5 shrink-0 text-text-soft-400"
						/>
						{ehVip
							? "Pendências de VIP vão pro topo da fila e chegam na hora como Alerta no Telegram, mesmo sem prazo."
							: "Mensagens novas dessas conversas não viram Pendência. As Pendências que já existem continuam na fila."}
					</p>

					<div
						role="tabpanel"
						className="flex flex-col rounded-2xl bg-bg-white-0 shadow-regular-xs ring-1 ring-inset ring-stroke-soft-200"
					>
						{ehVip ? (
							pessoas.vips.length ? (
								pessoas.vips.map((p) => (
									<Linha key={p.id}>
										<Avatar nome={p.nome} />
										<div className="flex min-w-0 flex-1 flex-col gap-1">
											<span className="text-label-sm">{p.nome}</span>
											<div className="flex flex-wrap gap-1.5">
												{p.contatos.map((c) => (
													<Contato
														key={`${c.fonte}:${c.identificador}`}
														{...c}
													/>
												))}
											</div>
										</div>
										<span className="w-[170px] shrink-0 text-paragraph-sm text-text-sub-600 max-md:hidden">
											{p.abertas
												? `${p.abertas} ${p.abertas > 1 ? "Pendências abertas" : "Pendência aberta"}`
												: "Nada em aberto"}
										</span>
										<Botao
											variante="fantasma"
											tamanho="xs"
											disabled={ocupado}
											onClick={() => tirarVip(p)}
										>
											<Icone icon={StarOffIcon} size={18} />
											Tirar VIP
										</Botao>
									</Linha>
								))
							) : (
								<Vazio>
									Nenhum VIP ainda. Busque alguém acima ou use “⋯ › Marcar como
									VIP” numa Pendência.
								</Vazio>
							)
						) : pessoas.silenciadas.length ? (
							pessoas.silenciadas.map((c) => (
								<Linha key={`${c.fonte}:${c.conversaId}`}>
									<span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-bg-weak-50 text-text-sub-600 ring-1 ring-inset ring-stroke-soft-200">
										<Icone
											icon={
												c.fonte === "gmail" ? Mail01Icon : MessageMultiple01Icon
											}
											size={18}
										/>
									</span>
									<div className="flex min-w-0 flex-1 flex-col gap-1">
										<span className="truncate text-label-sm">{c.nome}</span>
										<span className="flex items-center gap-1 text-paragraph-xs text-text-sub-600">
											<PontoFonte fonte={c.fonte} />
											{nomeFonte(c.fonte)} · silenciada{" "}
											{haQuanto(c.desde, agora)}
										</span>
									</div>
									<Botao
										variante="contorno"
										tamanho="xs"
										disabled={ocupado}
										onClick={() => reativar(c)}
									>
										<Icone icon={Notification01Icon} size={18} />
										Reativar
									</Botao>
								</Linha>
							))
						) : (
							<Vazio>
								Nenhuma conversa silenciada. Use “⋯ › Silenciar esta conversa”
								numa Pendência.
							</Vazio>
						)}
					</div>
				</div>
			</main>
			<Notificacao aviso={aviso} fechar={() => setAviso(null)} />
		</div>
	);
}

function Aba({
	ativa,
	onClick,
	icone,
	rotulo,
	n,
}: {
	ativa: boolean;
	onClick: () => void;
	icone: typeof StarIcon;
	rotulo: string;
	n: number;
}) {
	return (
		<button
			type="button"
			role="tab"
			aria-selected={ativa}
			onClick={onClick}
			className={cn(
				"inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-label-sm max-md:h-10 max-md:flex-1 max-md:justify-center outline-none transition-[background-color,color,box-shadow] duration-200 ease-out focus-visible:shadow-button-important-focus",
				ativa
					? "bg-bg-white-0 text-text-strong-950 shadow-regular-xs ring-1 ring-inset ring-stroke-soft-200"
					: "text-text-sub-600 hover:text-text-strong-950",
			)}
		>
			<Icone icon={icone} size={16} />
			{rotulo}
			<span className="tabular-nums text-text-soft-400">{n}</span>
		</button>
	);
}

function Linha({ children }: { children: React.ReactNode }) {
	return (
		<div className="flex min-h-16 items-center gap-3 px-4 py-3 [&+&]:shadow-[inset_0_1px_0_var(--color-stroke-soft-200)]">
			{children}
		</div>
	);
}

function Vazio({ children }: { children: React.ReactNode }) {
	return (
		<p className="m-0 px-4 py-8 text-center text-paragraph-sm text-text-sub-600">
			{children}
		</p>
	);
}

function PontoFonte({ fonte }: { fonte: TipoFonte }) {
	return (
		<span
			className={cn(
				"inline-block size-1.5 shrink-0 rounded-full",
				COR_FONTE[fonte],
			)}
		/>
	);
}

function Contato({
	fonte,
	identificador,
}: {
	fonte: TipoFonte;
	identificador: string;
}) {
	return (
		<span
			title={nomeFonte(fonte)}
			className="inline-flex h-6 items-center gap-1.5 rounded-md bg-bg-white-0 px-2 text-label-xs text-text-sub-600 ring-1 ring-inset ring-stroke-soft-200"
		>
			<PontoFonte fonte={fonte} />
			{rotuloContato(fonte, identificador)}
		</span>
	);
}

/** Campo de busca com a lista de quem apareceu nas suas Pendências. */
function BuscaCandidato({
	candidatos,
	agora,
	disabled,
	onEscolher,
}: {
	candidatos: CandidatoVipVM[];
	agora: Date;
	disabled: boolean;
	onEscolher: (c: CandidatoVipVM) => void;
}) {
	const [q, setQ] = useState("");
	const [aberta, setAberta] = useState(false);
	const [destaque, setDestaque] = useState(0);
	const termo = q.trim().toLowerCase();
	const lista = candidatos
		.filter(
			(c) =>
				!termo ||
				c.nome.toLowerCase().includes(termo) ||
				c.contatoId.toLowerCase().includes(termo),
		)
		.slice(0, 6);

	const escolher = (c: CandidatoVipVM) => {
		setQ("");
		setAberta(false);
		onEscolher(c);
	};

	return (
		<div className="relative">
			<Icone
				icon={Search01Icon}
				size={18}
				className="pointer-events-none absolute left-2.5 top-[9px] text-text-soft-400 max-md:top-[13px]"
			/>
			<input
				type="text"
				role="combobox"
				aria-expanded={aberta}
				aria-controls="candidatos-vip"
				aria-label="Adicionar VIP"
				placeholder="Adicionar VIP: nome, @ ou e-mail"
				value={q}
				disabled={disabled}
				onFocus={() => setAberta(true)}
				onBlur={() => setAberta(false)}
				onChange={(e) => {
					setQ(e.target.value);
					setDestaque(0);
					setAberta(true);
				}}
				onKeyDown={(e) => {
					if (e.key === "ArrowDown") {
						e.preventDefault();
						setDestaque((d) => Math.min(d + 1, lista.length - 1));
					} else if (e.key === "ArrowUp") {
						e.preventDefault();
						setDestaque((d) => Math.max(d - 1, 0));
					} else if (e.key === "Enter" && lista[destaque]) {
						e.preventDefault();
						escolher(lista[destaque]);
					} else if (e.key === "Escape") {
						setAberta(false);
						e.currentTarget.blur();
					}
				}}
				className="h-9 w-[280px] rounded-lg max-md:h-11 max-md:w-full border-0 bg-bg-white-0 pl-9 pr-3 text-paragraph-sm text-text-strong-950 shadow-regular-xs outline-none ring-1 ring-inset ring-stroke-soft-200 transition-shadow duration-200 placeholder:text-text-soft-400 focus:shadow-button-important-focus focus:ring-stroke-strong-950"
			/>
			{aberta && (
				<div
					id="candidatos-vip"
					role="listbox"
					className="absolute right-0 top-[calc(100%+8px)] z-30 flex w-[320px] origin-top-right max-md:w-full animate-surgir flex-col gap-1 rounded-2xl bg-bg-white-0 p-2 shadow-regular-md ring-1 ring-inset ring-stroke-soft-200"
				>
					<span className="px-2 py-1 text-subheading-xs uppercase text-text-soft-400">
						Das suas Pendências
					</span>
					{lista.length ? (
						lista.map((c, i) => (
							<button
								key={`${c.fonte}:${c.contatoId}`}
								type="button"
								role="option"
								aria-selected={i === destaque}
								// mousedown: escolhe antes do blur fechar a lista.
								onMouseDown={(e) => {
									e.preventDefault();
									escolher(c);
								}}
								onMouseEnter={() => setDestaque(i)}
								className={cn(
									"flex w-full cursor-pointer items-center gap-2.5 rounded-lg p-2 text-left outline-none",
									i === destaque && "bg-bg-weak-50",
								)}
							>
								<Avatar nome={c.nome} />
								<span className="flex min-w-0 flex-1 flex-col">
									<span className="truncate text-paragraph-sm">{c.nome}</span>
									<span className="truncate text-paragraph-xs text-text-soft-400">
										{rotuloContato(c.fonte, c.contatoId)}
									</span>
								</span>
								<span className="flex shrink-0 items-center gap-1 text-paragraph-xs text-text-soft-400">
									<PontoFonte fonte={c.fonte} />
									{haQuanto(c.ultima, agora)}
								</span>
							</button>
						))
					) : (
						<span className="p-2 text-paragraph-sm text-text-sub-600">
							{candidatos.length
								? `Ninguém com “${q}” nas suas Pendências.`
								: "Ainda não tem ninguém nas suas Pendências."}
						</span>
					)}
				</div>
			)}
		</div>
	);
}

function mensagemDe(e: unknown): string {
	return e instanceof Error ? e.message : "Erro inesperado";
}

/** No Slack o identificador é equipe:usuário (ids internos): mostra só a Fonte. */
const rotuloContato = (fonte: TipoFonte, id: string) =>
	fonte === "slack" ? "Slack" : id;
