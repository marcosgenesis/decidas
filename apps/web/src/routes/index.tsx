import {
	ATRASO_ENVIO_MS,
	alvoDaPreferencia,
	alvoDoComando,
	alvoDoMilagre,
	type CentralVM,
	type Comando,
	type PendenciaVM,
	type Preferencia,
} from "@decidas/core/central";
import {
	ArrowMoveDownRightIcon,
	CheckmarkCircle02Icon,
	HelpCircleIcon,
} from "@hugeicons/core-free-icons";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import {
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { CartaoPendencia } from "#/components/central/cartao-pendencia";
import { LinhaMilagre } from "#/components/central/linha-milagre";
import {
	type Aviso,
	duracaoDe,
	Notificacao,
} from "#/components/central/notificacao";
import { Trilho } from "#/components/central/trilho";
import { Badge } from "#/components/ui/badge";
import { Botao } from "#/components/ui/botao";
import { Icone } from "#/components/ui/icone";
import { Progresso } from "#/components/ui/progresso";
import { criarFilaOtimista, maisNova, projetar } from "#/lib/fila-otimista";
import { nomeFonte, primeiroNome, quandoResumo } from "#/lib/formato";
import { sairDaConta, tocar } from "#/lib/registro-de-toques";
import { novoToque } from "#/lib/toques";
import { obterSessao } from "#/server/auth";
import {
	agir,
	agirMilagre,
	carregarCentral,
	desfazer,
	preferir,
} from "#/server/central";

export const Route = createFileRoute("/")({
	beforeLoad: async () => {
		const usuario = await obterSessao();
		if (!usuario) throw redirect({ to: "/entrar" });
		return { usuario };
	},
	loader: () => carregarCentral(),
	component: Foco,
});

/** Avisos com Desfazer de Resposta ficam até a janela fechar (com folga). */
const DURACAO_RESPOSTA_MS = ATRASO_ENVIO_MS - 1_000;
/** Clique duplo não pode resolver também a próxima, que você nem viu. */
const INTERVALO_MINIMO_MS = 250;
/** Enquanto o Mac abre um Chat, a tela confere nesse ritmo. */
const ESPERA_CHAT_MS = 2_500;

const filaOtimista = criarFilaOtimista(() => carregarCentral());

function Foco() {
	const carregada = Route.useLoaderData();
	const router = useRouter();
	const local = useSyncExternalStore(
		filaOtimista.assinar,
		filaOtimista.ler,
		filaOtimista.lerServidor,
	);
	const central = maisNova(carregada, local.central);
	const agora = useMemo(() => new Date(central.agora), [central.agora]);
	const { fila, suspeitas, adiadas, resolvidasHoje } = useMemo(
		() => projetar(central, local.mudancas),
		[central, local.mudancas],
	);

	const [foco, setFoco] = useState<string>();
	const [escolha, setEscolha] = useState<Record<string, number>>({});
	const [edicao, setEdicao] = useState<Record<string, string>>({});
	const [menuAberto, setMenuAberto] = useState(false);
	const [ocupado, setOcupado] = useState(false);
	const [pedindoChat, setPedindoChat] = useState<string | null>(null);
	const [aviso, setAviso] = useState<Aviso | null>(null);
	const seqAviso = useRef(0);
	const ultimaAcao = useRef(0);

	// O cartão que você está vendo não troca sozinho quando a fila atualiza.
	const suspeita = suspeitas[0];
	const atual = fila.find((p) => p.id === foco) ?? fila[0];
	const proxima = fila.find((p) => p !== atual);
	const idAtual = atual?.id;
	useEffect(() => setFoco(idAtual), [idAtual]);

	// Erro não some por causa do aviso da ação seguinte.
	const avisar = (a: Omit<Aviso, "id">) => {
		const novo = { ...a, id: ++seqAviso.current };
		setAviso((x) => (x?.erro && !a.erro ? x : novo));
	};
	useEffect(() => {
		if (!aviso) return;
		const t = setTimeout(() => setAviso(null), duracaoDe(aviso));
		return () => clearTimeout(t);
	}, [aviso]);

	// Fechar a aba no meio do salvamento perderia a ação: o navegador avisa.
	useEffect(() => {
		const f = (e: BeforeUnloadEvent) => {
			if (filaOtimista.salvando()) e.preventDefault();
		};
		window.addEventListener("beforeunload", f);
		return () => window.removeEventListener("beforeunload", f);
	}, []);

	/** A tela muda na hora; salvar acontece por trás. */
	function executar(
		p: PendenciaVM,
		cmd: Comando,
		destino: "resolvida" | "adiada" | "fila",
		a: Pick<Aviso, "titulo" | "descricao" | "duracao" | "link">,
	) {
		const t = performance.now();
		if (t - ultimaAcao.current < INTERVALO_MINIMO_MS) return;
		ultimaAcao.current = t;
		setMenuAberto(false);

		const toque = novoToque(p, central.agora);
		const salvo = filaOtimista.aplicar({ p, destino }, () =>
			tocar(toque, alvoDoComando(cmd), (toque) =>
				agir({ data: { ...cmd, toque } }),
			),
		);
		salvo.catch((e) =>
			avisar({
				titulo: `Não salvou: ${p.titulo}`,
				descricao: `${comPonto(mensagemDe(e))} Ela voltou pra fila.`,
				erro: true,
			}),
		);
		const origem =
			cmd.tipo === "confirmar_resolucao" || cmd.tipo === "reabrir"
				? "suspeitas"
				: "fila";
		avisar({
			...a,
			desfazer: async () => {
				setAviso(null);
				if (origem === "fila") setFoco(p.id);
				const toque = novoToque();
				try {
					await filaOtimista.aplicar(
						{
							p,
							destino: origem,
							antes: destino === "fila" ? undefined : destino,
						},
						async () => {
							const { acaoId } = await salvo;
							return tocar(
								toque,
								{ tipo: "desfazer", pendenciaId: p.id, acaoId },
								(toque) => desfazer({ data: { acaoId, toque } }),
							);
						},
					);
				} catch (e) {
					avisar({
						titulo: "Não deu pra desfazer",
						descricao: mensagemDe(e),
						erro: true,
					});
				}
			},
		});
	}

	/** VIP e Silenciar não tiram o cartão da tela; o Desfazer inverte. */
	async function aplicarPreferencia(p: PendenciaVM, pref: Preferencia) {
		const salvar = (pref: Preferencia) =>
			tocar(novoToque(p, central.agora), alvoDaPreferencia(pref), (toque) =>
				preferir({ data: { ...pref, toque } }),
			);
		setOcupado(true);
		try {
			const { alvo } = await salvar(pref);
			const nome = pref.tipo === "vip" ? alvo : `“${alvo}”`;
			avisar({
				titulo:
					pref.tipo === "vip"
						? pref.ativo
							? `${nome} agora é VIP`
							: `${nome} não é mais VIP`
						: pref.ativo
							? `${nome} silenciada`
							: `${nome} reativada`,
				descricao:
					pref.tipo === "vip"
						? pref.ativo
							? "Pendências dela vão pro topo e chegam como Alerta no Telegram."
							: undefined
						: pref.ativo
							? "Mensagens novas dessa conversa não viram Pendência."
							: undefined,
				desfazer: async () => {
					setAviso(null);
					try {
						await salvar({ ...pref, ativo: !pref.ativo });
						await filaOtimista.atualizar();
					} catch (e) {
						avisar({
							titulo: "Não deu pra desfazer",
							descricao: mensagemDe(e),
							erro: true,
						});
					}
				},
			});
			await filaOtimista.atualizar();
		} catch (e) {
			avisar({ titulo: "Não deu certo", descricao: mensagemDe(e), erro: true });
		} finally {
			setOcupado(false);
		}
	}

	const esperandoChat = fila.some((p) => p.chat?.status === "abrindo");
	useEffect(() => {
		if (!esperandoChat) return;
		const t = setInterval(() => void filaOtimista.atualizar(), ESPERA_CHAT_MS);
		return () => clearInterval(t);
	}, [esperandoChat]);

	/** O Chat abre no Mac; a Pendência continua na fila. */
	async function abrirChat(p: PendenciaVM) {
		if (pedindoChat || p.chat?.status === "abrindo") return;
		setPedindoChat(p.id);
		const cmd = { tipo: "abrir_chat", pendenciaId: p.id } as const;
		try {
			await tocar(novoToque(p, central.agora), alvoDoMilagre(cmd), (toque) =>
				agirMilagre({ data: { ...cmd, toque } }),
			);
			await filaOtimista.atualizar();
		} catch (e) {
			avisar({
				titulo: "O Chat não abriu",
				descricao: mensagemDe(e),
				erro: true,
			});
		} finally {
			setPedindoChat(null);
		}
	}

	// Se o envio falhou, o que você tinha confirmado volta pronto pra reenviar.
	const naoSaiu = (p: PendenciaVM) =>
		escolha[p.id] === undefined ? p.falhaEnvio?.texto : undefined;
	const selecionadoDe = (p: PendenciaVM) =>
		escolha[p.id] ?? Math.max(0, p.rascunhos.indexOf(naoSaiu(p) ?? ""));
	const textoDe = (p: PendenciaVM) =>
		edicao[p.id] ?? (naoSaiu(p) || p.rascunhos[selecionadoDe(p)]) ?? "";

	const acoes = atual && {
		enviar: () => {
			const texto = textoDe(atual).trim();
			if (!texto) return;
			const fonte = nomeFonte(atual.fonte);
			executar(
				atual,
				{ tipo: "responder", pendenciaId: atual.id, texto },
				"resolvida",
				{
					titulo: `Resposta pra ${primeiroNome(atual.pessoa)} sai em 10 segundos`,
					// No Slack a resposta entra no thread, que não aparece solto no canal.
					descricao:
						atual.fonte === "slack" && atual.emGrupo && atual.canal
							? `No thread de ${atual.canal}: “${texto}”`
							: `${fonte}: “${texto}”`,
					duracao: DURACAO_RESPOSTA_MS,
					link: atual.link
						? { rotulo: `Abrir no ${fonte}`, href: atual.link }
						: undefined,
				},
			);
		},
		adiar: (ate: string, rotulo: string) =>
			executar(atual, { tipo: "adiar", pendenciaId: atual.id, ate }, "adiada", {
				titulo: `Adiada: ${rotulo.toLowerCase()}`,
				descricao: atual.titulo,
			}),
		feito: () =>
			executar(atual, { tipo: "feito", pendenciaId: atual.id }, "resolvida", {
				titulo: "Marcada como feita",
				descricao:
					atual.fonte === "linear"
						? `${atual.canal} continua como está no Linear.`
						: atual.titulo,
			}),
		descartar: () =>
			executar(
				atual,
				{ tipo: "descartar", pendenciaId: atual.id },
				"resolvida",
				{
					titulo: "Descartada",
					descricao: "Não era Pendência. Isso ajuda a calibrar a detecção.",
				},
			),
		chat: () => central.milagre && void abrirChat(atual),
		escolher: (i: number) => {
			setEscolha((s) => ({ ...s, [atual.id]: i }));
			setEdicao(({ [atual.id]: _, ...resto }) => resto);
		},
	};

	// Atalhos: o listener é registrado uma vez e lê o estado mais recente.
	const teclado = useRef({ acoes, atual, ocupado, menuAberto });
	teclado.current = { acoes, atual, ocupado, menuAberto };
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			const { acoes, atual, ocupado, menuAberto } = teclado.current;
			if (!acoes || !atual || ocupado || menuAberto) return;
			// Tecla segurada não sai resolvendo a fila inteira.
			if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
			const alvo = e.target as HTMLElement;
			if (
				/^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName) ||
				alvo.isContentEditable
			)
				return;
			const n = Number.parseInt(e.key, 10);
			const k = e.key.toLowerCase();
			if (n >= 1 && n <= atual.rascunhos.length) acoes.escolher(n - 1);
			else if (e.key === "Enter" && !/^(BUTTON|A)$/.test(alvo.tagName))
				acoes.enviar();
			else if (k === "a") setMenuAberto(true);
			else if (k === "f") acoes.feito();
			else if (k === "d") acoes.descartar();
			else if (k === "m") acoes.chat();
			else return;
			e.preventDefault();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, []);

	const resumo = `Resumo ${quandoResumo(central.proximoResumo, agora)}`;

	return (
		<div className="flex h-dvh max-md:flex-col-reverse">
			<Trilho
				estadoMascote={
					aviso?.erro
						? "blocked"
						: pedindoChat
							? "thinking"
							: ocupado
								? "working"
								: aviso
									? "done"
									: "idle"
				}
				naFila={fila.length}
				adiadas={adiadas}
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
				<div className="flex w-full max-w-[680px] flex-col gap-4">
					<LinhaProgresso
						feitas={resolvidasHoje}
						total={resolvidasHoje + fila.length}
						faltam={fila.length}
						resumo={resumo}
						central={central}
					/>

					{suspeita && (
						<AlertaSuspeita
							p={suspeita}
							ocupado={ocupado}
							onSim={() =>
								executar(
									suspeita,
									{ tipo: "confirmar_resolucao", pendenciaId: suspeita.id },
									"resolvida",
									{ titulo: "Resolvida", descricao: suspeita.titulo },
								)
							}
							onNao={() =>
								executar(
									suspeita,
									{ tipo: "reabrir", pendenciaId: suspeita.id },
									"fila",
									{
										titulo: "Continua aberta",
										descricao: "Voltou pra fila.",
									},
								)
							}
						/>
					)}

					{atual && acoes ? (
						<>
							<CartaoPendencia
								key={atual.id}
								p={atual}
								agora={agora}
								selecionado={selecionadoDe(atual)}
								texto={textoDe(atual)}
								opcoesAdiamento={central.opcoesAdiamento}
								menuAberto={menuAberto}
								ocupado={ocupado}
								milagre={
									central.milagre && (
										<LinhaMilagre
											chat={atual.chat}
											pedindo={pedindoChat === atual.id}
											ocupado={ocupado || pedindoChat !== null}
											onAbrir={acoes.chat}
										/>
									)
								}
								onMenu={setMenuAberto}
								onEscolher={acoes.escolher}
								onEditar={(t) => setEdicao((s) => ({ ...s, [atual.id]: t }))}
								onEnviar={acoes.enviar}
								onAdiar={acoes.adiar}
								onFeito={acoes.feito}
								onDescartar={acoes.descartar}
								onVip={(ativo) =>
									aplicarPreferencia(atual, {
										tipo: "vip",
										pendenciaId: atual.id,
										ativo,
									})
								}
								onSilenciar={(ativo) =>
									aplicarPreferencia(atual, {
										tipo: "silenciar",
										pendenciaId: atual.id,
										ativo,
									})
								}
							/>
							{proxima && (
								<p className="m-0 flex items-center gap-2 px-1 text-paragraph-sm text-text-sub-600">
									<Icone
										icon={ArrowMoveDownRightIcon}
										size={18}
										className="text-text-soft-400"
									/>
									<span className="truncate">
										Depois:{" "}
										<b className="font-medium text-text-strong-950">
											{proxima.titulo}
										</b>{" "}
										· {proxima.pessoa}
									</span>
								</p>
							)}
						</>
					) : (
						<div className="mt-30 flex max-md:px-4 animate-entrar flex-col items-center gap-3 text-center">
							<div className="flex size-14 items-center justify-center rounded-full bg-success-lighter text-success-base">
								<Icone icon={CheckmarkCircle02Icon} size={28} />
							</div>
							<span className="text-title-h5">Nada esperando por você.</span>
							<span className="text-paragraph-sm text-text-sub-600">
								Próximo {resumo}. Se chegar algo urgente, eu te aviso no
								Telegram.
							</span>
						</div>
					)}
				</div>
			</main>
			<Notificacao aviso={aviso} fechar={() => setAviso(null)} />
		</div>
	);
}

