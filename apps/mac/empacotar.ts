import {
	cpSync,
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { packager } from "@electron/packager";

/*
 * Monta o Decidas.app a partir de apps/mac/dist (construir.ts) e do Node
 * embutido. Chamado pelo scripts/build-dmg.sh, que passa tudo por ambiente:
 *
 *   DECIDAS_MAC_NODE_BIN     binário do Node 26 que vai em Resources/node/node
 *   DECIDAS_MAC_ARCH         arm64 (padrão) ou x64
 *   DECIDAS_MAC_SAIDA        pasta onde o .app é criado
 *   DECIDAS_MAC_ASSINATURA   identidade "Developer ID Application: …"; vazio = sem assinatura
 *   DECIDAS_MAC_NOTARIZAR    "1" = notarizar (exige assinatura)
 *   DECIDAS_MAC_NOTARIZAR_PERFIL  perfil do `xcrun notarytool store-credentials`
 */

const aqui = dirname(fileURLToPath(import.meta.url));
const env = process.env;
const arch = (env.DECIDAS_MAC_ARCH ?? "arm64") as "arm64" | "x64";
const saida = env.DECIDAS_MAC_SAIDA ?? join(aqui, "out");
const nodeBin = env.DECIDAS_MAC_NODE_BIN;
if (!nodeBin)
	throw new Error("falta DECIDAS_MAC_NODE_BIN (o build-dmg.sh baixa)");
const assinatura = env.DECIDAS_MAC_ASSINATURA ?? "";
const notarizar = env.DECIDAS_MAC_NOTARIZAR === "1";
if (notarizar && !assinatura)
	throw new Error("notarizar exige DECIDAS_MAC_ASSINATURA");

const pkg = JSON.parse(readFileSync(join(aqui, "package.json"), "utf8")) as {
	version: string;
	productName: string;
	description: string;
};

// Pasta do app sem node_modules do pnpm: só o package.json mínimo e o dist.
const palco = join(saida, "palco");
rmSync(palco, { recursive: true, force: true });
mkdirSync(join(palco, "app"), { recursive: true });
writeFileSync(
	join(palco, "app", "package.json"),
	JSON.stringify({
		name: "decidas-mac",
		productName: pkg.productName,
		version: pkg.version,
		description: pkg.description,
		main: "dist/principal.cjs",
		license: "MIT",
	}),
);
cpSync(join(aqui, "dist"), join(palco, "app", "dist"), { recursive: true });
// Resources/node/node: o Node do worker, fora do PATH e do Node do sistema.
mkdirSync(join(palco, "node"), { recursive: true });
cpSync(nodeBin, join(palco, "node", "node"));
// A licença do Node vai junto, antes de assinar (depois quebraria o selo).
const licenca = join(dirname(nodeBin), "..", "LICENSE");
if (existsSync(licenca)) cpSync(licenca, join(palco, "node", "LICENSE"));

const [app] = await packager({
	dir: join(palco, "app"),
	out: saida,
	overwrite: true,
	name: pkg.productName,
	executableName: pkg.productName,
	appVersion: pkg.version,
	buildVersion: pkg.version,
	appBundleId: "app.decidas.mac",
	appCategoryType: "public.app-category.productivity",
	platform: "darwin",
	arch,
	icon: join(aqui, "recursos", "icone.icns"),
	// Sem asar: o worker roda no Node embutido, que não lê dentro de .asar.
	asar: false,
	prune: false,
	extraResource: [join(palco, "node")],
	extendInfo: {
		// App de barra de menus: sem ícone no Dock nem no Cmd-Tab.
		LSUIElement: true,
		NSHumanReadableCopyright: "MIT",
	},
	osxSign: assinatura
		? {
				identity: assinatura,
				optionsForFile: () => ({
					hardenedRuntime: true,
					entitlements: join(aqui, "recursos", "entitlements.plist"),
				}),
			}
		: undefined,
	osxNotarize: notarizar
		? { keychainProfile: env.DECIDAS_MAC_NOTARIZAR_PERFIL ?? "decidas" }
		: undefined,
});
rmSync(palco, { recursive: true, force: true });
console.log(join(app ?? saida, `${pkg.productName}.app`));
