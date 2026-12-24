import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app, BrowserWindow } from "electron";
import type { Supervisor } from "../nucleo/supervisor.ts";

/*
 * Só desenvolvimento (DECIDAS_MAC_CAPTURAS=<pasta>): percorre o fluxo de
 * verdade com o worker falso e salva cada tela em PNG, pra conferir com o
 * design e anexar ao PR. Não usa conta, Keychain nem launchd reais.
 *
 * DECIDAS_MAC_CAPTURAS_NOME=<nome>: em vez do roteiro, salva só o menu como
 * está depois de alguns segundos (pra estados que dependem do ambiente, como
 * o worker antigo do launchd).
 */

export interface Roteiro {
	pasta: string;
	menu: () => BrowserWindow | null;
	ligar: () => BrowserWindow | null;
	mostrarMenu: () => void;
	supervisor: Supervisor;
	aprovarNoNavegador: () => Promise<void>;
	continuar: () => void;
	urlDaConfirmacao: () => string | null;
	log: (evento: string, dados?: Record<string, unknown>) => void;
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ate(cond: () => boolean, ms = 15_000) {
	const fim = Date.now() + ms;
	while (!cond()) {
		if (Date.now() > fim) throw new Error("tempo esgotado esperando a tela");
		await esperar(100);
	}
}

async function salvar(r: Roteiro, j: BrowserWindow | null, nome: string) {
	if (!j) throw new Error(`sem janela pra ${nome}`);
	await esperar(400);
	const img = await j.webContents.capturePage();
	writeFileSync(join(r.pasta, `${nome}.png`), img.toPNG());
	r.log("captura.salva", { nome });
}

export async function capturarTelas(r: Roteiro) {
	mkdirSync(r.pasta, { recursive: true });
	try {
		const so = process.env.DECIDAS_MAC_CAPTURAS_NOME;
		const foto = async (j: BrowserWindow | null, nome: string) => {
			if (!so) await salvar(r, j, nome);
		};

		// 1. Ligar este Mac.
		await ate(() => !!r.ligar() && !!r.urlDaConfirmacao());
		await foto(r.ligar(), "01-ligar-codigo");
		r.continuar();
		await foto(r.ligar(), "02-ligar-esperando");

		// 2. A página do navegador (backend falso), como a pessoa vê.
		const url = r.urlDaConfirmacao();
		if (url && !so) {
			const nav = new BrowserWindow({ width: 560, height: 480, show: false });
			await nav.loadURL(url);
			await salvar(r, nav, "03-navegador-confirmar");
			nav.destroy();
		}
		await r.aprovarNoNavegador();
		await ate(() => r.supervisor.estado().fase !== "parado");
		await foto(r.ligar(), "04-ligar-ligado");
		r.ligar()?.close();

		if (so) {
			// Estado que depende do ambiente (launchd, problema do worker falso).
			await esperar(Number(process.env.DECIDAS_MAC_CAPTURAS_ESPERA ?? 4_000));
			r.mostrarMenu();
			await salvar(r, r.menu(), so);
			return;
		}

		// 3. Menu com o worker falso.
		const s = r.supervisor;
		await ate(
			() => s.estado().fase === "rodando" && !!s.estado().ultimoSinalEm,
		);
		r.mostrarMenu();
		await salvar(r, r.menu(), "05-menu-lendo");

		s.lerAgora();
		await ate(() => s.estado().worker?.lendo === true);
		await salvar(r, r.menu(), "06-menu-lendo-agora");
		await ate(() => s.estado().worker?.lendo === false);

		s.pausar();
		await ate(() => s.estado().worker?.pausado === true);
		await salvar(r, r.menu(), "07-menu-pausado");
		s.retomar();
		await ate(() => s.estado().worker?.pausado === false);

		// 4. Problema de verdade: o worker morre e o supervisor espera pra reiniciar.
		const pid = s.pid;
		if (pid) process.kill(pid, "SIGKILL");
		await ate(() => s.estado().fase === "esperando");
		await salvar(r, r.menu(), "08-menu-problema-caiu");
		await ate(() => s.estado().fase === "rodando", 20_000);
		await salvar(r, r.menu(), "09-menu-voltou");
	} catch (e) {
		r.log("captura.erro", { erro: String(e) });
	} finally {
		app.quit();
	}
}
