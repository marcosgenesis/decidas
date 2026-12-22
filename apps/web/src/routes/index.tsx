import type {
	CentralVM,
	Comando,
	PendenciaVM,
	Preferencia,
} from "@decidas/core/central";
import {
	ArrowMoveDownRightIcon,
	CheckmarkCircle02Icon,
	HelpCircleIcon,
} from "@hugeicons/core-free-icons";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { CartaoPendencia } from "#/components/central/cartao-pendencia";
import { type Aviso, Notificacao } from "#/components/central/notificacao";
import { Trilho } from "#/components/central/trilho";
import { Badge } from "#/components/ui/badge";
import { Botao } from "#/components/ui/botao";
import { Icone } from "#/components/ui/icone";
import { Progresso } from "#/components/ui/progresso";
import { nomeFonte, primeiroNome, quandoResumo } from "#/lib/formato";
import { obterSessao, sair } from "#/server/auth";
import { agir, carregarCentral, desfazer, preferir } from "#/server/central";

export const Route = createFileRoute("/")({
	beforeLoad: async () => {
		const usuario = await obterSessao();
		if (!usuario) throw redirect({ to: "/entrar" });
		return { usuario };
	},
	loader: () => carregarCentral(),
	component: Foco,
});

/** Como a ação some da tela antes do servidor responder. */
type Oculta = "resolvida" | "adiada";

/** Avisos com Desfazer ficam até a janela de Desfazer fechar (com folga). */
const DURACAO_AVISO_MS = 5_000;
const FOLGA_DESFAZER_MS = 1_000;

function Foco() {
	const central = Route.useLoaderData();
	const router = useRouter();
	const agora = useMemo(() => new Date(central.agora), [central.agora]);

	const [ocultas, setOcultas] = useState<Map<string, Oculta>>(new Map());
	const [escolha, setEscolha] = useState<Record<string, number>>({});
	const [edicao, setEdicao] = useState<Record<string, string>>({});
	const [menuAberto, setMenuAberto] = useState(false);
	const [ocupado, setOcupado] = useState(false);
	const [aviso, setAviso] = useState<Aviso | null>(null);
	const seqAviso = useRef(0);

	const fila = central.fila.filter((p) => !ocultas.has(p.id));
	const suspeita = central.suspeitas.find((p) => !ocultas.has(p.id));
	const atual = fila[0];
	const proxima = fila[1];

	const contagemOculta = (tipo: Oculta) =>
		central.fila.filter((p) => ocultas.get(p.id) === tipo).length;
	const feitas = central.resolvidasHoje + contagemOculta("resolvida");
	const total =
		central.resolvidasHoje + central.fila.length - contagemOculta("adiada");

	const avisar = (a: Omit<Aviso, "id">) =>
		setAviso({ ...a, id: ++seqAviso.current });
	useEffect(() => {
		if (!aviso) return;
		const t = setTimeout(
			() => setAviso(null),
			aviso.duracao ?? DURACAO_AVISO_MS,
		);
		return () => clearTimeout(t);
	}, [aviso]);

	const mostrar = (id: string) =>
		setOcultas((m) => {
			const n = new Map(m);
			n.delete(id);
			return n;
		});

	async function executar(
		cmd: Comando,
		oculta: Oculta,
		titulo: string,
		descricao?: string,
	) {
		setMenuAberto(false);
		setOcupado(true);
		setOcultas((m) => new Map(m).set(cmd.pendenciaId, oculta));
		try {
			const r = await agir({ data: cmd });
			avisar({
				titulo,
				descricao,
				duracao: Math.max(
					DURACAO_AVISO_MS,
					new Date(r.desfazerAte).getTime() - Date.now() - FOLGA_DESFAZER_MS,
				),
				desfazer: async () => {
					setAviso(null);
					try {
						await desfazer({ data: { acaoId: r.acaoId } });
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
			mostrar(cmd.pendenciaId);
			setOcupado(false);
		}
	}

	/** VIP e Silenciar não tiram o cartão da tela; o Desfazer inverte. */
	async function aplicarPreferencia(pref: Preferencia) {
		setOcupado(true);
		try {
			const { alvo } = await preferir({ data: pref });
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
						await preferir({ data: { ...pref, ativo: !pref.ativo } });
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
			executar(
				{ tipo: "responder", pendenciaId: atual.id, texto },
				"resolvida",
				`Resposta pra ${primeiroNome(atual.pessoa)} sai em instantes`,
				`“${texto}” · ${nomeFonte(atual.fonte)}`,
			);
		},
		adiar: (ate: string, rotulo: string) =>
			executar(
				{ tipo: "adiar", pendenciaId: atual.id, ate },
				"adiada",
				`Adiada: ${rotulo.toLowerCase()}`,
				atual.titulo,
			),
		feito: () =>
			executar(
				{ tipo: "feito", pendenciaId: atual.id },
				"resolvida",
				"Marcada como feita",
				atual.titulo,
			),
		descartar: () =>
			executar(
				{ tipo: "descartar", pendenciaId: atual.id },
				"resolvida",
				"Descartada",
				"Não era Pendência. Isso ajuda a calibrar a detecção.",
			),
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
			if (e.metaKey || e.ctrlKey || e.altKey) return;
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
			else return;
			e.preventDefault();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, []);

	const resumo = `Resumo ${quandoResumo(central.proximoResumo, agora)}`;

	return (
		<div className="flex h-dvh">
			<Trilho
				naFila={fila.length}
				adiadas={central.adiadas}
				fontes={central.fontes}
				onSair={
					central.demonstracao
						? undefined
						: async () => {
								await sair();
								await router.navigate({ to: "/entrar" });
							}
				}
			/>
			<main className="flex min-w-0 flex-1 flex-col items-center overflow-auto px-6 pb-10 pt-7">
				<div className="flex w-full max-w-[680px] flex-col gap-4">
					<LinhaProgresso
						feitas={feitas}
						total={total}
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
									{ tipo: "confirmar_resolucao", pendenciaId: suspeita.id },
									"resolvida",
									"Resolvida",
									suspeita.titulo,
								)
							}
							onNao={() =>
								executar(
									{ tipo: "reabrir", pendenciaId: suspeita.id },
									"resolvida",
									"Continua aberta",
									"Voltou pra fila.",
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
								onMenu={setMenuAberto}
								onEscolher={acoes.escolher}
								onEditar={(t) => setEdicao((s) => ({ ...s, [atual.id]: t }))}
								onEnviar={acoes.enviar}
								onAdiar={acoes.adiar}
								onFeito={acoes.feito}
								onDescartar={acoes.descartar}
								onVip={(ativo) =>
									aplicarPreferencia({
										tipo: "vip",
										pendenciaId: atual.id,
										ativo,
									})
								}
								onSilenciar={(ativo) =>
									aplicarPreferencia({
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
						<div className="mt-30 flex animate-entrar flex-col items-center gap-3 text-center">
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
			<span className="text-paragraph-sm text-text-soft-400">· {resumo}</span>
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
		<div className="flex animate-surgir items-start gap-3 rounded-xl bg-information-lighter px-3.5 pb-4 pt-3.5">
			<Icone icon={HelpCircleIcon} className="shrink-0 text-information-base" />
			<div className="flex min-w-0 flex-1 flex-col gap-1">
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
			<Botao tamanho="xs" onClick={onSim} disabled={ocupado}>
				Sim, resolveu
			</Botao>
		</div>
	);
}

function mensagemDe(e: unknown): string {
	return e instanceof Error ? e.message : "Erro inesperado";
}
