import { defineConfig } from "nitro";

// Keychain (@napi-rs/keyring) é módulo nativo: não entra no bundle; o nitro
// copia o pacote inteiro, com o binário da plataforma, pro .output.
export default defineConfig({
	traceDeps: ["@napi-rs/keyring*"],
});
