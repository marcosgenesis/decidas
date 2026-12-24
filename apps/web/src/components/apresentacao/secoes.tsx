import { useEffect, useRef, useState } from "react";
import { Mascote } from "#/components/central/mascote";
import { cn } from "#/lib/cn";
import { SEGUNDOS, useContagem } from "./contagem";
import { BOTAO_PRETO, COMANDOS, LinkGitHub, TITULO } from "./marca";

const SECAO = "px-12 py-30 max-lg:px-4 max-lg:py-20";
const DENTRO = "mx-auto max-w-[1184px]";
const TEXTO = "m-0 text-xl leading-[30px] tracking-[-0.01em]";

/** O Desfazer da Central, com a contagem de verdade. */
export function DezSegundos() {
	const { restam, iniciar, parar } = useContagem();
	const [desfeito, setDesfeito] = useState(false);
	const contando = restam !== null && restam > 0;
	const palavra = desfeito ? "Ufa." : restam === 0 ? "Saiu." : null;

	useEffect(() => {
		if (!palavra) return;
		const timer = setTimeout(() => {
			setDesfeito(false);
			parar();
		}, 2400);
		return () => clearTimeout(timer);
	}, [palavra, parar]);

	return (
		<section className={cn(SECAO, "bg-secondary-base")}>
			<div
				className={cn(
					DENTRO,
					"grid items-center gap-16 lg:grid-cols-[1fr_minmax(0,520px)] max-lg:gap-8",
				)}
			>
				<div>
					<h2 className={TITULO}>Dá pra desfazer antes de sair</h2>
					<p className={cn(TEXTO, "mt-7 mb-8 max-w-[36ch]")}>
						A resposta sai como você, na conversa de origem, dez segundos depois
						do toque.
					</p>
					<button
						type="button"
						className={BOTAO_PRETO}
						onClick={() => {
							if (contando) {
								parar();
								setDesfeito(true);
							} else {
								setDesfeito(false);
								iniciar();
							}
						}}
					>
						{contando ? "Desfazer" : "Enviar resposta"}
					</button>
				</div>
				<output
					aria-live={contando ? "off" : "polite"}
					className="flex min-h-[360px] items-center font-bold tabular-nums max-lg:min-h-[220px] lg:justify-end"
				>
					{palavra ? (
						<span className="animate-surgir text-[clamp(80px,12vw,156px)] leading-none tracking-[-0.05em]">
							{palavra}
						</span>
					) : (
						<span className="text-[clamp(220px,35vw,440px)] leading-[0.8] tracking-[-0.08em]">
							{restam ?? SEGUNDOS}
						</span>
					)}
				</output>
			</div>
		</section>
	);
}

const NOTA = ["Enviar a nota fiscal de dezembro", "Carla, hoje"] as const;
const CHURRASCO = ["Confirmar o churrasco de sábado", "Lucas, quarta"] as const;
const RESUMOS = [
	{
		hora: "9h",
		itens: [NOTA, ["Mandar o relatório de churn", "Ana, sexta"], CHURRASCO],
	},
	{
		hora: "13h",
		itens: [["Mandar o relatório de churn", "Ana, cobrou 1x"], CHURRASCO],
	},
	{
		hora: "17h30",
		itens: [["Corrigir o total errado no carrinho", "APP-142"]],
	},
] as const;

export function Resumos() {
	const [ativo, setAtivo] = useState(0);
	return (
		<section
			aria-label="Resumos no Telegram"
			className={cn(SECAO, "bg-bg-strong-950 text-static-white")}
		>
			<div className={DENTRO}>
				<div className="mb-12 flex items-baseline justify-between gap-6 max-lg:gap-2">
					{RESUMOS.map((r, i) => (
						<button
							key={r.hora}
							type="button"
							aria-pressed={i === ativo}
							onClick={() => setAtivo(i)}
							className={cn(
								"cursor-pointer rounded-xl text-[clamp(56px,13.4vw,176px)] leading-[0.95] font-bold tracking-[-0.06em] outline-none transition-[color,transform] duration-200 ease-out active:scale-[0.98] focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-static-white max-lg:text-[15vw]",
								i === ativo
									? "text-secondary-base"
									: "text-[#5f5f5f] hover:text-text-soft-400",
							)}
						>
							{r.hora}
						</button>
					))}
				</div>
				<div className="grid items-start gap-16 lg:grid-cols-[1fr_minmax(0,560px)] max-lg:gap-8">
					<p className={cn(TEXTO, "max-w-[36ch] text-bg-sub-300")}>
						Nesses três horários, em dias úteis, o que falta chega no seu
						Telegram. Prazo pra hoje e pessoa VIP avisam na hora.
					</p>
					<ul
						aria-live="polite"
						className="m-0 min-h-[190px] list-none p-0 max-lg:min-h-[232px]"
					>
						{RESUMOS[ativo]?.itens.map(([titulo, quem]) => (
							<li
								key={titulo}
								className="flex justify-between gap-5 border-b border-white/15 py-3.5 text-lg tracking-[-0.01em] max-lg:flex-col max-lg:gap-0"
							>
								{titulo}
								<span className="whitespace-nowrap text-text-soft-400">
									{quem}
								</span>
							</li>
						))}
					</ul>
				</div>
			</div>
		</section>
	);
}

