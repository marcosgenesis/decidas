/*
 * Simula a Varredura Inicial do Gmail sem gravar nada (só contagens).
 * Uso: pnpm --filter @decidas/worker gmail:simular [dias]
 */
import {
	filtrarVarreduraPorConversa,
	type MensagemGmail,
	normalizarGmail,
} from "@decidas/core/gmail";
import { prefiltrar } from "@decidas/core/triagem";
import { ApiGmail } from "./api.ts";

const dias = Number(process.argv[2] ?? 14);
const api = new ApiGmail();
const inicio = Date.now();
const { emailAddress } = await api.chamar<{ emailAddress: string }>("/profile");
const ids: string[] = [];
let pagina: string | undefined;
do {
	const r = await api.chamar<{
		messages?: { id: string }[];
		nextPageToken?: string;
	}>(
		`/messages?${new URLSearchParams({ q: `newer_than:${dias}d -in:chats -in:spam -in:trash -in:drafts`, maxResults: "500", ...(pagina ? { pageToken: pagina } : {}) })}`,
	);
	ids.push(...(r.messages ?? []).map((m) => m.id));
	pagina = r.nextPageToken;
} while (pagina && ids.length < 1500);

const ms: MensagemGmail[] = [];
for (let i = 0; i < ids.length; i += 5)
	ms.push(
		...(await Promise.all(
			ids
				.slice(i, i + 5)
				.map((id) => api.chamar<MensagemGmail>(`/messages/${id}?format=full`)),
		)),
	);
const normais = filtrarVarreduraPorConversa(
	ms.map((m) => normalizarGmail(m, emailAddress)),
);
const ctx = {
	conversasComPendencia: new Set<string>(),
	conversasIgnoradas: new Set<string>(),
};
const contagem: Record<string, number> = {};
for (const m of normais) {
	const v = prefiltrar(m, ctx);
	const k = v.passa ? "passa" : v.motivo;
	contagem[k] = (contagem[k] ?? 0) + 1;
}
console.log(
	JSON.stringify(
		{
			dias,
			segundos: Math.round((Date.now() - inicio) / 1000),
			emails: ids.length,
			aposVarredura: normais.length,
			preFiltro: contagem,
			lotesDeTriagem: Math.ceil((contagem.passa ?? 0) / 30),
		},
		null,
		2,
	),
);
