import {
	type AcaoHistoricoVM,
	NOME_RESULTADO,
	type ResultadoAcao,
	type RetratoVM,
	textoDaAcao,
} from "@decidas/core/central";
import {
	ArrowLeft01Icon,
	Cancel01Icon,
	Copy01Icon,
	HelpCircleIcon,
	HourglassIcon,
	LinkSquare02Icon,
	Search01Icon,
	Tick02Icon,
	Undo02Icon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import {
	createFileRoute,
	Link,
	redirect,
	useRouter,
} from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import {
	type Aviso,
	duracaoDe,
	Notificacao,
} from "#/components/central/notificacao";
import { Passos } from "#/components/central/passos";
import { Trilho } from "#/components/central/trilho";
import { Botao, botao } from "#/components/ui/botao";
import { Icone } from "#/components/ui/icone";
import { cn } from "#/lib/cn";
import { horaCurta, horaPerto, nomeFonte, rotuloDia } from "#/lib/formato";
import { sairDaConta } from "#/lib/registro-de-toques";
import { obterSessao } from "#/server/auth";
import { carregarCentral, carregarHistorico } from "#/server/central";

export const Route = createFileRoute("/historico")({
	validateSearch: z.object({
		/** Ação aberta. No celular, sem ela aparece só a lista. */
		acao: z.string().optional().catch(undefined),
	}),
	beforeLoad: async () => {
		const usuario = await obterSessao();
		if (!usuario) throw redirect({ to: "/entrar" });
		return { usuario };
	},
	loader: async () => {
		const [central, historico] = await Promise.all([
			carregarCentral(),
			carregarHistorico(),
		]);
		return { central, historico };
	},
	component: Historico,
});

const ATUALIZAR_MS = 20_000;
/** Enquanto uma resposta está saindo. */
const ATUALIZAR_RAPIDO_MS = 3_000;

const APARENCIA: Record<
	ResultadoAcao,
	{ icone: IconSvgElement; fundo: string; cor: string; letra: string }
> = (() => {
	const ok = {
		icone: Tick02Icon,
		fundo: "bg-success-lighter",
		cor: "text-success-base",
		letra: "text-success-dark",
	};
	const erro = {
		icone: Cancel01Icon,
		fundo: "bg-error-lighter",
		cor: "text-error-base",
		letra: "text-error-dark",
	};
	return {
		enviada: ok,
		salva: ok,
		recusada: erro,
		falhou: erro,
		nao_chegou: erro,
		incerta: {
			icone: HelpCircleIcon,
			fundo: "bg-warning-lighter",
			cor: "text-warning-base",
			letra: "text-warning-dark",
		},
		esperando: {
			icone: HourglassIcon,
			fundo: "bg-information-lighter",
			cor: "text-information-base",
			letra: "text-information-dark",
		},
		desfeita: {
			icone: Undo02Icon,
			fundo: "bg-faded-lighter",
			cor: "text-text-sub-600",
			letra: "text-text-sub-600",
		},
	};
})();

const semAcento = (t: string) =>
	t
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase();

const combina = (a: AcaoHistoricoVM, busca: string) =>
	semAcento(
		[
			a.codigo,
			a.alvo,
			a.pendencia,
			a.texto,
			a.rotulo,
			a.fonte && nomeFonte(a.fonte),
			NOME_RESULTADO[a.resultado],
		].join(" "),
	).includes(semAcento(busca.trim()));

function Historico() {
	const { central, historico } = Route.useLoaderData();
	const { acao: aberta } = Route.useSearch();
	const router = useRouter();
	const agora = new Date(historico.agora);
	const { acoes } = historico;
	const [soProblemas, setSoProblemas] = useState(false);
	const [busca, setBusca] = useState("");
	const [aviso, setAviso] = useState<Aviso | null>(null);
	const seq = useRef(0);

	const avisar = (a: Omit<Aviso, "id">) =>
		setAviso({ ...a, id: ++seq.current });
	useEffect(() => {
		if (!aviso) return;
		const t = setTimeout(() => setAviso(null), duracaoDe(aviso));
		return () => clearTimeout(t);
	}, [aviso]);

	const esperando = acoes.some((a) => a.resultado === "esperando");
	useEffect(() => {
		const atualizar = () => {
			if (!document.hidden) void router.invalidate();
		};
		const t = setInterval(
			atualizar,
			esperando ? ATUALIZAR_RAPIDO_MS : ATUALIZAR_MS,
		);
		document.addEventListener("visibilitychange", atualizar);
		return () => {
			clearInterval(t);
			document.removeEventListener("visibilitychange", atualizar);
		};
	}, [esperando, router]);

	const problemas = acoes.filter((a) => a.problema).length;
	const visiveis = acoes.filter(
		(a) => (!soProblemas || a.problema) && combina(a, busca),
	);
	const atual =
		acoes.find((a) => a.id === aberta) ?? visiveis[0] ?? acoes[0] ?? null;

	async function copiar(a: AcaoHistoricoVM) {
		try {
			await navigator.clipboard.writeText(textoDaAcao(a));
			avisar({ titulo: "Copiado", descricao: "É só colar na conversa." });
		} catch {
			avisar({
				titulo: "Não deu pra copiar",
				descricao: "Abra “Texto pro Claude” e copie de lá.",
				erro: true,
			});
		}
	}

	return (
		<div className="flex h-dvh max-md:flex-col-reverse">
			<Trilho
				pagina="historico"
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
			<section
				aria-label="Ações"
				className={cn(
					"flex w-[372px] shrink-0 flex-col bg-bg-white-0 shadow-[inset_-1px_0_0_var(--color-stroke-soft-200)] max-lg:w-[320px]",
					"max-md:min-h-0 max-md:w-auto max-md:flex-1 max-md:pt-[env(safe-area-inset-top)] max-md:shadow-none",
					aberta && "max-md:hidden",
				)}
			>
				<div className="flex flex-col gap-3.5 px-5 pb-3 pt-6 max-md:px-4 max-md:pt-4">
					<h1 className="m-0 text-title-h5">Histórico de ações</h1>
					<div className="flex gap-0.5 rounded-10 bg-bg-weak-50 p-1">
						<Filtro
							ativo={!soProblemas}
							onClick={() => setSoProblemas(false)}
							rotulo="Todas"
							n={acoes.length}
						/>
						<Filtro
							ativo={soProblemas}
							onClick={() => setSoProblemas(true)}
							rotulo="Com problema"
							n={problemas}
							alerta
						/>
					</div>
					<label className="flex h-9 items-center gap-2 rounded-10 px-2.5 text-text-sub-600 ring-1 ring-inset ring-stroke-soft-200 focus-within:ring-stroke-strong-950 max-md:h-11">
						<Icone icon={Search01Icon} size={18} />
						<input
							value={busca}
							onChange={(e) => setBusca(e.target.value)}
							placeholder="Pessoa, texto ou código"
							aria-label="Buscar no histórico"
							className="min-w-0 flex-1 bg-transparent text-paragraph-sm text-text-strong-950 outline-none placeholder:text-text-sub-600"
						/>
					</label>
				</div>
				<div className="flex-1 overflow-auto px-2 pb-6">
					{visiveis.map((a, i) => {
						const dia = rotuloDia(a.em, agora);
						const anterior = visiveis[i - 1];
						return (
							<div key={a.id}>
								{(!anterior || rotuloDia(anterior.em, agora) !== dia) && (
									<h2 className="m-0 px-3 pb-1.5 pt-3 text-label-xs text-text-sub-600">
										{dia}
									</h2>
								)}
								<ItemAcao a={a} ativo={a === atual} />
							</div>
						);
					})}
					{!visiveis.length && (
						<p className="m-0 px-6 py-12 text-center text-paragraph-sm text-text-sub-600">
							{acoes.length
								? "Nenhuma ação encontrada."
								: "O que você fizer no Foco ou no Bot aparece aqui."}
						</p>
					)}
				</div>
			</section>
			<main
				// Outra ação começa do topo.
				key={atual?.id}
				className={cn(
					"min-h-0 min-w-0 flex-1 overflow-auto px-7 pb-12 pt-6 max-md:px-3 max-md:pb-4 max-md:pt-[calc(0.75rem+env(safe-area-inset-top))]",
					!aberta && "max-md:hidden",
				)}
			>
				{atual && <Detalhe a={atual} onCopiar={() => copiar(atual)} />}
			</main>
			<Notificacao aviso={aviso} fechar={() => setAviso(null)} />
		</div>
	);
}

function Filtro({
	ativo,
	onClick,
	rotulo,
	n,
	alerta,
}: {
	ativo: boolean;
	onClick: () => void;
	rotulo: string;
	n: number;
	alerta?: boolean;
}) {
	return (
		<button
			type="button"
			aria-pressed={ativo}
			onClick={onClick}
			className={cn(
				"flex h-7.5 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-label-sm outline-none transition-[background-color,color] duration-200 focus-visible:shadow-button-important-focus max-md:h-10",
				ativo
					? "bg-bg-white-0 text-text-strong-950 shadow-regular-xs ring-1 ring-inset ring-stroke-soft-200"
					: "text-text-sub-600 hover:text-text-strong-950",
			)}
		>
			{rotulo}
			<span
				className={cn(
					"tabular-nums",
					alerta && n > 0 ? "text-error-dark" : "font-normal text-text-sub-600",
				)}
			>
				{n}
			</span>
		</button>
	);
}

function ItemAcao({ a, ativo }: { a: AcaoHistoricoVM; ativo: boolean }) {
	const v = APARENCIA[a.resultado];
	return (
		<Link
			to="/historico"
			search={{ acao: a.id }}
			// No computador, trocar de ação não enche o botão de voltar.
			replace={!matchMediaCelular()}
			aria-current={ativo ? "true" : undefined}
			className={cn(
				"flex gap-3 rounded-xl px-3 py-2.5 outline-none transition-colors duration-150 focus-visible:shadow-button-important-focus",
				ativo ? "md:bg-secondary-lighter" : "hover:bg-bg-weak-50",
			)}
		>
			<span
				className={cn(
					"mt-px flex size-6 shrink-0 items-center justify-center rounded-full",
					v.fundo,
					v.cor,
				)}
			>
				<Icone icon={v.icone} size={14} />
			</span>
			<span className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span className="flex items-baseline gap-2">
					<span className="flex-1 truncate text-label-sm">
						{a.rotulo} · {a.alvo}
					</span>
					<span className="text-paragraph-xs tabular-nums text-text-sub-600">
						{horaCurta(a.em)}
					</span>
				</span>
				{a.pendencia && (
					<span className="truncate text-paragraph-xs text-text-sub-600">
						{a.pendencia}
					</span>
				)}
				<span
					className={cn(
						"text-label-xs",
						v.fundo === "bg-success-lighter" ? "text-text-sub-600" : v.letra,
					)}
				>
					{NOME_RESULTADO[a.resultado]}
				</span>
			</span>
		</Link>
	);
}

const matchMediaCelular = () =>
	typeof window !== "undefined" &&
	window.matchMedia("(max-width: 767px)").matches;

function Detalhe({
	a,
	onCopiar,
}: {
	a: AcaoHistoricoVM;
	onCopiar: () => void;
}) {
	const [aba, setAba] = useState<"passos" | "texto">("passos");
	const [comVolta, setComVolta] = useState(true);
	const v = APARENCIA[a.resultado];
	const diferente = a.tela && a.banco && a.tela.versao !== a.banco.versao;
	return (
		<>
			<div className="mb-4 flex items-center gap-2 max-md:mb-3">
				<Link
					to="/historico"
					search={{}}
					aria-label="Voltar pra lista"
					className={botao({
						variante: "fantasma",
						tamanho: "icone",
						className: "size-10 md:hidden",
					})}
				>
					<Icone icon={ArrowLeft01Icon} />
				</Link>
				<span
					className={cn(
						"inline-flex h-5.5 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-label-xs",
						v.fundo,
						v.letra,
					)}
				>
					<Icone icon={v.icone} size={14} className={v.cor} />
					{NOME_RESULTADO[a.resultado]}
				</span>
				<span
					title="Código da ação"
					className="font-mono text-paragraph-xs text-text-sub-600 max-[359px]:hidden"
				>
					{a.codigo}
				</span>
				<span className="flex-1" />
				{a.link && a.fonte && (
					<a
						href={a.link}
						target="_blank"
						rel="noreferrer"
						className={botao({
							variante: "contorno",
							tamanho: "sm",
							className: "max-lg:hidden",
						})}
					>
						<Icone icon={LinkSquare02Icon} size={18} />
						Abrir no {nomeFonte(a.fonte)}
					</a>
				)}
				<Botao
					tamanho="sm"
					onClick={onCopiar}
					aria-label="Copiar pro Claude"
					className="max-md:h-10"
				>
					<Icone icon={Copy01Icon} size={18} />
					<span>
						Copiar<span className="max-md:hidden"> pro Claude</span>
					</span>
				</Botao>
			</div>

			<h2 className="m-0 text-balance text-title-h5">{a.veredito}</h2>
			<p className="m-0 mt-1.5 max-w-[640px] text-pretty text-paragraph-sm text-text-sub-600">
				{a.motivo}
			</p>
			<dl className="m-0 mt-3.5 flex flex-wrap gap-x-5 gap-y-1.5 text-paragraph-xs text-text-sub-600">
				{a.pendencia && <Fato nome="Pendência">{a.pendencia}</Fato>}
				<Fato nome={a.pendencia ? "De" : "Em"}>{a.alvo}</Fato>
				{a.origem ? (
					<Fato nome="Pelo">{a.origem}</Fato>
				) : (
					<Fato nome="Clique">de antes do histórico, sem os dados da tela</Fato>
				)}
				{a.versaoSite && (
					<Fato nome="Versão do site">
						<span className="font-mono">{a.versaoSite}</span>
					</Fato>
				)}
			</dl>
			{a.texto && (
				<p className="m-0 mt-3 max-w-[640px] whitespace-pre-wrap text-paragraph-sm [overflow-wrap:anywhere]">
					“{a.texto}”
				</p>
			)}
			{diferente && a.tela && a.banco && (
				<div className="mt-4 grid grid-cols-2 rounded-2xl bg-bg-white-0 shadow-regular-xs ring-1 ring-inset ring-stroke-soft-200">
					<Retrato
						titulo="Na sua tela"
						r={a.tela}
						quando="carregada"
						em={a.em}
					/>
					<Retrato
						titulo="No banco"
						r={a.banco}
						quando="mudou"
						em={a.em}
						outro
					/>
				</div>
			)}

			<div className="mb-3 mt-3.5 flex flex-wrap items-center gap-x-5 shadow-[inset_0_-1px_0_var(--color-stroke-soft-200)]">
				<div role="tablist" aria-label="Como ver" className="flex gap-5">
					<Aba ativa={aba === "passos"} onClick={() => setAba("passos")}>
						O que aconteceu
					</Aba>
					<Aba ativa={aba === "texto"} onClick={() => setAba("texto")}>
						Texto pro Claude
					</Aba>
				</div>
				{aba === "passos" && a.passos.some((p) => p.estado === "volta") && (
					<button
						type="button"
						role="switch"
						aria-checked={comVolta}
						onClick={() => setComVolta(!comVolta)}
						className="ml-auto flex h-10 cursor-pointer items-center gap-2 rounded-lg text-paragraph-xs text-text-sub-600 outline-none focus-visible:shadow-button-important-focus max-md:ml-0"
					>
						<span
							className={cn(
								"relative h-4 w-7 rounded-full transition-colors duration-200",
								comVolta ? "bg-primary-base" : "bg-bg-sub-300",
							)}
						>
							<span
								className={cn(
									"absolute left-0.5 top-0.5 size-3 rounded-full bg-static-white transition-transform duration-200 ease-out-strong",
									comVolta && "translate-x-3",
								)}
							/>
						</span>
						Mostrar o que houve em volta
					</button>
				)}
			</div>
			{aba === "passos" ? (
				<Passos a={a} comVolta={comVolta} />
			) : (
				<>
					<pre className="m-0 overflow-x-auto rounded-2xl bg-bg-strong-950 px-4.5 py-4 font-mono text-[12px]/[19px] text-bg-soft-200">
						{textoDaAcao(a)}
					</pre>
					<p className="m-0 mt-3 text-paragraph-xs text-text-sub-600 max-md:hidden">
						No terminal do Mac, o mesmo texto sai com{" "}
						<code className="rounded-md bg-bg-white-0 px-2 py-1 font-mono text-text-strong-950 ring-1 ring-inset ring-stroke-soft-200">
							pnpm acao {a.codigo}
						</code>
					</p>
				</>
			)}
		</>
	);
}

function Fato({ nome, children }: { nome: string; children: React.ReactNode }) {
	return (
		<div className="flex gap-1">
			<dt className="shrink-0">{nome}</dt>
			<dd className="m-0 font-medium text-text-strong-950">{children}</dd>
		</div>
	);
}

const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function Retrato({
	titulo,
	r,
	quando,
	em,
	outro,
}: {
	titulo: string;
	r: RetratoVM;
	quando: string;
	/** Hora da ação: a do retrato só mostra o dia se for outro. */
	em: string;
	outro?: boolean;
}) {
	return (
		<div
			className={cn(
				"flex flex-col gap-px px-4 py-2.5",
				outro && "shadow-[inset_1px_0_0_var(--color-stroke-soft-200)]",
			)}
		>
			<span className="text-paragraph-xs text-text-sub-600">{titulo}</span>
			<span className={cn("text-label-md", outro && "text-error-dark")}>
				{maiuscula(r.status)}
			</span>
			<span className="text-paragraph-xs text-text-sub-600">
				versão {r.versao}
				{r.em &&
					`, ${quando} às ${horaPerto(r.em, em).replace(/:\d\d\.\d+$/, "")}`}
			</span>
		</div>
	);
}

function Aba({
	ativa,
	onClick,
	children,
}: {
	ativa: boolean;
	onClick: () => void;
	children: React.ReactNode;
}) {
	return (
		<button
			type="button"
			role="tab"
			aria-selected={ativa}
			onClick={onClick}
			className={cn(
				"h-10 cursor-pointer text-label-sm outline-none focus-visible:text-primary-base",
				ativa
					? "text-text-strong-950 shadow-[inset_0_-2px_0_var(--color-primary-base)]"
					: "text-text-sub-600 hover:text-text-strong-950",
			)}
		>
			{children}
		</button>
	);
}
