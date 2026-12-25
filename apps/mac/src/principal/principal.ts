import { spawn } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	openSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { hostname, userInfo } from "node:os";
import { join } from "node:path";
import { caminhoPadraoDaTrava, donoDaTrava } from "@decidas/core/trava";
import {
	app,
	autoUpdater,
	BrowserWindow,
	ipcMain,
	nativeImage,
	nativeTheme,
	screen,
	shell,
	Tray,
} from "electron";
import {
	AJUDAS,
	PAGINA_DE_INSTALACAO,
	type TipoAjuda,
} from "../nucleo/ajudas.ts";
import {
	type ServidorFalso,
	subirBackendFalso,
} from "../nucleo/backend-falso.ts";
import {
	ambienteBase,
	detectarClaude,
	type EstadoClaude,
	pathComClaude,
} from "../nucleo/claude.ts";
import { type Cofre, CofreKeychain, CofreNaMemoria } from "../nucleo/cofre.ts";
import { type DoBuild, lerConfiguracao } from "../nucleo/configuracao.ts";
import { lancadorDeNode } from "../nucleo/lancar.ts";
import {
	detectarWorkerDoLaunchd,
	type WorkerDoLaunchd,
} from "../nucleo/launchd.ts";
import { Ligacao, type PedidoDeLigacao } from "../nucleo/ligacao.ts";
import { rodar } from "../nucleo/rodar.ts";
import { Supervisor } from "../nucleo/supervisor.ts";
import { type Cor, visaoDoMenu } from "../nucleo/visao.ts";
import type { DadosLigar, FaseLigar } from "../ui/ligar.ts";
import type { DadosMenu } from "../ui/menu.ts";

/*
 * Processo principal do app do Decidas na barra de menus. Junta o supervisor
 * do worker, a ligação à conta e as detecções (Claude Code, launchd) e
 * desenha o resultado no menu. A lógica fica em ../nucleo, testada sem
 * Electron; aqui é só cola.
 */

const PING_MS = 10_000;
const LAUNCHD_MS = 30_000;
const CLAUDE_MS = 5 * 60_000;

// Um app só: a segunda cópia sai na hora (e a primeira abre o menu).
if (!app.requestSingleInstanceLock()) process.exit(0);
app.dock?.hide();

const raiz = app.getAppPath();
const build: DoBuild = lerJson(join(raiz, "dist", "build.json")) ?? {};
const cfg = lerConfiguracao(process.env, build);
const logs = join(app.getPath("home"), "Library", "Logs", "decidas");
mkdirSync(logs, { recursive: true });
const logApp = openSync(join(logs, "app.log"), "a");
const logWorker = openSync(join(logs, "app-worker.log"), "a");
const prefs = join(app.getPath("userData"), "preferencias.json");

function log(evento: string, dados: Record<string, unknown> = {}) {
	if (process.env.DECIDAS_MAC_DEPURAR) console.error(evento, dados);
	writeFileSync(
		logApp,
		`${JSON.stringify({ em: new Date().toISOString(), evento, ...dados })}\n`,
	);
}

function lerJson<T>(caminho: string): T | null {
	try {
		return JSON.parse(readFileSync(caminho, "utf8")) as T;
	} catch {
		return null;
	}
}

interface Preferencias {
	pausado: boolean;
	/** Só no desenvolvimento, onde o login do macOS não é mexido. */
	abrirComMacDev?: boolean;
}
const preferencias: Preferencias = {
	pausado: false,
	...lerJson<Preferencias>(prefs),
};
function salvarPreferencias() {
	mkdirSync(app.getPath("userData"), { recursive: true });
	writeFileSync(prefs, JSON.stringify(preferencias));
}

// --- Estado observado -------------------------------------------------------

let claude: EstadoClaude | null = null;
let launchd: WorkerDoLaunchd | null = null;
let servidor: ServidorFalso | null = null;
let ligacao: Ligacao | null = null;
let tray: Tray | null = null;
let menu: BrowserWindow | null = null;
let icones: Record<Cor, Electron.NativeImage> | null = null;
let saindo = false;

const home = app.getPath("home");
const trava = cfg.trava ?? caminhoPadraoDaTrava(home);

function caminhoDoNode(): string {
	if (cfg.node) return cfg.node;
	// No app empacotado, o Node 26 vai em Resources/node (build-dmg.sh).
	if (app.isPackaged) return join(process.resourcesPath, "node", "node");
	return "node";
}

