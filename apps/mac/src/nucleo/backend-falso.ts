import { randomBytes } from "node:crypto";
import {
	createServer,
	type IncomingMessage,
	type Server,
	type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { gerarCodigo } from "./codigo.ts";
import type {
	BackendDeLigacao,
	Conta,
	PedidoDeLigacao,
	SituacaoDoPedido,
} from "./ligacao.ts";

/*
 * Backend FALSO da ligação, pra testar o fluxo inteiro sem servidor. Roda
 * dentro do app, só em 127.0.0.1, e serve a página "Ligar este Mac?" que no
 * Decidas de verdade fica na nuvem, atrás do login.
 *
 * TODO(backend): trocar por chamadas ao Decidas remoto quando a arquitetura
 * multiusuário for decidida. Endpoints esperados em docs/APP-DO-MAC.md. Nada
 * aqui valida identidade: a "conta" é sempre a de teste.
 */

export const CONTA_DE_TESTE: Conta = {
	nome: "Pessoa de Teste",
	email: "pessoa@exemplo.com",
};

const VIDA_DO_PEDIDO_MS = 10 * 60_000;

interface PedidoGuardado {
	pedido: PedidoDeLigacao;
	nomeDoMac: string;
	situacao: "esperando" | "aprovado" | "recusado";
	credencial: string | null;
	/** Protege o formulário: só a página que mostrou o código aprova. */
	formulario: string;
}

const aleatorio = (n: number) => randomBytes(n).toString("base64url");

export class BackendFalso implements BackendDeLigacao {
	#pedidos = new Map<string, PedidoGuardado>();
	#revogadas = new Set<string>();
	#base: string;
	#agora: () => Date;

	constructor(base: string, { agora = () => new Date() } = {}) {
		this.#base = base.replace(/\/$/, "");
		this.#agora = agora;
	}

	async pedirLigacao(mac: { nome: string }): Promise<PedidoDeLigacao> {
		const id = aleatorio(16);
		const pedido: PedidoDeLigacao = {
			id,
			codigo: gerarCodigo(),
			expiraEm: new Date(this.#agora().getTime() + VIDA_DO_PEDIDO_MS),
			// Só o id: o código nunca vai no link.
			urlConfirmacao: `${this.#base}/ligar/${id}`,
		};
		this.#pedidos.set(id, {
			pedido,
			nomeDoMac: mac.nome,
			situacao: "esperando",
			credencial: null,
			formulario: aleatorio(16),
		});
		return pedido;
	}

	async consultar(id: string): Promise<SituacaoDoPedido> {
		const p = this.#pedidos.get(id);
		if (!p || this.#expirou(p)) return { tipo: "expirado" };
		if (p.situacao === "recusado") return { tipo: "recusado" };
		if (p.situacao === "aprovado" && p.credencial) {
			// Entregue uma vez só; quem consultar de novo não leva outra.
			const credencial = p.credencial;
			p.credencial = null;
			return { tipo: "aprovado", credencial, conta: CONTA_DE_TESTE };
		}
		if (p.situacao === "aprovado") return { tipo: "expirado" };
		return { tipo: "esperando" };
	}

	async revogar(credencial: string): Promise<void> {
		this.#revogadas.add(credencial);
	}

	revogada(credencial: string) {
		return this.#revogadas.has(credencial);
	}

	/** O que a página do navegador mostra. */
	verPedido(id: string) {
		const p = this.#pedidos.get(id);
		if (!p || this.#expirou(p)) return null;
		return {
			codigo: p.pedido.codigo,
			nomeDoMac: p.nomeDoMac,
			conta: CONTA_DE_TESTE,
			situacao: p.situacao,
			formulario: p.formulario,
		};
	}

	/** O toque em "Ligar este Mac" ou "Não fui eu" no navegador. */
	responder(id: string, formulario: string, aprovar: boolean): boolean {
		const p = this.#pedidos.get(id);
		if (!p || this.#expirou(p) || p.situacao !== "esperando") return false;
		if (formulario !== p.formulario) return false;
		p.situacao = aprovar ? "aprovado" : "recusado";
		p.credencial = aprovar ? `falsa_${aleatorio(24)}` : null;
		return true;
	}

	#expirou(p: PedidoGuardado) {
		return this.#agora() >= p.pedido.expiraEm;
	}
}

// --- A página no navegador ---------------------------------------------------

export interface ServidorFalso {
	backend: BackendFalso;
	url: string;
	fechar(): Promise<void>;
}

/** Sobe o backend falso numa porta livre de 127.0.0.1. */
export async function subirBackendFalso(): Promise<ServidorFalso> {
	let backend: BackendFalso | null = null;
	const servidor: Server = createServer((req, res) => {
		if (!backend) return responder(res, 503, "");
		void tratar(backend, req, res).catch(() => responder(res, 500, ""));
	});
	await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
	const { port } = servidor.address() as AddressInfo;
	const url = `http://127.0.0.1:${port}`;
	backend = new BackendFalso(url);
	return {
		backend,
		url,
		fechar: () =>
			new Promise((r) => {
				servidor.close(() => r());
				// Aba do navegador aberta segura a conexão (keep-alive).
				servidor.closeAllConnections();
			}),
	};
}

async function tratar(
	b: BackendFalso,
	req: IncomingMessage,
	res: ServerResponse,
) {
	const u = new URL(req.url ?? "/", "http://127.0.0.1");
	const m = u.pathname.match(/^\/ligar\/([\w-]+)(?:\/(aprovar|recusar))?$/);
	if (!m?.[1]) return responder(res, 404, pagina(fim("Página não encontrada")));
	const id = m[1];
	const acao = m[2];

	if (req.method === "GET" && !acao) {
		const v = b.verPedido(id);
		if (!v)
			return responder(
				res,
				410,
				pagina(fim("Esse pedido expirou", "Peça um novo código no app.")),
			);
		if (v.situacao !== "esperando")
			return responder(res, 200, pagina(fim("Esse pedido já foi respondido")));
		return responder(res, 200, pagina(confirmar(id, v)));
	}

	if (req.method === "POST" && acao) {
		// Só aceita o formulário vindo desta mesma página.
		const origem = req.headers.origin;
		const host = `http://${req.headers.host}`;
		if (origem && origem !== host) return responder(res, 403, "");
		const corpo = new URLSearchParams(await lerCorpo(req));
		const aprovar = acao === "aprovar";
		const ok = b.responder(id, corpo.get("formulario") ?? "", aprovar);
		if (!ok)
			return responder(
				res,
				409,
				pagina(fim("Não deu pra responder", "Peça um novo código no app.")),
			);
		return responder(
			res,
			200,
			pagina(
				aprovar
					? fim(
							"Pronto, Mac ligado",
							"Pode voltar pro app. Esta aba pode fechar.",
						)
					: fim("Tudo bem, não liguei", "Nada muda no seu Mac."),
			),
		);
	}
	return responder(res, 405, "");
}

function lerCorpo(req: IncomingMessage): Promise<string> {
	return new Promise((resolve, reject) => {
		let s = "";
		req.setEncoding("utf8");
		req.on("data", (c: string) => {
			s += c;
			if (s.length > 4_096) req.destroy();
		});
		req.on("end", () => resolve(s));
		req.on("error", reject);
	});
}

function responder(res: ServerResponse, status: number, html: string) {
	res.writeHead(status, {
		"content-type": "text/html; charset=utf-8",
		"cache-control": "no-store",
		"x-frame-options": "DENY",
		"content-security-policy":
			"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'",
	});
	res.end(html);
}

const esc = (s: string) =>
	s.replace(
		/[&<>"']/g,
		(c) =>
			({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
				c
			] ?? c,
	);

const LAPTOP =
	'<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#5c5c5c" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9H4z"/><path d="M2 18h20"/></svg>';

function confirmar(
	id: string,
	v: { codigo: string; nomeDoMac: string; conta: Conta; formulario: string },
) {
	const campo = `<input type="hidden" name="formulario" value="${esc(v.formulario)}">`;
	return `${LAPTOP}
<div class="col" style="gap:6px"><h1>Ligar o ${esc(v.nomeDoMac)}?</h1>
<p class="sub">Ele vai ler e responder em nome de ${esc(v.conta.email)}. Confira se o código é o mesmo que aparece no app.</p></div>
<span class="codigo" aria-label="Código de conferência">${esc(v.codigo)}</span>
<div class="row" style="gap:8px">
<form method="post" action="/ligar/${esc(id)}/recusar">${campo}<button class="b">Não fui eu</button></form>
<form method="post" action="/ligar/${esc(id)}/aprovar">${campo}<button class="b pri">Ligar este Mac</button></form>
</div>`;
}

function fim(titulo: string, texto = "") {
	return `${LAPTOP}<div class="col" style="gap:6px"><h1>${esc(titulo)}</h1>${texto ? `<p class="sub">${esc(texto)}</p>` : ""}</div>`;
}

function pagina(conteudo: string) {
	return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Decidas</title>
<style>
:root{--ink:#171717;--sub:#5c5c5c;--line:#ebebeb;--weak:#f7f7f7;--pri:#f42902}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--weak);font:400 14px/20px Inter,system-ui,sans-serif;letter-spacing:-.084px;color:var(--ink);-webkit-font-smoothing:antialiased}
h1{margin:0;font-size:24px;line-height:32px;font-weight:500;letter-spacing:0}p{margin:0}.sub{color:var(--sub)}
main{width:min(520px,100% - 32px);display:flex;flex-direction:column;align-items:center;text-align:center;gap:20px;padding:32px 48px 40px}
.col{display:flex;flex-direction:column}.row{display:flex;align-items:center}form{margin:0}
.codigo{font:500 24px/32px ui-monospace,Menlo,monospace;letter-spacing:2px;background:#fff;border-radius:10px;padding:8px 20px;box-shadow:inset 0 0 0 1px var(--line)}
.b{font:inherit;letter-spacing:inherit;border:0;background:none;color:var(--sub);cursor:pointer;height:40px;padding:0 14px;border-radius:10px;font-weight:500}
.pri{background:var(--pri);color:#fff}.pri:hover{background:#d42a09}button:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.aviso{position:fixed;top:12px;left:50%;transform:translateX(-50%);white-space:nowrap;font-size:12px;line-height:16px;color:var(--sub);background:#fff;border-radius:999px;padding:4px 10px;box-shadow:inset 0 0 0 1px var(--line)}
</style></head><body><span class="aviso">Backend de teste: nenhuma conta de verdade é usada</span><main>${conteudo}</main></body></html>`;
}
