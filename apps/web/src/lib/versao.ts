declare const __VERSAO_SITE__: string;

/** Commit desta versão do site, posto no build (vite.config.ts). */
export const VERSAO_SITE: string =
	typeof __VERSAO_SITE__ === "string" ? __VERSAO_SITE__ : "teste";
