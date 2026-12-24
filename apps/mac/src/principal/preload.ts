import { contextBridge, ipcRenderer } from "electron";

/*
 * Ponte mínima entre as telas e o processo principal. As telas não têm Node
 * nem acesso a arquivo: só mandam e recebem mensagens nos canais do app.
 */

const CANAIS = /^(menu|ligar|ajuda):[a-z-]+$/;

contextBridge.exposeInMainWorld("decidas", {
	enviar(canal: string, dado?: unknown) {
		if (CANAIS.test(canal)) ipcRenderer.send(canal, dado);
	},
	ao(canal: string, f: (dado: unknown) => void) {
		if (CANAIS.test(canal)) ipcRenderer.on(canal, (_e, dado) => f(dado));
	},
});
