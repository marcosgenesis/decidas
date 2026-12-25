import {
	cpSync,
	mkdirSync,
	readdirSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";

/*
 * Monta apps/mac/dist: o processo principal do Electron, as telas, o worker
 * empacotado num arquivo só e o @napi-rs/keyring (nativo) ao lado. Sem
 * node_modules do pnpm dentro do app.
 *
 * Uso: node construir.ts   (o build-dmg.sh chama e depois empacota)
 */

const aqui = dirname(fileURLToPath(import.meta.url));
const dist = join(aqui, "dist");
const src = join(aqui, "src");
const worker = join(aqui, "..", "worker");

rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, "ui"), { recursive: true });

const comum = {
	bundle: true,
	logLevel: "warning",
	legalComments: "none",
} as const;

/*
 * O `websocket` (do GramJS) exige bufferutil e utf-8-validate, que são
 * aceleradores nativos opcionais. Usa a versão em JS puro de cada um (o
 * fallback.js do próprio pacote): nada de binário nativo a mais no app.
 */
const aceleradoresEmJs: Plugin = {
	name: "aceleradores-em-js",
	setup(b) {
		b.onResolve({ filter: /^(bufferutil|utf-8-validate)$/ }, (args) => ({
			path: createRequire(join(args.resolveDir, "x.js")).resolve(
				`${args.path}/fallback.js`,
			),
		}));
	},
};

// Escrito num arquivo .mjs, o worker precisa de `require` pras dependências CJS.
const requireNoEsm =
	"import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);";

await Promise.all([
	build({
		...comum,
		entryPoints: [join(src, "principal", "principal.ts")],
		outfile: join(dist, "principal.cjs"),
		platform: "node",
		format: "cjs",
		target: "node24",
		external: ["electron", "@napi-rs/keyring"],
	}),
	build({
		...comum,
		entryPoints: [join(src, "principal", "preload.ts")],
		outfile: join(dist, "preload.cjs"),
		platform: "node",
		format: "cjs",
		target: "node24",
		external: ["electron"],
	}),
	build({
		...comum,
		entryPoints: ["menu", "ligar", "ajuda"].map((n) =>
			join(src, "ui", `${n}.ts`),
		),
		outdir: join(dist, "ui"),
		platform: "browser",
		format: "iife",
		target: "chrome140",
	}),
	build({
		...comum,
		entryPoints: [join(worker, "src", "index.ts")],
		outfile: join(dist, "worker", "worker.mjs"),
		platform: "node",
		format: "esm",
		target: "node26",
		external: ["@napi-rs/keyring"],
		plugins: [aceleradoresEmJs],
		banner: { js: requireNoEsm },
	}),
	build({
		...comum,
		entryPoints: [join(src, "teste", "worker-falso.ts")],
		outfile: join(dist, "worker", "worker-falso.mjs"),
		platform: "node",
		format: "esm",
		target: "node26",
		banner: { js: requireNoEsm },
	}),
]);

for (const f of readdirSync(join(src, "ui")))
	if (f.endsWith(".html") || f.endsWith(".css"))
		cpSync(join(src, "ui", f), join(dist, "ui", f));

// O keyring carrega um .node por plataforma; copia o pacote e o binário do Mac.
const req = createRequire(join(aqui, "package.json"));
const keyring = dirname(
	realpathSync(req.resolve("@napi-rs/keyring/package.json")),
);
const destino = join(dist, "node_modules", "@napi-rs");
mkdirSync(destino, { recursive: true });
cpSync(keyring, join(destino, "keyring"), {
	recursive: true,
	dereference: true,
});
const doKeyring = createRequire(join(keyring, "package.json"));
const arch = process.env.DECIDAS_MAC_ARCH ?? process.arch;
const nativo = `@napi-rs/keyring-darwin-${arch}`;
try {
	const p = dirname(realpathSync(doKeyring.resolve(`${nativo}/package.json`)));
	cpSync(p, join(destino, `keyring-darwin-${arch}`), {
		recursive: true,
		dereference: true,
	});
} catch {
	console.warn(
		`aviso: ${nativo} não instalado; o Keychain não vai abrir neste build`,
	);
}

writeFileSync(
	join(dist, "build.json"),
	JSON.stringify({
		atualizacaoUrl: process.env.DECIDAS_MAC_ATUALIZACAO_URL || null,
		centralUrl: process.env.DECIDAS_CENTRAL_URL || null,
	}),
);
console.log("dist pronto");
