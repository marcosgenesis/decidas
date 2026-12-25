import type { Cor, VisaoMenu } from "../nucleo/visao.ts";
import { $, CONTORNO, esc, icone, mascote, ponte, ROSTO } from "./comum.ts";

/* Menu da barra: só desenha o que o processo principal manda. */

export interface DadosMenu {
	visao: VisaoMenu;
	abrirComMac: boolean;
	versao: string;
}

const COR: Record<Cor, string> = {
	verde: "var(--verde)",
	cinza: "var(--cinza)",
	laranja: "var(--laranja)",
};
const NOME_COR: Record<Cor, string> = {
	verde: "lendo",
	cinza: "pausado",
	laranja: "problema",
};

$("#mascote").innerHTML = mascote(36);
$("#sair").innerHTML = `${icone("sair")}Sair do Decidas`;

let atual: DadosMenu | null = null;

function desenhar(d: DadosMenu) {
	atual = d;
	const v = d.visao;
	$("#titulo").textContent = v.titulo;
	$("#detalhe").textContent = v.detalhe;
	const ponto = $("#ponto");
	ponto.style.background = COR[v.cor];
	ponto.setAttribute("aria-label", `Estado: ${NOME_COR[v.cor]}`);
	ponto.title = `Estado: ${NOME_COR[v.cor]}`;

	const principal = $("#principal");
	principal.innerHTML = `${esc(v.botao.rotulo)}${v.botao.acao === "abrir-central" ? icone("externo") : ""}`;

	$("#pausa").innerHTML = v.pausado
		? `${icone("retomar")}Retomar leitura`
		: `${icone("pausar")}Pausar leitura`;

	const boot = $("#boot");
	boot.setAttribute("aria-checked", String(d.abrirComMac));
	boot.innerHTML = `${icone("ligar")}<span class="g">Abrir junto com o Mac</span><span class="sw"></span>`;

	const ler = $<HTMLButtonElement>("#ler");
	ler.innerHTML = `${icone("lerAgora")}${v.lendoAgora ? "Lendo agora…" : "Ler agora"}`;
	ler.disabled = !v.podeLerAgora;

	$("#conta").innerHTML = v.conta
		? `<span class="nome">${esc(v.conta.nome)}</span><span>${esc(v.conta.email)}</span>`
		: "<span>Nenhuma conta ligada</span>";
	$("#versao").textContent = `Versão ${d.versao}`;
	ponte.enviar("menu:altura", Math.ceil(document.body.scrollHeight));
}

$("#principal").addEventListener("click", () =>
	ponte.enviar("menu:acao", atual?.visao.botao.acao),
);
$("#pausa").addEventListener("click", () =>
	ponte.enviar("menu:acao", atual?.visao.pausado ? "retomar" : "pausar"),
);
$("#boot").addEventListener("click", () =>
	ponte.enviar("menu:abrir-com-mac", !atual?.abrirComMac),
);
$("#ler").addEventListener("click", () =>
	ponte.enviar("menu:acao", "ler-agora"),
);
$("#sair").addEventListener("click", () => ponte.enviar("menu:acao", "sair"));
window.addEventListener("keydown", (e) => {
	if (e.key === "Escape") ponte.enviar("menu:fechar");
});

ponte.ao("menu:dados", (d) => desenhar(d as DadosMenu));

/*
 * Ícones da barra, desenhados aqui porque o macOS só aceita PNG. Glifo de uma
 * cor (template) no verde e no cinza (mais claro); no laranja, o ponto é
 * colorido, então o glifo segue o tema da barra.
 */
function desenharIcone(cor: Cor, escuro: boolean): string {
	const lado = 36; // 18 pt em 2x
	const c = document.createElement("canvas");
	c.width = lado;
	c.height = lado;
	const g = c.getContext("2d");
	if (!g) return "";
	g.scale(lado / 100, lado / 100);
	const glifo = new Path2D(CONTORNO + ROSTO);
	g.globalAlpha = cor === "cinza" ? 0.45 : 1;
	g.fillStyle =
		cor === "laranja" ? (escuro ? "#ffffff" : "#000000") : "#000000";
	g.fill(glifo, "evenodd");
	g.globalAlpha = 1;
	if (cor === "laranja") {
		// Recorte em volta do ponto pra ele não grudar no glifo.
		g.globalCompositeOperation = "destination-out";
		g.beginPath();
		g.arc(80, 20, 26, 0, Math.PI * 2);
		g.fill();
		g.globalCompositeOperation = "source-over";
		g.fillStyle = "#fa7319";
		g.beginPath();
		g.arc(80, 20, 19, 0, Math.PI * 2);
		g.fill();
	}
	return c.toDataURL("image/png");
}

ponte.ao("menu:pedir-icones", (escuro) => {
	const e = escuro === true;
	ponte.enviar("menu:icones", {
		verde: desenharIcone("verde", e),
		cinza: desenharIcone("cinza", e),
		laranja: desenharIcone("laranja", e),
	});
});
ponte.enviar("menu:pronto");
