/*
 * Onde o app guarda a credencial deste Mac. No app de verdade é o Keychain
 * (via @napi-rs/keyring), num serviço só do app, separado do "decidas" do
 * worker, que guarda os logins das Fontes. Nos testes e com o backend falso,
 * fica na memória: nada de valor falso no Keychain de quem testa.
 */

export const SERVICO_DO_APP = "decidas-mac";

export type NomeNoCofre = "credencial-do-mac";

export interface Cofre {
	ler(nome: NomeNoCofre): string | null;
	gravar(nome: NomeNoCofre, valor: string): void;
	/** false se não existia. */
	apagar(nome: NomeNoCofre): boolean;
}

/** O pedaço do `Entry` do @napi-rs/keyring que o cofre usa. */
export interface EntradaKeychain {
	getPassword(): string | null | undefined;
	setPassword(valor: string): void;
	deletePassword(): boolean;
}

export type AbrirEntrada = (servico: string, conta: string) => EntradaKeychain;

export class CofreKeychain implements Cofre {
	#abrir: AbrirEntrada;
	#servico: string;

	constructor(abrir: AbrirEntrada, servico = SERVICO_DO_APP) {
		this.#abrir = abrir;
		this.#servico = servico;
	}

	ler(nome: NomeNoCofre): string | null {
		try {
			return this.#abrir(this.#servico, nome).getPassword() ?? null;
		} catch {
			return null;
		}
	}

	gravar(nome: NomeNoCofre, valor: string): void {
		this.#abrir(this.#servico, nome).setPassword(valor);
	}

	apagar(nome: NomeNoCofre): boolean {
		try {
			return this.#abrir(this.#servico, nome).deletePassword();
		} catch {
			return false;
		}
	}
}

export class CofreNaMemoria implements Cofre {
	#m = new Map<string, string>();
	ler(nome: NomeNoCofre) {
		return this.#m.get(nome) ?? null;
	}
	gravar(nome: NomeNoCofre, valor: string) {
		this.#m.set(nome, valor);
	}
	apagar(nome: NomeNoCofre) {
		return this.#m.delete(nome);
	}
}