function caminhoDoWorker(): string {
	if (cfg.worker === "real") return join(raiz, "dist", "worker", "worker.mjs");
	if (cfg.worker === "falso")
		return join(raiz, "dist", "worker", "worker-falso.mjs");
	return cfg.worker;
}

/** Só o necessário pro worker; nada de segredo do ambiente do app. */
function ambienteDoWorker(): Record<string, string | undefined> {
	const env: Record<string, string | undefined> = {
		HOME: home,
		USER: userInfo().username,
		LOGNAME: userInfo().username,
		TMPDIR: process.env.TMPDIR,
		LANG: process.env.LANG ?? "pt_BR.UTF-8",
		PATH: pathComClaude(claude && "caminho" in claude ? claude.caminho : null),
	};
	// Worker falso: repassa os controles dele (FALSO_*), só no desenvolvimento.
	if (cfg.worker !== "real")
		for (const [k, v] of Object.entries(process.env))
			if (k.startsWith("FALSO_")) env[k] = v;
	return env;
}

const supervisor = new Supervisor({
	lancar: (o) => {
		log("worker.lancar", { node: caminhoDoNode(), worker: cfg.worker });
		return lancadorDeNode({
			node: caminhoDoNode(),
			script: caminhoDoWorker(),
			env: ambienteDoWorker(),
			trava,
			cwd: home,
			saida: logWorker,
		})(o);
	},
	pingMs: PING_MS,
	bloqueio: async () => {
		launchd = await verLaunchd();
		if (launchd.carregado) return "O worker do launchd ainda está lendo";
		const dono = donoDaTrava(trava);
		if (dono !== null && dono !== supervisor.pid)
			return "Outro leitor do Decidas já está rodando neste Mac";
		return null;
	},
	registrar: log,
	aoMudar: () => atualizar(),
});

function verLaunchd() {
	return detectarWorkerDoLaunchd({
		rodar,
		uid: process.getuid?.() ?? 501,
		home,
		existe: existsSync,
		rotulo: cfg.rotuloLaunchd,
	});
}

async function conferirClaude() {
	claude = await detectarClaude({
		home,
		usuario: userInfo().username,
		existe: existsSync,
		rodar,
		shell: process.env.SHELL,
	});
	log("claude.detectado", { tipo: claude.tipo });
	atualizar();
}

async function conferirLaunchd() {
	launchd = await verLaunchd();
	atualizar();
}

function abrirComMac(): boolean {
	if (!app.isPackaged) return preferencias.abrirComMacDev ?? false;
	return app.getLoginItemSettings().openAtLogin;
}

function mudarAbrirComMac(ligar: boolean) {
	if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: ligar });
	else {
		// Em desenvolvimento não registra o Electron como item de login.
		preferencias.abrirComMacDev = ligar;
		salvarPreferencias();
	}
	atualizar();
	enviarLigar();
}

// --- Menu na barra ----------------------------------------------------------

function dadosDoMenu(): DadosMenu {
	const conta = ligacao?.ligado()?.conta ?? null;
	return {
		visao: visaoDoMenu({
			supervisor: supervisor.estado(),
			conta,
			claude,
			launchd,
			agora: Date.now(),
			silencioMaxMs: PING_MS * 2.5,
		}),
		abrirComMac: abrirComMac(),
		versao: app.getVersion(),
	};
}

function atualizar() {
	if (saindo) return;
	const d = dadosDoMenu();
	if (tray && icones) tray.setImage(icones[d.visao.cor]);
	tray?.setToolTip(`Decidas: ${d.visao.titulo}`);
	menu?.webContents.send("menu:dados", d);
}

function criarMenu() {
	menu = new BrowserWindow({
		width: 320,
		height: 360,
		show: false,
		frame: false,
		resizable: false,
		movable: false,
		minimizable: false,
		maximizable: false,
		fullscreenable: false,
		skipTaskbar: true,
		transparent: true,
		hasShadow: true,
		alwaysOnTop: true,
		webPreferences: {
			preload: join(raiz, "dist", "preload.cjs"),
			sandbox: true,
			contextIsolation: true,
			nodeIntegration: false,
		},
	});
	menu.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
	menu.on("blur", () => {
		if (!cfg.capturas) menu?.hide();
	});
	void menu.loadFile(join(raiz, "dist", "ui", "menu.html"));
}

