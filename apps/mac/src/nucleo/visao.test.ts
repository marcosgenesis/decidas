import type { EstadoWorker } from "@decidas/core/mac";
import { describe, expect, it } from "vitest";
import type { EstadoSupervisor } from "./supervisor.ts";
import { type EntradaVisao, haQuanto, visaoDoMenu } from "./visao.ts";

const AGORA = Date.parse("2026-12-24T14:32:00Z");
const worker = (w: Partial<EstadoWorker> = {}): EstadoWorker => ({
	pausado: false,
	lendo: false,
	ultimaLeituraEm: new Date(AGORA - 30_000).toISOString(),
	problemas: [],
	...w,
});
const sup = (s: Partial<EstadoSupervisor> = {}): EstadoSupervisor => ({
	fase: "rodando",
	worker: worker(),
	ultimoSinalEm: AGORA - 1_000,
	quedas: 0,
	proximaTentativaEm: null,
	motivo: null,
	pausado: false,
	...s,
});
const entrada = (e: Partial<EntradaVisao> = {}): EntradaVisao => ({
	supervisor: sup(),
	conta: { nome: "Pessoa de Teste", email: "pessoa@exemplo.com" },
	claude: { tipo: "logado", caminho: "/x/claude" },
	launchd: { carregado: false, pid: null, instalado: false },
	agora: AGORA,
	silencioMaxMs: 30_000,
	...e,
});

describe("o que o menu mostra", () => {
	it("verde só com o worker respondendo", () => {
		const v = visaoDoMenu(entrada());
		expect(v).toMatchObject({
			cor: "verde",
			titulo: "Lendo suas mensagens",
			detalhe: "Última leitura agora há pouco",
			podeLerAgora: true,
		});
	});

	it("sem sinal recente não é verde, mesmo com a fase rodando", () => {
		const v = visaoDoMenu(
			entrada({ supervisor: sup({ ultimoSinalEm: AGORA - 60_000 }) }),
		);
		expect(v.cor).toBe("laranja");
		expect(v.titulo).toBe("O leitor não responde");
		expect(v.podeLerAgora).toBe(false);
	});

	it("pausado é cinza e não deixa ler agora", () => {
		const v = visaoDoMenu(
			entrada({
				supervisor: sup({ pausado: true, worker: worker({ pausado: true }) }),
			}),
		);
		expect(v).toMatchObject({
			cor: "cinza",
			titulo: "Leitura pausada",
			detalhe: "O que chegar eu leio quando você retomar",
			podeLerAgora: false,
			pausado: true,
		});
	});

	it("lendo agora", () => {
		const v = visaoDoMenu(
			entrada({ supervisor: sup({ worker: worker({ lendo: true }) }) }),
		);
		expect(v).toMatchObject({
			cor: "verde",
			titulo: "Lendo agora",
			podeLerAgora: false,
			lendoAgora: true,
		});
	});

	it("Fonte com problema é laranja; as outras continuam", () => {
		const v = visaoDoMenu(
			entrada({
				supervisor: sup({
					worker: worker({
						problemas: [{ fonte: "telegram", motivo: "O login expirou" }],
					}),
				}),
			}),
		);
		expect(v).toMatchObject({
			cor: "laranja",
			titulo: "O Telegram precisa de você",
			detalhe: "O login expirou. As outras Fontes continuam",
		});
	});

	it("worker do launchd ligado vem antes de tudo (menos a conta)", () => {
		const v = visaoDoMenu(
			entrada({
				launchd: { carregado: true, pid: 42, instalado: true },
				supervisor: sup({ fase: "bloqueado", worker: null }),
			}),
		);
		expect(v).toMatchObject({
			cor: "laranja",
			titulo: "Worker antigo encontrado",
			botao: { acao: "como-migrar" },
		});
	});

	it("sem conta pede pra ligar o Mac", () => {
		const v = visaoDoMenu(entrada({ conta: null }));
		expect(v.botao).toEqual({ rotulo: "Ligar este Mac", acao: "ligar-mac" });
		expect(v.cor).toBe("laranja");
	});

	it("Claude Code ausente ou deslogado vira problema com o caminho certo", () => {
		expect(
			visaoDoMenu(entrada({ claude: { tipo: "ausente" } })).botao.rotulo,
		).toBe("Ver como instalar");
		expect(
			visaoDoMenu(entrada({ claude: { tipo: "deslogado", caminho: "/x" } })),
		).toMatchObject({ cor: "laranja", botao: { acao: "entrar-claude" } });
		// Indeterminado não é problema nem ok inventado: segue o worker.
		expect(
			visaoDoMenu(
				entrada({
					claude: { tipo: "indeterminado", caminho: "/x", motivo: "?" },
				}),
			).cor,
		).toBe("verde");
	});

	it("caiu: mostra quando tenta de novo", () => {
		const v = visaoDoMenu(
			entrada({
				supervisor: sup({
					fase: "esperando",
					worker: null,
					proximaTentativaEm: AGORA + 4_000,
				}),
			}),
		);
		expect(v).toMatchObject({
			cor: "laranja",
			titulo: "O leitor caiu",
			detalhe: "Tento de novo em 4 s",
		});
	});

	it("sem configuração e iniciando", () => {
		expect(
			visaoDoMenu(
				entrada({
					supervisor: sup({ fase: "sem-configuracao", worker: null }),
				}),
			).titulo,
		).toBe("Falta conectar ao Decidas");
		expect(
			visaoDoMenu(
				entrada({ supervisor: sup({ fase: "iniciando", worker: null }) }),
			).cor,
		).toBe("cinza");
	});

	it("há quanto tempo foi a última leitura", () => {
		expect(haQuanto(null, AGORA)).toBe("Ainda terminando a primeira leitura");
		expect(haQuanto(new Date(AGORA - 5 * 60_000).toISOString(), AGORA)).toBe(
			"Última leitura há 5 min",
		);
		expect(haQuanto(new Date(AGORA - 3 * 3_600_000).toISOString(), AGORA)).toBe(
			"Última leitura há 3 h",
		);
	});
});
