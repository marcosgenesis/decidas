import {
	concluirChat,
	falharChat,
	falharChatsInterrompidos,
	proximoChat,
} from "@decidas/core/central/milagre";
import type { Db } from "@decidas/core/db";
import {
	casaSchema,
	enviadoSchema,
	linkDoChat,
	mensagemDoChat,
	modelosSchema,
} from "@decidas/core/milagre";
import { log } from "../log.ts";
import { FalhaMilagre, type RodarMilagre, rodarMilagre } from "./cli.ts";

/*
 * Abre no Milagre os Chats pedidos na Central. O texto da Pendência foi escrito
 * por outra pessoa, então o agente começa sempre pedindo licença ("ask"): ler
 * uma mensagem mal-intencionada não pode virar comando neste Mac.
 */

export class AbridorDeChats {
	readonly #rodar: RodarMilagre;
	#comecou = false;

	constructor(rodar: RodarMilagre = rodarMilagre) {
		this.#rodar = rodar;
	}

	/** Um por vez. Devolve se abriu algum. */
	async ciclo(db: Db, agora = new Date()): Promise<boolean> {
		if (!this.#comecou) {
			await falharChatsInterrompidos(db);
			this.#comecou = true;
		}
		const pedido = await proximoChat(db, agora);
		if (!pedido) return false;
		try {
			const link = await this.#abrir(pedido.id, pedido.pendencia);
			await concluirChat(db, pedido.id, link);
			log("chat.aberto", { chat: pedido.id });
			return true;
		} catch (e) {
			const erro = e instanceof Error ? e.message : String(e);
			log("chat.falhou", { chat: pedido.id, erro: erro.slice(0, 300) });
			await falharChat(
				db,
				pedido.id,
				!(e instanceof FalhaMilagre)
					? "O Milagre mudou o formato da resposta"
					: e.incerta
						? `${erro}. Confira lá se o Chat abriu`
						: erro,
			);
			return false;
		}
	}

	async #abrir(
		id: string,
		p: Parameters<typeof mensagemDoChat>[0],
	): Promise<string> {
		const [casa, modelos] = await Promise.all([
			this.#rodar(["chats", "ensure"]).then((x) => casaSchema.parse(x)),
			this.#rodar(["agent", "models"]).then((x) => modelosSchema.parse(x)),
		]);
		const pasta = Object.values(casa.state.worktrees).find(
			(w) => w.path === casa.path,
		);
		if (!pasta) throw new FalhaMilagre("Não achei onde abrir o Chat");
		const modelo =
			modelos.claude.find((m) => m.recommended) ?? modelos.claude[0];
		const enviado = await this.#rodar(["chat", "send"], {
			projectPath: casa.path,
			worktreeId: pasta.id,
			sessionId: null,
			clientMessageId: id,
			images: [],
			files: [],
			provider: "claude",
			model: modelo?.id,
			permissionMode: "ask",
			...mensagemDoChat(p),
		});
		const r = enviadoSchema.safeParse(enviado);
		if (!r.success)
			throw new FalhaMilagre("Não entendi a resposta do Milagre", true);
		return linkDoChat(casa.path, r.data.sessionId);
	}
}
