import type { ComponentPropsWithRef } from "react";
import type { VariantProps } from "tailwind-variants";
import { tv } from "#/lib/cn";

export const botao = tv({
	base: [
		"relative inline-flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap text-label-sm outline-none",
		"transition-[background-color,color,box-shadow,transform] duration-200 ease-out active:scale-[0.97]",
		"disabled:pointer-events-none disabled:opacity-50 [&>svg]:-mx-1",
	],
	variants: {
		variante: {
			primario:
				"bg-primary-base text-static-white hover:bg-primary-darker focus-visible:shadow-button-primary-focus",
			secundario:
				"bg-secondary-base text-text-strong-950 hover:bg-secondary-darker focus-visible:shadow-button-important-focus",
			contorno: [
				"bg-bg-white-0 text-text-sub-600 shadow-regular-xs ring-1 ring-inset ring-stroke-soft-200",
				"hover:bg-bg-weak-50 hover:text-text-strong-950 hover:shadow-none hover:ring-transparent",
				"focus-visible:text-text-strong-950 focus-visible:shadow-button-important-focus focus-visible:ring-stroke-strong-950",
			],
			fantasma: [
				"bg-transparent text-text-sub-600 hover:bg-bg-weak-50 hover:text-text-strong-950",
				"focus-visible:bg-bg-white-0 focus-visible:text-text-strong-950 focus-visible:shadow-button-important-focus",
				"focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-stroke-strong-950",
			],
			link: "bg-transparent text-primary-darker hover:bg-primary-alpha-10 focus-visible:shadow-button-primary-focus",
		},
		tamanho: {
			md: "h-10 gap-3 rounded-10 px-3.5",
			sm: "h-9 gap-3 rounded-lg px-3",
			xs: "h-8 gap-2.5 rounded-lg px-2.5",
			link: "h-7 gap-1 rounded-lg px-2 [&>svg]:mx-0",
			icone: "size-8 rounded-lg [&>svg]:mx-0",
		},
	},
	defaultVariants: { variante: "primario", tamanho: "md" },
});

export type BotaoProps = ComponentPropsWithRef<"button"> &
	VariantProps<typeof botao>;

export function Botao({
	variante,
	tamanho,
	className,
	type = "button",
	...props
}: BotaoProps) {
	return (
		<button
			type={type}
			className={botao({ variante, tamanho, className })}
			{...props}
		/>
	);
}
