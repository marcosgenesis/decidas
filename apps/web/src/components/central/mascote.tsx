import type { AvatarState } from "open-bot-avatar";
import { type MountedAvatar, mountAvatar } from "open-bot-avatar/dom";
import { useEffect, useRef, useState } from "react";
import { cn } from "#/lib/cn";
import definicao from "./decidas.json";

export function Mascote({
	estado = "idle",
	className,
}: {
	estado?: AvatarState;
	className?: string;
}) {
	const host = useRef<HTMLSpanElement>(null);
	const avatar = useRef<MountedAvatar | null>(null);
	const [saudacao, setSaudacao] = useState(0);

	useEffect(() => {
		if (!host.current) return;
		const bot = mountAvatar(host.current, {
			definition: { ...definicao, version: 1 },
			color: "#C5FA00",
			eyeColor: "#0B0B0B",
			renderer: "scene",
			followPointer: true,
			label: "",
		});
		avatar.current = bot;
		return () => {
			bot.destroy();
			avatar.current = null;
		};
	}, []);

	useEffect(() => {
		if (!saudacao) return;
		const timer = setTimeout(() => setSaudacao(0), 1800);
		return () => clearTimeout(timer);
	}, [saudacao]);

	useEffect(() => {
		avatar.current?.update({
			state: saudacao ? "done" : estado,
			mood: saudacao || estado === "done" ? "happy" : "neutral",
		});
	}, [estado, saudacao]);

	return (
		<button
			type="button"
			aria-label="Cumprimentar o mascote do Decidas"
			className={cn(
				"size-10 shrink-0 cursor-pointer rounded-lg focus-visible:outline-primary-base",
				className,
			)}
			onClick={() => setSaudacao((n) => n + 1)}
		>
			<span
				ref={host}
				aria-hidden="true"
				className="mascote block size-full empty:bg-[url('/decidas-avatar.svg')] empty:bg-contain"
			/>
		</button>
	);
}
