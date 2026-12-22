/*
 * Simula a Varredura Inicial sem gravar nada: mostra quantas mensagens
 * iriam para a triagem (só contagens, nunca conteúdo).
 *
 * Uso: pnpm --filter @decidas/worker telegram:simular [dias]
 */
import { prefiltrar } from "@decidas/core/triagem";
import { criarClienteTelegram } from "./cliente.ts";
import { coletar } from "./conector.ts";

const dias = Number(
	process.argv[2] ?? process.env.DECIDAS_VARREDURA_DIAS ?? 14,
);
const cliente = criarClienteTelegram();
await cliente.connect();
const eu = (await cliente.getMe()).id.toString();
const inicio = Date.now();
const coleta = await coletar(cliente, {
	desde: new Date(Date.now() - dias * 24 * 60 * 60 * 1000),
	cursor: {},
	ignorarRespondidas: true,
	eu,
});

const ctx = {
	conversasComPendencia: new Set<string>(),
	conversasIgnoradas: new Set<string>(),
};
const contagem: Record<string, number> = {};
const conversasQuePassam = new Set<string>();
for (const m of coleta.mensagens) {
	const v = prefiltrar(m, ctx);
	const k = v.passa ? "passa" : v.motivo;
	contagem[k] = (contagem[k] ?? 0) + 1;
	if (v.passa) conversasQuePassam.add(m.origem.conversaId);
}
console.log(
	JSON.stringify(
		{
			dias,
			segundos: Math.round((Date.now() - inicio) / 1000),
			chatsLidos: coleta.chatsLidos,
			mensagensAposVarredura: coleta.mensagens.length,
			preFiltro: contagem,
			conversasComAlgoParaTriar: conversasQuePassam.size,
			lotesDeTriagem: Math.ceil((contagem.passa ?? 0) / 30),
		},
		null,
		2,
	),
);
await cliente.destroy();
process.exit(0);