const AVISOS = [
	[
		"É pra uma pessoa só.",
		"Tudo fica nas suas próprias contas. Não é um serviço.",
	],
	[
		"Precisa de um Mac ligado.",
		"É ele que lê as mensagens e envia as respostas. A Central você também pode abrir no celular.",
	],
	[
		"Quem lê é o Claude, na sua assinatura.",
		"As mensagens que passam no pré-filtro vão pra lá. O texto completo fica no seu banco só até a triagem.",
	],
	[
		"O Telegram entra com a sua conta.",
		"A sessão dá acesso total a ela e fica só no Keychain. Uso fora do padrão pode levar o Telegram a limitar a conta.",
	],
	[
		"Na dúvida, não reenvia.",
		"Se não dá pra saber se a resposta saiu, a pendência volta e você confere.",
	],
] as const;

export function AntesDeUsar() {
	return (
		<section className={cn(SECAO, "bg-bg-white-0")}>
			<div className={DENTRO}>
				<h2 className={cn(TITULO, "mb-14")}>Antes de usar</h2>
				<ul className="m-0 list-none p-0">
					{AVISOS.map(([titulo, texto]) => (
						<li
							key={titulo}
							className="grid items-baseline gap-12 border-t border-stroke-soft-200 py-6.5 lg:grid-cols-[1.15fr_1fr] max-lg:gap-2"
						>
							<h3 className="m-0 text-[30px] leading-9 font-semibold tracking-[-0.035em] max-lg:text-[25px] max-lg:leading-[30px]">
								{titulo}
							</h3>
							<p className="m-0 text-[17px] leading-[26px] text-text-sub-600">
								{texto}
							</p>
						</li>
					))}
				</ul>
			</div>
		</section>
	);
}

function Comando() {
	const codigo = useRef<HTMLPreElement>(null);
	const [rotulo, setRotulo] = useState("Copiar");

	useEffect(() => {
		if (rotulo === "Copiar") return;
		const timer = setTimeout(() => setRotulo("Copiar"), 1800);
		return () => clearTimeout(timer);
	}, [rotulo]);

	async function copiar() {
		try {
			await navigator.clipboard.writeText(COMANDOS);
			setRotulo("Copiado");
		} catch {
			// Sem permissão de área de transferência: deixa selecionado pro ⌘C.
			if (codigo.current) getSelection()?.selectAllChildren(codigo.current);
			setRotulo("Selecionado");
		}
	}

	return (
		<div className="flex w-full items-start gap-3 rounded-xl bg-bg-strong-950 py-3.5 pr-2 pl-4.5">
			<pre
				ref={codigo}
				className="m-0 min-w-0 flex-1 font-mono text-[13px] leading-[22px] wrap-anywhere whitespace-pre-wrap"
			>
				{COMANDOS}
			</pre>
			<button
				type="button"
				onClick={copiar}
				className="inline-flex h-8 cursor-pointer items-center rounded-lg bg-white/10 px-2.5 text-label-xs outline-none transition-[background-color,transform] duration-200 ease-out hover:bg-white/20 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-secondary-base"
			>
				<span aria-live="polite">{rotulo}</span>
			</button>
		</div>
	);
}

export function Comecar() {
	return (
		<section
			className={cn(
				SECAO,
				"overflow-hidden bg-primary-base pb-0 text-static-white max-lg:pb-0",
			)}
		>
			<div
				className={cn(
					DENTRO,
					"grid items-end gap-12 lg:grid-cols-[minmax(0,1fr)_460px]",
				)}
			>
				<div className="flex min-w-0 flex-col items-start gap-7 lg:pb-30">
					<h2 className={TITULO}>Veja antes de ligar qualquer conta.</h2>
					<p className="m-0 text-2xl font-medium tracking-[-0.02em]">
						A demonstração só pede Node 26 e pnpm.
					</p>
					<Comando />
					<LinkGitHub className={BOTAO_PRETO}>Ver no GitHub</LinkGitHub>
				</div>
				{/* O mascote espia por trás da borda de baixo. */}
				<div className="h-[400px] justify-self-end max-lg:h-[220px]">
					<Mascote className="size-[460px] max-lg:size-[260px]" />
				</div>
			</div>
		</section>
	);
}
