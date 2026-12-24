import { $, icone, mascote, ponte } from "./comum.ts";

/* "Posso ler deste Mac?": mostra o código pra comparar e leva ao navegador. */

export type FaseLigar =
	| { fase: "pedindo" }
	| { fase: "codigo"; codigo: string; abriu: boolean }
	| { fase: "recusado" }
	| { fase: "expirado" }
	| { fase: "ligado"; email: string }
	| { fase: "erro"; mensagem: string };

export type DadosLigar = FaseLigar & { abrirComMac: boolean };

$("#mascote").innerHTML = mascote(88);
const continuar = $<HTMLButtonElement>("#continuar");
const aviso = $("#aviso");
let fase: DadosLigar["fase"] = "pedindo";
let abrirComMac = false;

function desenhar(d: DadosLigar) {
	fase = d.fase;
	abrirComMac = d.abrirComMac;
	$("#boot").setAttribute("aria-checked", String(d.abrirComMac));
	const linha = $("#linha-codigo");
	linha.hidden = d.fase !== "codigo";
	aviso.hidden = true;
	continuar.disabled = false;
	switch (d.fase) {
		case "pedindo":
			$("#codigo").textContent = "…";
			continuar.disabled = true;
			continuar.innerHTML = "Gerando o código…";
			return;
		case "codigo":
			$("#codigo").textContent = d.codigo;
			continuar.innerHTML = `${d.abriu ? "Abrir o navegador de novo" : "Continuar no navegador"}${icone("externo")}`;
			if (d.abriu) {
				aviso.hidden = false;
				aviso.textContent =
					"Esperando você confirmar no navegador. Confira se o código é o mesmo.";
			}
			return;
		case "recusado":
		case "expirado":
			aviso.hidden = false;
			aviso.textContent =
				d.fase === "recusado"
					? "Tudo bem, não liguei este Mac."
					: "O código expirou. Peça outro.";
			continuar.innerHTML = "Pedir outro código";
			return;
		case "ligado":
			aviso.hidden = false;
			aviso.textContent = `Pronto! Este Mac está ligado a ${d.email}.`;
			continuar.disabled = true;
			continuar.innerHTML = "Ligado";
			return;
		case "erro":
			aviso.hidden = false;
			aviso.textContent = d.mensagem;
			continuar.innerHTML = "Tentar de novo";
			return;
	}
}

continuar.addEventListener("click", () =>
	ponte.enviar(fase === "codigo" ? "ligar:continuar" : "ligar:novo-codigo"),
);
$("#boot").addEventListener("click", () =>
	ponte.enviar("ligar:abrir-com-mac", !abrirComMac),
);
ponte.ao("ligar:dados", (d) => desenhar(d as DadosLigar));
ponte.enviar("ligar:pronto");
