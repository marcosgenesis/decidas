import { afterEach, expect, it, vi } from "vitest";
import { ApiSlack } from "./api.ts";

afterEach(() => vi.unstubAllGlobals());

it("umaVez: erro do servidor não repete o envio", async () => {
	const fetch = vi.fn(async () => new Response("", { status: 503 }));
	vi.stubGlobal("fetch", fetch);
	await expect(
		new ApiSlack("t").chamar(
			"chat.postMessage",
			{},
			{ post: true, umaVez: true },
		),
	).rejects.toThrow("http_503");
	expect(fetch).toHaveBeenCalledTimes(1);
});
