import { cn } from "#/lib/cn";

export function Progresso({
	valor,
	className,
}: {
	valor: number;
	className?: string;
}) {
	const pct = Math.max(0, Math.min(100, valor));
	return (
		<div
			className={cn(
				"h-1.5 overflow-hidden rounded-full bg-bg-soft-200",
				className,
			)}
			role="progressbar"
			aria-valuenow={Math.round(pct)}
			aria-valuemin={0}
			aria-valuemax={100}
		>
			<div
				className="h-full rounded-full bg-information-base transition-[width] duration-300 ease-out"
				style={{ width: `${pct}%` }}
			/>
		</div>
	);
}