function posicionarMenu() {
	if (!menu || !tray) return;
	const b = tray.getBounds();
	const area = screen.getDisplayNearestPoint({ x: b.x, y: b.y }).workArea;
	const [w] = menu.getSize();
	const largura = w ?? 320;
	const x = Math.min(
		Math.max(area.x + 8, Math.round(b.x + b.width / 2 - largura / 2)),
		area.x + area.width - largura - 8,
	);
	menu.setPosition(x, Math.round(b.y + b.height + 4), false);
}

function alternarMenu() {
	if (!menu) return;
	if (menu.isVisible()) return menu.hide();
	void conferirLaunchd();
	posicionarMenu();
	menu.show();
	menu.focus();
}

ipcMain.on("menu:pronto", () => {
	menu?.webContents.send("menu:pedir-icones", nativeTheme.shouldUseDarkColors);
	atualizar();
});
ipcMain.on("menu:icones", (_e, urls: Record<Cor, string>) => {
	if (cfg.capturas) {
		// Os três ícones da barra, como o macOS recebe (pra conferir no PR).
		mkdirSync(cfg.capturas, { recursive: true });
		for (const [cor, url] of Object.entries(urls))
			writeFileSync(
				join(cfg.capturas, `icone-barra-${cor}.png`),
				Buffer.from(url.split(",")[1] ?? "", "base64"),
			);
		log("tray.posicao", { ...tray?.getBounds() });
	}
	icones = {
		verde: imagemDaBarra(urls.verde, true),
		cinza: imagemDaBarra(urls.cinza, true),
		laranja: imagemDaBarra(urls.laranja, false),
	};
	atualizar();
});
ipcMain.on("menu:altura", (_e, altura: number) => {
	if (!menu || !Number.isFinite(altura)) return;
	menu.setSize(320, Math.min(640, Math.max(200, Math.round(altura))));
	posicionarMenu();
});
ipcMain.on("menu:fechar", () => menu?.hide());
ipcMain.on("menu:abrir-com-mac", (_e, ligar: unknown) =>
	mudarAbrirComMac(ligar === true),
);
ipcMain.on("menu:acao", (_e, acao: unknown) => {
	switch (acao) {
		case "abrir-central":
			menu?.hide();
			void shell.openExternal(cfg.centralUrl);
			return;
		case "ligar-mac":
			menu?.hide();
			abrirLigar();
			return;
		case "entrar-claude":
			menu?.hide();
			abrirAjuda(
				claude?.tipo === "ausente" ? "claude-ausente" : "claude-deslogado",
			);
			return;
		case "como-migrar":
			menu?.hide();
			abrirAjuda("migrar");
			return;
		case "pausar":
			preferencias.pausado = true;
			salvarPreferencias();
			supervisor.pausar();
			return;
		case "retomar":
			preferencias.pausado = false;
			salvarPreferencias();
			supervisor.retomar();
			return;
		case "ler-agora":
			supervisor.lerAgora();
			return;
		case "sair":
			app.quit();
			return;
	}
});

function imagemDaBarra(dataURL: string, template: boolean) {
	const img = nativeImage.createEmpty();
	img.addRepresentation({ scaleFactor: 2, dataURL });
	img.setTemplateImage(template);
	return img;
}

// --- Ligar este Mac ---------------------------------------------------------

let janelaLigar: BrowserWindow | null = null;
let pedido: PedidoDeLigacao | null = null;
let abriuNavegador = false;
let espera: AbortController | null = null;
let faseLigar: DadosLigar = { fase: "pedindo", abrirComMac: false };

function enviarLigar(d?: FaseLigar) {
	if (d) faseLigar = { ...d, abrirComMac: abrirComMac() };
	else faseLigar = { ...faseLigar, abrirComMac: abrirComMac() };
	janelaLigar?.webContents.send("ligar:dados", faseLigar);
}

function abrirLigar() {
	if (janelaLigar) return janelaLigar.show();
	janelaLigar = janelaComTitulo(440, 470, "ligar.html");
	janelaLigar.on("closed", () => {
		espera?.abort();
		janelaLigar = null;
	});
}

async function nomeDoMac(): Promise<string> {
	// Nas capturas pro PR, nunca o nome de verdade deste Mac.
	if (cfg.capturas) return "MacBook de Teste";
	const r = await rodar("/usr/sbin/scutil", ["--get", "ComputerName"], {
		timeoutMs: 3_000,
	});
	const nome = r.codigo === 0 ? r.saida.trim() : "";
	return nome || hostname().replace(/\.local$/, "") || "este Mac";
}

