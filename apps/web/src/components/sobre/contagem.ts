import { ATRASO_ENVIO_MS } from "@decidas/core/central";
import { useCallback, useEffect, useState } from "react";

export const SEGUNDOS = ATRASO_ENVIO_MS / 1000;

/** Segundos até a resposta "sair": null parada, 0 saiu. */
export function useContagem() {
	const [restam, setRestam] = useState<number | null>(null);

	useEffect(() => {
		if (!restam) return;
		const timer = setTimeout(() => setRestam(restam - 1), 1000);
		return () => clearTimeout(timer);
	}, [restam]);

	const iniciar = useCallback(() => setRestam(SEGUNDOS), []);
	const parar = useCallback(() => setRestam(null), []);

	return { restam, iniciar, parar };
}
