import { Link } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { cn } from "#/lib/cn";
import { CartaoExemplo } from "./cartao-exemplo";
import { LinkGitHub, Marca } from "./marca";
import { CartaoMensagem, type Mensagem } from "./mensagens";

interface Balao {
	mensagem: Mensagem;
	/** Posição em % do palco: [esquerda, topo]. */
	pos: [number, number];
	/** No celular; sem ela, a mensagem só aparece na tela grande. */
	celular?: [number, number];
	/** Em celular baixo, três mensagens não cabem acima da manchete. */
	soEmTelaAlta?: boolean;
	/** Espera uma ação: fica quando o barulho some. */
	pendencia?: boolean;
}

const BALOES: Balao[] = [
	{
		mensagem: {
			fonte: "telegram",
			quem: "Família",
			autor: "Tia Rosa",
			texto: "Bom dia!! Olha que lindo esse amanhecer",
			hora: "7:02",
			naoLidas: 14,
			cor: "#e17076",
		},
		pos: [2, 12],
		celular: [4, 9],
	},
	{
		mensagem: {
			fonte: "slack",
			quem: "Júlia Prado",
			canal: "geral",
			texto: "alguém viu meu carregador?",
			hora: "9:14",
			reacao: ["👀", 3],
			cor: "#1d7a8c",
		},
		pos: [26, 10],
		celular: [22, 18.8],
	},
	{
		mensagem: {
			fonte: "gmail",
			quem: "Carla Mendes",
			assunto: "Nota fiscal de dezembro",
			texto: "Bom dia! Preciso da nota até o fim do dia",
			hora: "9:31",
		},
		pos: [51, 13],
		celular: [10, 28.2],
		soEmTelaAlta: true,
		pendencia: true,
	},
	{
		mensagem: {
			fonte: "gmail",
			quem: "Loja de Tênis",
			assunto: "Só hoje: 20% em tudo",
			texto: "Seu cupom vale até meia-noite",
			hora: "8:00",
		},
		pos: [77, 11],
	},
	{
		mensagem: {
			fonte: "telegram",
			quem: "Ana Ribeiro",
			texto: "Consegue me mandar o relatório de churn até sexta?",
			hora: "10:05",
			naoLidas: 1,
			cor: "#a695e7",
		},
		pos: [1, 36],
		pendencia: true,
	},
	{
		mensagem: {
			fonte: "slack",
			quem: "Deploy",
			canal: "deploys",
			app: true,
			texto: "Build 1.204 passou",
			hora: "9:47",
			cor: "#171717",
		},
		pos: [79, 34],
	},
	{
		mensagem: {
			fonte: "telegram",
			quem: "Squad Pagamentos",
			autor: "Júlia",
			texto: "kkkkkkkk boa",
			hora: "9:58",
			naoLidas: 32,
			cor: "#65aadd",
		},
		pos: [2.5, 59],
	},
	{
		mensagem: {
			fonte: "linear",
			codigo: "APP-142",
			texto: "Corrigir o total errado no carrinho",
			etiqueta: "Bug",
		},
		pos: [79, 55],
		pendencia: true,
	},
	{
		mensagem: {
			fonte: "gmail",
			quem: "Newsletter",
			assunto: "7 hábitos de quem responde rápido",
			texto: "O número 4 vai te surpreender",
			hora: "6:30",
		},
		pos: [5, 79],
		celular: [18, 67.5],
	},
	{
		mensagem: {
			fonte: "telegram",
			quem: "Lucas Ferreira",
			texto: "Bora no churrasco sábado? Confirma até quarta",
			hora: "11:20",
			naoLidas: 2,
			cor: "#7bc862",
		},
		pos: [28.5, 77],
		celular: [4, 76],
		soEmTelaAlta: true,
		pendencia: true,
	},
	{
		mensagem: {
			fonte: "slack",
			quem: "Pedro Alves",
			texto: "valeu, já resolvi aqui",
			hora: "10:42",
			reacao: ["🙌", 1],
			cor: "#8a5a2b",
		},
		pos: [53, 75],
		celular: [22, 84.5],
	},
	{
		mensagem: {
			fonte: "telegram",
			quem: "Condomínio",
			autor: "Síndico",
			texto: "Reunião remarcada (de novo)",
			hora: "8:15",
			naoLidas: 5,
			cor: "#ee7aae",
		},
		pos: [77, 81],
	},
];