function LinhaProgresso({
	feitas,
	total,
	faltam,
	resumo,
	central,
}: {
	feitas: number;
	total: number;
	faltam: number;
	resumo: string;
	central: CentralVM;
}) {
	return (
		<div className="flex items-center gap-3 px-1">
			<span className="text-label-sm tabular-nums">
				{faltam ? `${feitas + 1} de ${total}` : "Tudo resolvido"}
			</span>
			<Progresso
				valor={total ? (feitas / total) * 100 : 100}
				className="flex-1"
			/>
			{faltam > 0 && (
				<span className="text-paragraph-sm tabular-nums text-text-sub-600">
					faltam {faltam}
				</span>
			)}
			<span className="text-paragraph-sm text-text-soft-400 max-md:hidden">
				· {resumo}
			</span>
			{central.demonstracao && <Badge cor="neutro">Demonstração</Badge>}
		</div>
	);
}

function AlertaSuspeita({
	p,
	ocupado,
	onSim,
	onNao,
}: {
	p: PendenciaVM;
	ocupado: boolean;
	onSim: () => void;
	onNao: () => void;
}) {
	return (
		<div className="flex animate-surgir items-start gap-3 rounded-xl bg-secondary-lighter px-3.5 pb-4 pt-3.5 max-md:flex-wrap max-md:[&>button]:h-10 max-md:[&>button]:flex-1">
			<Icone icon={HelpCircleIcon} className="shrink-0 text-text-strong-950" />
			<div className="flex min-w-0 flex-1 flex-col gap-1 max-md:basis-[calc(100%-2.5rem)]">
				<span className="text-label-sm">Isso resolveu?</span>
				<span className="text-paragraph-sm text-text-sub-600">
					Você respondeu {p.pessoa} no {nomeFonte(p.fonte)}
					{p.respostaSuspeita && `: “${p.respostaSuspeita}”`}. Isso resolve{" "}
					<b className="font-medium text-text-strong-950">
						{p.titulo.toLowerCase()}
					</b>
					?
				</span>
			</div>
			<Botao
				variante="contorno"
				tamanho="xs"
				onClick={onNao}
				disabled={ocupado}
			>
				Ainda não
			</Botao>
			<Botao
				variante="secundario"
				tamanho="xs"
				onClick={onSim}
				disabled={ocupado}
			>
				Sim, resolveu
			</Botao>
		</div>
	);
}

const comPonto = (t: string) => (/[.!?…]$/.test(t) ? t : `${t}.`);

function mensagemDe(e: unknown): string {
	return e instanceof Error ? e.message : "Erro inesperado";
}
