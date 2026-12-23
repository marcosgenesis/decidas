import { cn } from "#/lib/cn";

/** Liga e desliga. O rótulo é de quem usa. */
export function Chave({
	ligada,
	onMudar,
	disabled,
	...rotulo
}: {
	ligada: boolean;
	onMudar: (ligada: boolean) => void;
	disabled?: boolean;
} & ({ "aria-label": string } | { "aria-labelledby": string })) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={ligada}
			disabled={disabled}
			onClick={() => onMudar(!ligada)}
			className={cn(
				"relative inline-flex h-5 w-8 shrink-0 cursor-pointer items-center rounded-full p-0.5 outline-none transition-colors duration-200 ease-out after:absolute after:-inset-3 focus-visible:shadow-button-primary-focus disabled:pointer-events-none disabled:opacity-50",
				ligada
					? "bg-primary-base hover:bg-primary-darker"
					: "bg-bg-soft-200 hover:bg-bg-sub-300",
			)}
			{...rotulo}
		>
			<span
				className={cn(
					"size-4 rounded-full bg-static-white shadow-regular-xs transition-transform duration-200 ease-out",
					ligada && "translate-x-3",
				)}
			/>
		</button>
	);
}
