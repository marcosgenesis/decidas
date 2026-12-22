const CORES = [
	"bg-information-light text-information-dark",
	"bg-feature-light text-feature-dark",
	"bg-away-light text-away-dark",
	"bg-verified-light text-verified-dark",
	"bg-error-light text-error-dark",
	"bg-success-light text-success-dark",
];

/** Cor estável por nome, pra mesma pessoa sempre ter o mesmo avatar. */
function corDe(nome: string) {
	let h = 0;
	for (const c of nome) h = (h * 31 + c.charCodeAt(0)) >>> 0;
	return CORES[h % CORES.length];
}

export const iniciais = (nome: string) =>
	nome
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((p) => p[0])
		.join("")
		.toUpperCase();

export function Avatar({ nome }: { nome: string }) {
	return (
		<span
			className={`flex size-8 shrink-0 items-center justify-center rounded-full text-label-sm ${corDe(nome)}`}
			aria-hidden
		>
			{iniciais(nome)}
		</span>
	);
}