async function novoPedido() {
	if (!ligacao) return;
	espera?.abort();
	abriuNavegador = false;
	enviarLigar({ fase: "pedindo" });
	try {
		pedido = await ligacao.pedir(await nomeDoMac());
		enviarLigar({ fase: "codigo", codigo: pedido.codigo, abriu: false });
	} catch (e) {
		log("ligar.erro", { erro: String(e) });
		enviarLigar({
			fase: "erro",
			mensagem: "Não consegui falar com o Decidas. Tente de novo.",
		});
	}
}

async function aguardarResposta() {
	if (!ligacao || !pedido) return;
	espera?.abort();
	const ctrl = new AbortController();
	espera = ctrl;
	const fim = await ligacao.aguardar(pedido, ctrl.signal);
	if (ctrl.signal.aborted) return;
	log("ligar.fim", { tipo: fim.tipo });
	if (fim.tipo === "ligado") {
		enviarLigar({ fase: "ligado", email: fim.conta.email });
		supervisor.iniciar(preferencias.pausado);
		atualizar();
		if (!cfg.capturas) setTimeout(() => janelaLigar?.close(), 1_500);
	} else if (fim.tipo === "recusado" || fim.tipo === "expirado")
		enviarLigar({ fase: fim.tipo });
}

ipcMain.on("ligar:pronto", () => {
	if (pedido && faseLigar.fase === "codigo") enviarLigar();
	else void novoPedido();
});
ipcMain.on("ligar:novo-codigo", () => void novoPedido());
ipcMain.on("ligar:continuar", () => {
	if (!pedido) return;
	void shell.openExternal(pedido.urlConfirmacao);
	abriuNavegador = true;
	enviarLigar({ fase: "codigo", codigo: pedido.codigo, abriu: abriuNavegador });
	void aguardarResposta();
});
ipcMain.on("ligar:abrir-com-mac", (_e, ligar: unknown) =>
	mudarAbrirComMac(ligar === true),
);

// --- Ajuda (Claude Code, launchd) -------------------------------------------

let janelaAjuda: BrowserWindow | null = null;
let ajudaAtual: TipoAjuda = "claude-deslogado";

function abrirAjuda(tipo: TipoAjuda) {
	ajudaAtual = tipo;
	if (janelaAjuda) {
		janelaAjuda.webContents.send("ajuda:dados", AJUDAS[tipo]);
		return janelaAjuda.show();
	}
	janelaAjuda = janelaComTitulo(440, 520, "ajuda.html");
	janelaAjuda.on("closed", () => {
		janelaAjuda = null;
	});
}

/** Login pelo fluxo oficial: o `claude` abre a página da Anthropic. */
function entrarNoClaude() {
	if (!claude || !("caminho" in claude)) return abrirAjuda("claude-ausente");
	const filho = spawn(claude.caminho, ["auth", "login", "--claudeai"], {
		stdio: "ignore",
		env: {
			...ambienteBase({ home, usuario: userInfo().username }),
			PATH: pathComClaude(claude.caminho),
		},
	});
	const limite = setTimeout(() => filho.kill(), 10 * 60_000);
	filho.on("exit", () => {
		clearTimeout(limite);
		void conferirClaude();
	});
	filho.on("error", () => clearTimeout(limite));
}

ipcMain.on("ajuda:pronto", () =>
	janelaAjuda?.webContents.send("ajuda:dados", AJUDAS[ajudaAtual]),
);
ipcMain.on("ajuda:altura", (_e, altura: number) => {
	if (janelaAjuda && Number.isFinite(altura))
		janelaAjuda.setContentSize(440, Math.min(720, Math.round(altura)));
});
ipcMain.on("ajuda:acao", (_e, acao: unknown) => {
	switch (acao) {
		case "abrir-instalacao":
			void shell.openExternal(PAGINA_DE_INSTALACAO);
			return;
		case "entrar-claude":
			entrarNoClaude();
			return;
		case "conferir-claude":
			void conferirClaude().then(() => {
				if (claude?.tipo === "logado") janelaAjuda?.close();
			});
			return;
		case "conferir-launchd":
			void conferirLaunchd().then(() => {
				if (!launchd?.carregado) janelaAjuda?.close();
			});
			return;
		case "fechar":
			janelaAjuda?.close();
			return;
	}
});

