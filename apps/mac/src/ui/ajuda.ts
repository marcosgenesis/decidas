import { $, esc, icone, mascote, ponte } from "./comum.ts";

/*
 * Janelas curtas de "como resolver": Claude Code ausente ou sem login, e o
 * worker antigo do launchd. Texto curto, um passo de cada vez.
 */

export interface DadosAjuda {
	titulo: string;
	texto: string;
	passos: string[];
	/** Botões em ordem; o primeiro é o principal. */
	botoes: { rotulo: string; acao: string; externo?: boolean }[];
	aviso?: string;
}

function desenhar(d: DadosAjuda) {
	$("#conteudo").innerHTML = `${mascote(64)}
<div class="col gap6"><h1>${esc(d.titulo)}</h1><p class="sub">${esc(d.texto)}</p></div>
<ol class="passos">${d.passos.map((p, i) => `<li><span class="n">${i + 1}</span><span>${esc(p)}</span></li>`).join("")}</ol>
${d.aviso ? `<p class="aviso xs">${esc(d.aviso)}</p>` : ""}
${d.botoes
	.map(
		(b, i) =>
			`<button type="button" class="b cheio ${i === 0 ? "pri" : ""}" data-acao="${esc(b.acao)}">${esc(b.rotulo)}${b.externo ? icone("externo") : ""}</button>`,
	)
	.join("")}`;
	for (const b of document.querySelectorAll<HTMLButtonElement>("[data-acao]"))
		b.addEventListener("click", () =>
			ponte.enviar("ajuda:acao", b.dataset.acao),
		);
	ponte.enviar("ajuda:altura", Math.ceil(document.body.scrollHeight));
}

ponte.ao("ajuda:dados", (d) => desenhar(d as DadosAjuda));
ponte.enviar("ajuda:pronto");