const entre01 = (x: number) => Math.min(1, Math.max(0, x));
const suave = (x: number) => 1 - (1 - x) ** 3;
/** Quanto do trecho [inicio, inicio + duracao] do scroll já passou, de 0 a 1. */
const trecho = (p: number, inicio: number, duracao: number) =>
	entre01((p - inicio) / duracao);

const CAMADA =
	"pointer-events-none absolute inset-0 flex flex-col items-center px-4 text-center will-change-[transform,opacity]";
const MANCHETE =
	"m-0 text-[clamp(58px,10.4vw,150px)] leading-[0.9] font-bold tracking-[-0.045em]";

/**
 * Abertura da página: o scroll faz a triagem. O barulho some, as Pendências
 * vão pro centro e viram um cartão só.
 */
export function CenaBarulho() {
	const cena = useRef<HTMLDivElement>(null);
	const palco = useRef<HTMLDivElement>(null);
	const chegada = useRef<HTMLDivElement>(null);
	const triagem = useRef<HTMLDivElement>(null);
	const foco = useRef<HTMLDivElement>(null);
	const cartao = useRef<HTMLDivElement>(null);
	const baloes = useRef<(HTMLDivElement | null)[]>([]);

	useEffect(() => {
		const calmo = matchMedia("(prefers-reduced-motion: reduce)");
		let ateCentro: { x: number; y: number }[] = [];
		let quadro = 0;

		function medir() {
			const p = palco.current;
			const c = cartao.current;
			if (!p || !c) return;
			ateCentro = baloes.current.map((el) =>
				el
					? {
							x: p.clientWidth / 2 - (el.offsetLeft + el.offsetWidth / 2),
							y: p.clientHeight / 2 - (el.offsetTop + el.offsetHeight / 2),
						}
					: { x: 0, y: 0 },
			);
			// O palco não rola por dentro: em tela baixa, o cartão encolhe pra caber.
			const cabe = (p.clientHeight - c.offsetTop - 16) / c.offsetHeight;
			c.style.transform = cabe < 1 ? `scale(${cabe})` : "";
		}

		function pintar(
			el: HTMLElement | null | undefined,
			opacidade: number,
			transform: string,
		) {
			if (!el) return;
			el.style.opacity = String(opacidade);
			el.style.transform = calmo.matches ? "" : transform;
			// Invisível também não recebe foco nem é lido.
			el.style.visibility = opacidade <= 0.01 ? "hidden" : "visible";
		}

		function desenhar() {
			quadro = 0;
			if (!cena.current || !palco.current) return;
			const p = entre01(
				-cena.current.getBoundingClientRect().top /
					(cena.current.offsetHeight - palco.current.offsetHeight),
			);
			const sai = trecho(p, 0.08, 0.1);
			pintar(chegada.current, 1 - sai, `translateY(${-50 * sai}px)`);

			const entra = trecho(p, 0.18, 0.08);
			const some = trecho(p, 0.46, 0.08);
			pintar(
				triagem.current,
				Math.min(entra, 1 - some),
				`scale(${0.94 + 0.06 * suave(entra)}) translateY(${-40 * some}px)`,
			);

			const chega = suave(trecho(p, 0.64, 0.14));
			pintar(
				foco.current,
				chega,
				`translateY(${40 * (1 - chega)}px) scale(${0.94 + 0.06 * chega})`,
			);

			let ruidos = 0;
			let pendencias = 0;
			BALOES.forEach((b, i) => {
				const el = baloes.current[i];
				if (!b.pendencia) {
					const k = trecho(p, 0.16 + 0.02 * ruidos++, 0.1);
					pintar(el, 1 - k, `translateY(${46 * k}px) scale(${1 - 0.1 * k})`);
					return;
				}
				const ordem = pendencias++;
				const lado = ordem - 1.5;
				const k = suave(trecho(p, 0.44 + 0.025 * ordem, 0.2));
				const { x, y } = ateCentro[i] ?? { x: 0, y: 0 };
				pintar(
					el,
					1 - trecho(p, 0.64, 0.06),
					`translate(${x * k}px, ${(y + lado * 26) * k}px) rotate(${lado * 2.2 * k}deg)`,
				);
			});
		}

		const pedir = () => {
			quadro ||= requestAnimationFrame(desenhar);
		};
		const observador = new ResizeObserver(() => {
			medir();
			pedir();
		});
		if (palco.current) observador.observe(palco.current);
		if (cartao.current) observador.observe(cartao.current);
		medir();
		desenhar();
		window.addEventListener("scroll", pedir, { passive: true });
		calmo.addEventListener("change", pedir);
		return () => {
			cancelAnimationFrame(quadro);
			observador.disconnect();
			window.removeEventListener("scroll", pedir);
			calmo.removeEventListener("change", pedir);
		};
	}, []);

	return (
		<div ref={cena} className="relative h-[400vh]">
			<div
				ref={palco}
				className="sticky top-0 h-svh min-h-[560px] overflow-hidden bg-primary-base text-static-white"
			>
				<header className="absolute inset-x-12 top-7 z-10 flex items-center justify-between text-static-black max-lg:inset-x-4 max-lg:top-3">
					<Marca />
					<nav className="flex items-center gap-6 max-lg:gap-5">
						<LinkGitHub>GitHub</LinkGitHub>
						<Link
							to="/entrar"
							className="inline-flex h-10 items-center rounded-10 bg-static-black px-3.5 text-label-sm text-static-white outline-none transition-[background-color,transform] duration-200 ease-out hover:bg-bg-surface-800 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-static-black"
						>
							Entrar
						</Link>
					</nav>
				</header>

				<div ref={chegada} className={cn(CAMADA, "justify-center gap-6")}>
					<h1 className={MANCHETE}>
						Quem tá te
						<br />
						esperando?
					</h1>
					<p className="m-0 max-w-[24em] text-[clamp(20px,1.9vw,24px)] font-medium tracking-[-0.02em] max-lg:text-[19px]">
						O Decidas lê seu Telegram, Gmail, Slack e Linear e separa o que
						espera uma ação sua.
					</p>
				</div>

				<div
					ref={triagem}
					className={cn(CAMADA, "invisible justify-center opacity-0")}
				>
					<p className={MANCHETE}>
						Quase tudo
						<br />é barulho.
					</p>
				</div>

				{BALOES.map((b, i) => (
					<div
						key={b.pos.join()}
						ref={(el) => {
							baloes.current[i] = el;
						}}
						className={cn(
							"absolute top-[var(--cy)] left-[var(--cx)] w-[74vw] max-w-[340px] will-change-[transform,opacity] lg:top-[var(--y)] lg:left-[var(--x)] lg:w-[clamp(198px,19.4vw,264px)]",
							!b.celular && "max-lg:hidden",
							b.soEmTelaAlta && "max-lg:[@media(max-height:720px)]:hidden",
						)}
						style={
							{
								"--x": `${b.pos[0]}%`,
								"--y": `${b.pos[1]}%`,
								"--cx": `${b.celular?.[0] ?? 0}%`,
								"--cy": `${b.celular?.[1] ?? 0}%`,
							} as React.CSSProperties
						}
					>
						<div
							className="animate-surgir drop-shadow-[0_8px_12px_#3b10054d]"
							style={{ animationDelay: `${i * 45}ms` }}
						>
							<CartaoMensagem m={b.mensagem} />
						</div>
					</div>
				))}

				<div
					ref={foco}
					className={cn(
						CAMADA,
						"invisible gap-6 pt-[min(12vh,96px)] opacity-0 max-lg:gap-3.5 max-lg:pt-17",
					)}
				>
					<h2 className="m-0 text-[clamp(40px,5vw,64px)] leading-[0.95] font-bold tracking-[-0.04em]">
						Isto é com você.
					</h2>
					<div
						ref={cartao}
						className="pointer-events-auto w-full max-w-[640px] origin-top"
					>
						<CartaoExemplo />
					</div>
				</div>
			</div>
		</div>
	);
}
