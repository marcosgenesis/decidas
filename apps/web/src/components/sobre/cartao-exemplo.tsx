import type { PendenciaVM } from "@decidas/core/central";
import { useRef, useState } from "react";
import { CartaoPendencia } from "#/components/central/cartao-pendencia";
import { Mascote } from "#/components/central/mascote";
import { Botao } from "#/components/ui/botao";
import { useContagem } from "./contagem";

/** Datas fixas: o exemplo mostra o mesmo texto no servidor e na tela. */
const AGORA = new Date("2026-12-15T11:00:00-03:00");

const ANA: PendenciaVM = {
	id: "exemplo",
	tipo: "pedido",
	status: "aberta",
	versao: 0,
	titulo: "Mandar o relatório de churn de novembro",
	trecho:
		"Consegue me mandar o relatório de churn de novembro até sexta? Quero levar pra reunião de board.",
	fonte: "telegram",
	canal: "Conversa privada",
	pessoa: "Ana Ribeiro",
	vip: true,
	prazo: "2026-12-18T18:00:00-03:00",
	criadaEm: "2026-12-12T10:00:00-03:00",
	cobrancas: 1,
	ultimaCobranca: null,
	rascunhos: [
		"Oi Ana! Tô fechando os números, te mando até quinta à tarde.",
		"Ana, consigo te mandar amanhã cedo. Quer que eu inclua o recorte por plano?",
	],
	respostaSuspeita: null,
	falhaEnvio: null,
	link: null,
	podeVip: true,
	emGrupo: false,
	silenciada: false,
	chat: null,
};

const ADIAMENTOS = [
	{ rotulo: "Hoje à noite", ate: "2026-12-15T18:00:00-03:00" },
	{ rotulo: "Amanhã de manhã", ate: "2026-12-16T09:00:00-03:00" },
	{ rotulo: "Sexta-feira", ate: "2026-12-18T09:00:00-03:00" },
	{ rotulo: "Próxima semana", ate: "2026-12-21T09:00:00-03:00" },
];

interface Desfecho {
	titulo: string;
	texto: string;
	resposta?: boolean;
}

/** O cartão de verdade da Central, com um dado de exemplo e sem servidor. */
export function CartaoExemplo() {
	const caixa = useRef<HTMLDivElement>(null);
	const [p, setP] = useState(ANA);
	const [selecionado, setSelecionado] = useState(0);
	const [texto, setTexto] = useState(ANA.rascunhos[0] ?? "");
	const [menuAberto, setMenuAberto] = useState(false);
	const [altura, setAltura] = useState<number>();
	const [desfecho, setDesfecho] = useState<Desfecho | null>(null);
	const { restam, iniciar, parar } = useContagem();

	function resolver(d: Desfecho) {
		// Segura a altura do cartão pra página não pular.
		setAltura(caixa.current?.offsetHeight);
		setDesfecho(d);
		if (d.resposta) iniciar();
	}

	const saiu = desfecho?.resposta && restam === 0;

	return (
		<div
			ref={caixa}
			// Os atalhos do teclado e a barra presa embaixo só existem na Central.
			className="grid text-left text-text-strong-950 [&_kbd]:hidden max-md:[&_section>div:last-child]:static"
			style={{ minHeight: desfecho ? altura : undefined }}
		>
			{desfecho ? (
				<div className="flex animate-surgir flex-col items-center justify-center gap-2 rounded-20 bg-bg-white-0 px-6 py-8 text-center">
					<Mascote className="mb-2 size-18" estado="done" />
					<strong
						className="text-title-h5 tabular-nums"
						aria-live={desfecho.resposta && !saiu ? "off" : "polite"}
					>
						{saiu
							? "Enviada"
							: desfecho.resposta
								? `Sai em ${restam} s`
								: desfecho.titulo}
					</strong>
					<p className="m-0 max-w-[42ch] text-paragraph-sm text-text-sub-600">
						{saiu
							? "Aqui é demonstração: nada saiu de verdade."
							: desfecho.texto}
					</p>
					<Botao
						autoFocus
						variante="contorno"
						className="mt-3"
						onClick={() => {
							parar();
							setDesfecho(null);
						}}
					>
						{saiu ? "Ver o cartão de novo" : "Desfazer"}
					</Botao>
				</div>
			) : (
				<CartaoPendencia
					nivelTitulo="h3"
					p={p}
					agora={AGORA}
					selecionado={selecionado}
					texto={texto}
					opcoesAdiamento={ADIAMENTOS}
					menuAberto={menuAberto}
					ocupado={false}
					onMenu={setMenuAberto}
					onEscolher={(i) => {
						setSelecionado(i);
						setTexto(p.rascunhos[i] ?? "");
					}}
					onEditar={setTexto}
					onEnviar={() =>
						texto.trim() &&
						resolver({
							titulo: "Enviada",
							texto:
								"Sua resposta vai pra Ana Ribeiro pelo Telegram, como você.",
							resposta: true,
						})
					}
					onAdiar={(_, rotulo) =>
						resolver({
							titulo: "Adiada",
							texto: `Some daqui e volta pra Central: ${rotulo.toLowerCase()}.`,
						})
					}
					onFeito={() =>
						resolver({
							titulo: "Marcada como feita",
							texto: "Sai da fila sem mandar nada pra ninguém.",
						})
					}
					onDescartar={() =>
						resolver({
							titulo: "Descartada",
							texto: "O Decidas aprende que isso não era uma pendência.",
						})
					}
					onVip={(vip) => setP({ ...p, vip })}
					onSilenciar={(silenciada) => setP({ ...p, silenciada })}
					milagre={null}
				/>
			)}
		</div>
	);
}
