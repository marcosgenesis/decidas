import type { IconSvgElement } from "@hugeicons/react";
import type { VariantProps } from "tailwind-variants";
import { tv } from "#/lib/cn";
import { Icone } from "./icone";

const badge = tv({
	base: "inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-label-xs leading-none [&>svg]:-mx-1",
	variants: {
		cor: {
			informacao: "bg-information-lighter text-information-base",
			destaque: "bg-feature-lighter text-feature-base",
			erro: "bg-error-lighter text-error-base",
			aviso: "bg-warning-lighter text-warning-base",
			vip: "bg-away-light text-away-dark",
			neutro: "bg-faded-lighter text-faded-base",
			sucesso: "bg-success-lighter text-success-base",
		},
	},
	defaultVariants: { cor: "neutro" },
});

export function Badge({
	cor,
	icone,
	children,
}: VariantProps<typeof badge> & {
	icone?: IconSvgElement;
	children: React.ReactNode;
}) {
	return (
		<span className={badge({ cor })}>
			{icone && <Icone icon={icone} size={16} />}
			{children}
		</span>
	);
}
