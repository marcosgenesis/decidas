import type { RegistroPendencia } from "./memoria.ts";

const H = 60 * 60 * 1000;

/** Pendências de demonstração, com datas relativas a `agora`. */
export function pendenciasDemo(agora: Date): RegistroPendencia[] {
	const ha = (h: number) => new Date(agora.getTime() - h * H);
	const daqui = (h: number) => new Date(agora.getTime() + h * H);
	const base = {
		status: "aberta" as const,
		adiadaAte: null,
		cobrancas: 0,
		ultimaCobranca: null,
		respostaSuspeita: null,
		resolvidaEm: null,
		vip: false,
		prazo: null,
	};
	const lista: RegistroPendencia[] = [
		{
			...base,
			id: "demo-linear",
			tipo: "pedido",
			titulo: "Corrigir o total errado no carrinho",
			trecho:
				"Quando o cupom é removido, o total continua com o desconto. Acontece só no app.",
			fonte: "linear",
			conversaId: "demo-linear:APP-142",
			mensagemId: "demo-linear:APP-142:1",
			canal: "APP-142",
			link: "https://linear.app",
			pessoa: "Acme",
			rascunhos: [],
			criadaEm: ha(5),
		},
		{
			...base,
			id: "demo-suspeita",
			status: "suspeita",
			tipo: "pedido",
			titulo: "Enviar o contrato revisado",
			trecho: "Consegue me mandar o contrato revisado com as cláusulas novas?",
			fonte: "telegram",
			conversaId: "1001",
			mensagemId: "51",
			canal: "Conversa privada",
			pessoa: "Rafael Costa",
			respostaSuspeita: "vou ver isso amanhã cedo",
			rascunhos: ["Rafael, te mando amanhã até 10h."],
			criadaEm: ha(2),
		},
		{
			...base,
			id: "demo-promessa",
			tipo: "promessa",
			titulo: "Mandar o link do curso de Figma pra Maria",
			trecho:
				"Você: “amanhã te mando o link daquele curso de Figma que eu fiz”",
			fonte: "telegram",
			conversaId: "1002",
			mensagemId: "88",
			canal: "Conversa privada",
			pessoa: "Maria Souza",
			prazo: ha(20),
			rascunhos: [
				"Maria, desculpa a demora! Te mando o link ainda hoje à noite.",
				"Oi Maria! O curso é o “Figma do Zero”, vou achar o link e já te passo.",
			],
			criadaEm: ha(48),
		},
		{
			...base,
			id: "demo-nf",
			tipo: "pedido",
			titulo: "Enviar a nota fiscal de dezembro",
			trecho:
				"Bom dia! Preciso da nota fiscal referente a dezembro até o fim do dia pra fechar a competência. Obrigada!",
			fonte: "gmail",
			conversaId: "18c2f0a1b",
			mensagemId: "18c2f0a1b",
			canal: "NF dezembro — pendente",
			pessoa: "Carla Mendes",
			prazo: daqui(6),
			rascunhos: [
				"Carla, emito hoje até as 17h e te encaminho.",
				"Oi Carla! Consegue me dar até amanhã? Estou aguardando o valor final do cliente.",
			],
			criadaEm: ha(120),
		},
		{
			...base,
			id: "demo-churn",
			tipo: "pedido",
			titulo: "Mandar o relatório de churn de novembro",
			trecho:
				"Consegue me mandar o relatório de churn de novembro até sexta? Quero levar pra reunião de board.",
			fonte: "telegram",
			conversaId: "1003",
			mensagemId: "412",
			canal: "Conversa privada",
			pessoa: "Ana Ribeiro",
			vip: true,
			prazo: daqui(96),
			cobrancas: 1,
			ultimaCobranca: {
				trecho: "e aí, conseguiu olhar o relatório?",
				em: ha(16),
			},
			rascunhos: [
				"Oi Ana! Tô fechando os números, te mando até quinta à tarde.",
				"Ana, consigo te mandar amanhã cedo. Quer que eu inclua o recorte por plano?",
				"Oi! Vou precisar até sexta de manhã, tudo bem pra você?",
			],
			criadaEm: ha(72),
		},
		{
			...base,
			id: "demo-churrasco",
			tipo: "decisao",
			titulo: "Confirmar presença no churrasco de sábado",
			trecho:
				"Bora no churrasco sábado lá em casa? Confirma até quarta pra eu ver a carne.",
			fonte: "telegram",
			conversaId: "1004",
			mensagemId: "77",
			canal: "Conversa privada",
			pessoa: "Lucas Ferreira",
			rascunhos: [
				"Bora! Conta comigo, levo a cerveja.",
				"Esse sábado não vou conseguir, mas na próxima tô dentro.",
			],
			criadaEm: ha(6),
		},
		{
			...base,
			id: "demo-kickoff",
			tipo: "decisao",
			titulo: "Escolher o horário do kickoff com a Lumen",
			trecho:
				"Pra gente fechar a agenda do kickoff: fica melhor terça às 14h ou segunda às 10h?",
			fonte: "gmail",
			conversaId: "18c2e9d77",
			mensagemId: "18c2e9d77",
			canal: "Kickoff — projeto Atlas",
			pessoa: "João Martins",
			rascunhos: [
				"Terça às 14h fica ótimo pra mim.",
				"Prefiro segunda às 10h.",
				"Nenhum dos dois funciona pra mim. Pode ser segunda à tarde?",
			],
			criadaEm: ha(24),
		},
		{
			...base,
			id: "demo-pr",
			tipo: "pedido",
			titulo: "Revisar o PR #482 do novo checkout",
			trecho:
				"@você consegue revisar o PR #482 do checkout hoje? Queria subir amanhã.",
			fonte: "telegram",
			conversaId: "-100200",
			mensagemId: "9031",
			canal: "Grupo Squad Pagamentos",
			pessoa: "Pedro Alves",
			rascunhos: [
				"Consigo sim, olho depois do almoço.",
				"Hoje fica apertado, pode ser amanhã cedo?",
			],
			criadaEm: ha(4),
		},
	];
	// Na demonstração, o contato na Fonte é o próprio nome.
	return lista.map((r) => ({ ...r, contatoId: r.pessoa }));
}
