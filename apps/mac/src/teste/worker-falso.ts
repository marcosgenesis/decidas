import { appendFileSync } from "node:fs";
import {
	type DoWorker,
	type EstadoWorker,
	ehDoApp,
	SAIDA_WORKER,
	VAR_PAUSADO,
	VAR_TRAVA,
} from "@decidas/core/mac";
import { pegarTrava } from "@decidas/core/trava";

/*
 * Worker falso: fala o mesmo protocolo do worker de verdade, sem banco, sem
 * Keychain e sem Fonte nenhuma. Usado nos testes do supervisor e pra ver o app
 * rodando (DECIDAS_MAC_WORKER). Comportamento controlado por variáveis:
 *
 *   FALSO_REGISTRO     arquivo onde anota o que recebeu (uma linha por evento)
 *   FALSO_SAIDA        sai na hora com este código (ex.: 78)
 *   FALSO_CAI_APOS_MS  cai (código 1) depois deste tempo
 *   FALSO_MUDO         "1": avisa que subiu e depois nunca responde ping
 *                      (worker travado); "tudo": nem avisa que subiu
 *   FALSO_SAIDA_MS     ao receber SIGTERM, demora este tempo pra sair
 *   FALSO_TEIMOSO      "1": ignora SIGTERM
 *   FALSO_ATRASO_MS    demora este tempo pra ficar pronto (Node lento pra subir);
 *                      até lá não responde nada
 *   FALSO_PROBLEMA     "fonte:motivo" reportado como problema
 *   FALSO_LER_MS       quanto dura o "Ler agora" (padrão 1500)
 */

const env = process.env;
const registrar = (evento: string) => {
	if (env.FALSO_REGISTRO)
		appendFileSync(env.FALSO_REGISTRO, `${process.pid} ${evento}\n`);
};

if (env.FALSO_SAIDA) {
	registrar(`saida ${env.FALSO_SAIDA}`);
	process.exit(Number(env.FALSO_SAIDA));
}

if (env[VAR_TRAVA]) {
	const t = pegarTrava(env[VAR_TRAVA]);
	if (!t.ok) {
		registrar("trava_ocupada");
		process.exit(SAIDA_WORKER.outroWorker);
	}
	process.on("exit", () => t.trava.soltar());
}

const [fonte, motivo] = (env.FALSO_PROBLEMA ?? "").split(":");
const estado: EstadoWorker = {
	pausado: env[VAR_PAUSADO] === "1",
	lendo: false,
	ultimaLeituraEm: new Date().toISOString(),
	problemas: fonte && motivo ? [{ fonte, motivo }] : [],
};

const enviar = (m: DoWorker) => {
	if (process.connected) process.send?.(m);
};

registrar(`subiu pausado=${estado.pausado}`);
let pronto = false;
process.on("message", (m) => {
	if (!ehDoApp(m)) return;
	if (m.tipo !== "ping") registrar(m.tipo);
	switch (m.tipo) {
		case "ping":
			if (pronto && env.FALSO_MUDO !== "1")
				enviar({ tipo: "pong", id: m.id, estado: { ...estado } });
			return;
		case "pausar":
			estado.pausado = true;
			return;
		case "retomar":
			estado.pausado = false;
			return;
		case "ler-agora":
			if (estado.pausado) return;
			estado.lendo = true;
			setTimeout(
				() => {
					estado.lendo = false;
					estado.ultimaLeituraEm = new Date().toISOString();
				},
				Number(env.FALSO_LER_MS ?? 1500),
			);
			return;
	}
});

let saindo = false;
const sair = () => {
	if (saindo) return;
	saindo = true;
	registrar("sigterm");
	setTimeout(
		() => {
			registrar("saiu");
			process.exit(0);
		},
		Number(env.FALSO_SAIDA_MS ?? 0),
	);
};
process.on("SIGTERM", () => {
	if (env.FALSO_TEIMOSO === "1") registrar("ignorou_sigterm");
	else sair();
});
process.on("disconnect", sair);

if (env.FALSO_CAI_APOS_MS)
	setTimeout(() => {
		registrar("caiu");
		process.exit(1);
	}, Number(env.FALSO_CAI_APOS_MS));

// Mantém vivo; o worker de verdade tem os laços de leitura.
setInterval(() => {}, 60_000);
setTimeout(
	() => {
		pronto = true;
		if (env.FALSO_MUDO !== "tudo")
			enviar({ tipo: "pronto", estado: { ...estado } });
	},
	Number(env.FALSO_ATRASO_MS ?? 0),
);
