/*
 * Login do Telegram por QR code (spike 0.2).
 *
 * Abre uma página local em 127.0.0.1 com o QR; escaneie no app do Telegram
 * (Configurações › Dispositivos › Conectar dispositivo). Se a conta tiver
 * verificação em duas etapas, a senha é digitada na própria página e nunca
 * passa por log ou arquivo. A sessão vai para o Keychain (telegram.sessao).
 *
 * Uso: pnpm --filter @decidas/worker telegram:login
 */
import { createServer } from "node:http";
import QRCode from "qrcode";
import { log } from "../log.ts";
import { gravarSegredo, lerSegredo } from "../segredos.ts";
import { criarClienteTelegram } from "./cliente.ts";

const PORTA = Number(process.env.DECIDAS_LOGIN_PORTA ?? 47812);

const apiId = Number(lerSegredo("telegram.api_id"));
const apiHash = lerSegredo("telegram.api_hash");
if (!apiId || !apiHash) {
	log("telegram.login.sem_credenciais", {});
	process.exit(1);
}

type Estado =
	| { etapa: "conectando" }
	| { etapa: "qr"; svg: string; expiraEm: number }
	| { etapa: "senha"; dica?: string; erro?: string }
	| { etapa: "pronto"; nome: string }
	| { etapa: "erro"; mensagem: string };

let estado: Estado = { etapa: "conectando" };
let entregarSenha: ((senha: string) => void) | null = null;

function pedirSenha(dica?: string, erro?: string): Promise<string> {
	estado = { etapa: "senha", dica, erro };
	return new Promise((resolve) => {
		entregarSenha = resolve;
	});
}

const PAGINA = `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<title>Decidas · conectar Telegram</title>
<style>
body{font:15px/1.5 Inter,system-ui,sans-serif;background:#f7f7f7;color:#171717;display:grid;place-items:center;min-height:100vh;margin:0}
main{background:#fff;border:1px solid #ebebeb;border-radius:16px;padding:32px;width:340px;text-align:center;box-shadow:0 1px 2px #0a0d1408}
h1{font-size:18px;margin:0 0 4px} p{color:#5c5c5c;margin:0 0 20px}
#qr svg{width:240px;height:240px} input{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #ebebeb;border-radius:10px;font:inherit;margin-bottom:12px}
button{width:100%;padding:10px;border:0;border-radius:10px;background:#335cff;color:#fff;font:inherit;font-weight:500;cursor:pointer}
.erro{color:#fb3748;font-size:13px}
</style>
<main><h1>Conectar Telegram</h1><div id="c"><p>Conectando…</p></div></main>
<script>
const c=document.getElementById('c');let ultima='';
async function tick(){const e=await (await fetch('/estado')).json();const chave=e.etapa+(e.svg||'')+(e.erro||'');
if(chave!==ultima){ultima=chave;
if(e.etapa==='qr')c.innerHTML='<p>No app do Telegram: Configurações › Dispositivos › Conectar dispositivo, e escaneie.</p><div id="qr">'+e.svg+'</div>';
else if(e.etapa==='senha'){c.innerHTML='<p>Sua conta tem verificação em duas etapas.'+(e.dica?' Dica: '+e.dica.replace(/[<>&]/g,''):'')+'</p><form><input type="password" name="s" placeholder="Senha" autofocus required><button>Entrar</button></form>'+(e.erro?'<p class="erro">'+e.erro+'</p>':'');
c.querySelector('form').onsubmit=async ev=>{ev.preventDefault();const s=ev.target.s.value;c.innerHTML='<p>Verificando…</p>';ultima='';await fetch('/senha',{method:'POST',body:s});};}
else if(e.etapa==='pronto')c.innerHTML='<p>Conectado como <b>'+e.nome.replace(/[<>&]/g,'')+'</b>. Pode fechar esta aba.</p>';
else if(e.etapa==='erro')c.innerHTML='<p class="erro">'+e.mensagem.replace(/[<>&]/g,'')+'</p>';}
if(e.etapa!=='pronto'&&e.etapa!=='erro')setTimeout(tick,1000);}
tick();
</script></html>`;

const servidor = createServer((req, res) => {
	if (req.method === "GET" && req.url === "/") {
		res
			.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
			.end(PAGINA);
	} else if (req.method === "GET" && req.url === "/estado") {
		res.writeHead(200, {
			"Content-Type": "application/json",
			"Cache-Control": "no-store",
		});
		res.end(JSON.stringify(estado));
	} else if (req.method === "POST" && req.url === "/senha" && entregarSenha) {
		let corpo = "";
		req.on("data", (p) => {
			corpo += p;
		});
		req.on("end", () => {
			const entregar = entregarSenha;
			entregarSenha = null;
			estado = { etapa: "conectando" };
			entregar?.(corpo);
			res.writeHead(204).end();
		});
	} else {
		res.writeHead(404).end();
	}
});

servidor.listen(PORTA, "127.0.0.1", () => {
	log("telegram.login.pagina", { url: `http://127.0.0.1:${PORTA}/` });
});

// Sessão vazia: o login cria uma nova.
const cliente = criarClienteTelegram("");

let tentativasSenha = 0;

try {
	await cliente.connect();
	const usuario = await cliente.signInUserWithQrCode(
		{ apiId, apiHash },
		{
			qrCode: async ({ token, expires }) => {
				const url = `tg://login?token=${token.toString("base64url")}`;
				const svg = await QRCode.toString(url, { type: "svg", margin: 1 });
				estado = { etapa: "qr", svg, expiraEm: expires * 1000 };
				log("telegram.login.qr", {
					expiraEm: new Date(expires * 1000).toISOString(),
				});
			},
			password: async (dica) => {
				const erro =
					tentativasSenha++ > 0 ? "Senha incorreta, tente de novo." : undefined;
				return pedirSenha(dica, erro);
			},
			onError: async (e) => {
				log("telegram.login.erro", { mensagem: e.message });
				// Senha errada: deixa o GramJS pedir de novo; o resto interrompe.
				return !/PASSWORD_HASH_INVALID/.test(e.message);
			},
		},
	);

	gravarSegredo("telegram.sessao", String(cliente.session.save()));
	const nome =
		"firstName" in usuario
			? [usuario.firstName, usuario.lastName].filter(Boolean).join(" ")
			: "?";
	estado = { etapa: "pronto", nome };
	log("telegram.login.ok", { usuarioId: String(usuario.id) });
} catch (e) {
	estado = { etapa: "erro", mensagem: (e as Error).message };
	log("telegram.login.falhou", { mensagem: (e as Error).message });
	process.exitCode = 1;
} finally {
	await cliente.disconnect().catch(() => {});
	// Dá tempo da página buscar o estado final.
	setTimeout(() => {
		servidor.close();
		process.exit();
	}, 3000);
}
