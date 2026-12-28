import { EventEmitter } from "node:events";
import type { DoWorker, EstadoWorker } from "@decidas/core/mac";
import { describe, expect, it, vi } from "vitest";
import { type ControleDoWorker, ligarCanalDoApp } from "./canal-app.ts";

function montar() {
	const porta = new EventEmitter() as EventEmitter & {
		send(m: DoWorker): void;
		enviadas: DoWorker[];
	};
	porta.enviadas = [];
	porta.send = (m) => porta.enviadas.push(m);
	const estado: EstadoWorker = {
		pausado: false,
		lendo: false,
		ultimaLeituraEm: null,
		problemas: [],
	};
	const c: ControleDoWorker = {
		estado: () => ({ ...estado }),
		pausar: vi.fn(() => {
			estado.pausado = true;
		}),
		retomar: vi.fn(() => {
			estado.pausado = false;
		}),
		lerAgora: vi.fn(),
		encerrar: vi.fn(),
	};
	ligarCanalDoApp(porta, c);
	return { porta, c };
}

describe("canal com o app do Mac", () => {
	it("avisa que está pronto e responde o ping com o estado real", () => {
		const { porta } = montar();
		expect(porta.enviadas[0]?.tipo).toBe("pronto");
		porta.emit("message", { tipo: "pausar" });
		porta.emit("message", { tipo: "ping", id: 7 });
		expect(porta.enviadas[1]).toMatchObject({
			tipo: "pong",
			id: 7,
			estado: { pausado: true },
		});
	});

	it("repassa retomar e ler agora; ignora mensagem estranha", () => {
		const { porta, c } = montar();
		porta.emit("message", { tipo: "retomar" });
		porta.emit("message", { tipo: "ler-agora" });
		porta.emit("message", { tipo: "apagar-tudo" });
		porta.emit("message", "ping");
		expect(c.retomar).toHaveBeenCalledOnce();
		expect(c.lerAgora).toHaveBeenCalledOnce();
		expect(porta.enviadas).toHaveLength(1);
	});

	it("sai se o app sumir", () => {
		const { porta, c } = montar();
		porta.emit("disconnect");
		expect(c.encerrar).toHaveBeenCalledOnce();
	});
});
