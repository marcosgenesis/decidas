/** Log em linha única com horário; nunca recebe segredo nem corpo de mensagem. */
export function log(evento: string, dados: Record<string, unknown> = {}) {
	console.log(
		JSON.stringify({ em: new Date().toISOString(), evento, ...dados }),
	);
}
