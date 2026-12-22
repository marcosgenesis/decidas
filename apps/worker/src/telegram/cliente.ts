import { TelegramClient } from "telegram";
import { LogLevel } from "telegram/extensions/Logger.js";
import { StringSession } from "telegram/sessions/index.js";
import { lerSegredo } from "../segredos.ts";

export class SemCredenciaisTelegram extends Error {
	constructor() {
		super(
			"api_id/api_hash do Telegram ausentes no Keychain (veja docs/spikes.md 0.2)",
		);
	}
}

/** Cliente MTProto da conta do usuário, com credenciais e sessão do Keychain. */
export function criarClienteTelegram(
	sessao = lerSegredo("telegram.sessao") ?? "",
): TelegramClient {
	const apiId = Number(lerSegredo("telegram.api_id"));
	const apiHash = lerSegredo("telegram.api_hash");
	if (!apiId || !apiHash) throw new SemCredenciaisTelegram();
	const cliente = new TelegramClient(
		new StringSession(sessao),
		apiId,
		apiHash,
		{
			connectionRetries: 5,
			autoReconnect: true,
			// Espera sozinho FloodWaits curtos; maiores viram erro do ciclo.
			floodSleepThreshold: 120,
			deviceModel: "Decidas",
			appVersion: "0.1",
			systemVersion: "macOS",
			langCode: "pt",
			systemLangCode: "pt-BR",
		},
	);
	cliente.setLogLevel(LogLevel.ERROR);
	return cliente;
}
