import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		// Os testes montam datas no fuso local; o do usuário é este (fuso.ts).
		env: { TZ: "America/Sao_Paulo" },
		include: ["packages/*/src/**/*.test.ts", "apps/*/src/**/*.test.ts"],
	},
});
