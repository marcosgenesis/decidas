import {
	type DoWorker,
	type EstadoWorker,
	ehDoApp,
	VAR_APP,
} from "@decidas/core/mac";

/*
 * Canal com o app do Mac. Só abre quando o app iniciou o worker; pelo launchd
 * não há canal e o worker segue como antes.
 */

export interface PortaDoApp {
	send(m: DoWorker): unknown;
	on(evento: "message", f: (m: unknown) => void): unknown;
	on(evento: "disconnect", f: () => void): unknown;
}

export interface ControleDoWorker {
	estado(): EstadoWorker;
	pausar(): void;
	retomar(): void;
	lerAgora(): void;
	/** O app sumiu: sair como no SIGTERM, sem leitor órfão. */
	encerrar(): void;
}

export function portaDoProcesso(): PortaDoApp | null {
	if (process.env[VAR_APP] !== "1" || typeof process.send !== "function")
		return null;
	return process as unknown as PortaDoApp;
}

export function ligarCanalDoApp(porta: PortaDoApp, c: ControleDoWorker) {
	const enviar = (m: DoWorker) => {
		try {
			porta.send(m);
		} catch {
			// Canal fechando: o "disconnect" cuida de sair.
		}
	};
	porta.on("message", (m) => {
		if (!ehDoApp(m)) return;
		switch (m.tipo) {
			case "ping":
				enviar({ tipo: "pong", id: m.id, estado: c.estado() });
				return;
			case "pausar":
				c.pausar();
				return;
			case "retomar":
				c.retomar();
				return;
			case "ler-agora":
				c.lerAgora();
				return;
		}
	});
	porta.on("disconnect", () => c.encerrar());
	enviar({ tipo: "pronto", estado: c.estado() });
}
