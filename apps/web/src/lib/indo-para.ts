import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";

/**
 * A página para onde você está indo, enquanto ela carrega; null parado.
 *
 * Vem dos eventos do router e não do estado dele: na primeira visita a uma
 * tela, o router troca de página dentro de uma transição do React, e a tela
 * antiga fica congelada até a nova chegar. Estado próprio atualiza na hora.
 * As atualizações periódicas (router.invalidate) não mudam o caminho e não
 * contam.
 */
export function useIndoPara(): string | null {
	const router = useRouter();
	const [indo, setIndo] = useState<string | null>(null);
	useEffect(() => {
		const saiu = router.subscribe("onBeforeNavigate", (e) => {
			if (e.pathChanged) setIndo(e.toLocation.pathname);
		});
		const chegou = router.subscribe("onResolved", () => setIndo(null));
		return () => {
			saiu();
			chegou();
		};
	}, [router]);
	return indo;
}
