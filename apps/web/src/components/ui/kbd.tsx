import { cn } from "#/lib/cn";

/** Atalho de teclado. `inverso` para dentro de botão primário. */
export function Kbd({
	children,
	inverso,
	className,
}: {
	children: React.ReactNode;
	inverso?: boolean;
	className?: string;
}) {
	return (
		<kbd
			className={cn(
				// No celular não tem teclado: o atalho só ocuparia espaço.
				"inline-flex h-5 items-center rounded max-md:hidden px-1.5 font-sans text-label-xs tracking-[0.04em]",
				inverso
					? "bg-white/16 text-static-white"
					: "bg-bg-white-0 text-text-soft-400 ring-1 ring-inset ring-stroke-soft-200",
				className,
			)}
		>
			{children}
		</kbd>
	);
}
