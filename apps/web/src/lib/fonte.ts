import type { TipoFonte } from "@decidas/core";

/** Cor do pontinho de cada Fonte (tokens em styles.css). */
export const COR_FONTE: Record<TipoFonte, string> = {
	telegram: "bg-telegram",
	gmail: "bg-gmail",
	slack: "bg-slack",
	linear: "bg-linear",
};
