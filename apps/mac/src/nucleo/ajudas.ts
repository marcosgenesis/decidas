import type { DadosAjuda } from "../ui/ajuda.ts";

/* Textos curtos das janelas de ajuda. Um passo por linha, sem jargão. */

export type TipoAjuda = "claude-ausente" | "claude-deslogado" | "migrar";

export const PAGINA_DE_INSTALACAO = "https://code.claude.com/docs/en/setup";

export const AJUDAS: Record<TipoAjuda, DadosAjuda> = {
	"claude-ausente": {
		titulo: "Falta o Claude Code",
		texto:
			"É ele que separa o que é Pendência, usando a sua assinatura do Claude.",
		passos: [
			"Abra a página oficial da Anthropic e instale o Claude Code.",
			"Entre com a sua conta Claude.",
			"Volte aqui e toque em Já instalei.",
		],
		botoes: [
			{
				rotulo: "Abrir a página da Anthropic",
				acao: "abrir-instalacao",
				externo: true,
			},
			{ rotulo: "Já instalei", acao: "conferir-claude" },
		],
		aviso:
			"Hoje a instalação oficial pede um comando no Terminal. A página mostra qual.",
	},
	"claude-deslogado": {
		titulo: "Entre no Claude Code",
		texto:
			"Ele está sem login. Sem ele eu leio, mas não separo o que é Pendência.",
		passos: [
			"Toque em Entrar com a conta Claude.",
			"No navegador, entre na página da Anthropic.",
			"Volte aqui. Eu confiro sozinho.",
		],
		botoes: [
			{
				rotulo: "Entrar com a conta Claude",
				acao: "entrar-claude",
				externo: true,
			},
			{ rotulo: "Já entrei", acao: "conferir-claude" },
		],
		aviso:
			"O login é todo na página da Anthropic. O Decidas nunca vê a sua senha.",
	},
	migrar: {
		titulo: "Worker antigo encontrado",
		texto:
			"O worker do launchd ainda está lendo. Dois lendo juntos repetem Pendências, então eu espero.",
		passos: [
			"Abra o Terminal na pasta do Decidas.",
			"Rode: sh apps/worker/launchd/instalar.sh --remover",
			"Volte aqui. Eu assumo sozinho em até 30 s.",
		],
		botoes: [
			{ rotulo: "Conferir de novo", acao: "conferir-launchd" },
			{ rotulo: "Agora não", acao: "fechar" },
		],
		aviso:
			"Passo a passo completo em docs/MIGRAR-DO-LAUNCHD.md. Nesta versão eu não desligo nada sozinho.",
	},
};