function janelaComTitulo(w: number, h: number, pagina: string) {
	const j = new BrowserWindow({
		width: w,
		height: h,
		useContentSize: true,
		resizable: false,
		minimizable: false,
		maximizable: false,
		fullscreenable: false,
		titleBarStyle: "hiddenInset",
		backgroundColor: "#ffffff",
		show: false,
		webPreferences: {
			preload: join(raiz, "dist", "preload.cjs"),
			sandbox: true,
			contextIsolation: true,
			nodeIntegration: false,
		},
	});
	j.once("ready-to-show", () => {
		j.show();
		app.focus({ steal: true });
	});
	void j.loadFile(join(raiz, "dist", "ui", pagina));
	return j;
}

// Nenhuma tela navega pra fora nem abre janela nova; link externo vai pro navegador.
app.on("web-contents-created", (_e, wc) => {
	wc.on("will-navigate", (ev) => ev.preventDefault());
	wc.setWindowOpenHandler(() => ({ action: "deny" }));
});

// --- Ciclo de vida ----------------------------------------------------------

app.on("second-instance", () => alternarMenu());
app.on("window-all-closed", () => {
	// App de barra: fechar janelas não encerra.
});

app.on("before-quit", (ev) => {
	if (saindo) return;
	ev.preventDefault();
	saindo = true;
	log("app.saindo");
	espera?.abort();
	menu?.hide();
	// Se algo travar, sai mesmo assim; o supervisor já mandou SIGKILL antes disso.
	setTimeout(() => app.exit(0), 20_000).unref();
	// Encerra o worker com calma (ele termina o ciclo) antes de sair.
	void supervisor
		.parar()
		.then(() => servidor?.fechar())
		.finally(() => {
			log("app.saiu");
			app.exit(0);
		});
});

void app.whenReady().then(async () => {
	log("app.abriu", { versao: app.getVersion(), empacotado: app.isPackaged });
	const cofre: Cofre =
		cfg.cofre === "keychain"
			? new CofreKeychain((s, c) => {
					// Carregado só quando pedido: o .node do keyring é nativo.
					const { Entry } =
						require("@napi-rs/keyring") as typeof import("@napi-rs/keyring");
					return new Entry(s, c);
				})
			: new CofreNaMemoria();
	servidor = await subirBackendFalso();
	ligacao = new Ligacao(servidor.backend, cofre);

	tray = new Tray(nativeImage.createEmpty());
	tray.setToolTip("Decidas");
	tray.on("click", alternarMenu);
	tray.on("right-click", alternarMenu);
	criarMenu();
	nativeTheme.on("updated", () =>
		menu?.webContents.send(
			"menu:pedir-icones",
			nativeTheme.shouldUseDarkColors,
		),
	);

	await Promise.all([conferirLaunchd(), conferirClaude()]);
	setInterval(() => void conferirLaunchd(), LAUNCHD_MS);
	setInterval(() => void conferirClaude(), CLAUDE_MS);
	// Redesenha o "há X min" e percebe worker calado.
	setInterval(atualizar, 5_000);

	if (ligacao.ligado()) supervisor.iniciar(preferencias.pausado);
	else abrirLigar();

	if (cfg.atualizacaoUrl && app.isPackaged) {
		// Só funciona com o app assinado (Squirrel.Mac). Ver docs/INSTALAR-MAC.md.
		autoUpdater.setFeedURL({ url: cfg.atualizacaoUrl });
		autoUpdater.on("error", (e) =>
			log("atualizacao.erro", { erro: e.message }),
		);
		autoUpdater.checkForUpdates();
		setInterval(() => autoUpdater.checkForUpdates(), 6 * 3_600_000);
	}

	if (cfg.capturas) {
		const { capturarTelas } = await import("./capturas.ts");
		await capturarTelas({
			pasta: cfg.capturas,
			menu: () => menu,
			ligar: () => janelaLigar,
			mostrarMenu: () => {
				posicionarMenu();
				menu?.show();
			},
			supervisor,
			aprovarNoNavegador: async () => {
				if (!servidor || !pedido) return;
				const v = servidor.backend.verPedido(pedido.id);
				if (v) servidor.backend.responder(pedido.id, v.formulario, true);
				void aguardarResposta();
			},
			continuar: () => {
				abriuNavegador = true;
				if (pedido)
					enviarLigar({ fase: "codigo", codigo: pedido.codigo, abriu: true });
			},
			urlDaConfirmacao: () => pedido?.urlConfirmacao ?? null,
			log,
		});
	}
});
