import { useIndoPara } from "#/lib/indo-para";

/**
 * Faixa fina no topo enquanto a próxima tela carrega. Só aparece se a troca
 * passar de um instante (o atraso fica no CSS), pra não piscar à toa.
 */
export function Carregando() {
	if (!useIndoPara()) return null;
	return (
		<div
			role="progressbar"
			aria-label="Carregando"
			className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden"
		>
			<div className="h-full w-1/3 animate-carregando rounded-full bg-primary-base" />
		</div>
	);
}
