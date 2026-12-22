import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";

/** Ícone Hugeicons (stroke rounded) no tamanho do AlignUI. */
export function Icone({
	icon,
	size = 20,
	className,
}: {
	icon: IconSvgElement;
	size?: number;
	className?: string;
}) {
	return (
		<HugeiconsIcon
			icon={icon}
			size={size}
			strokeWidth={1.5}
			className={className}
			aria-hidden
		/>
	);
}
