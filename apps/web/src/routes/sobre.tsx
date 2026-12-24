import { createFileRoute, redirect } from "@tanstack/react-router";

/** A apresentação já morou aqui; agora é a raiz. */
export const Route = createFileRoute("/sobre")({
	beforeLoad: () => {
		throw redirect({ to: "/" });
	},
});
