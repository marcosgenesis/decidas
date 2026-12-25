import {
	type DoApp,
	type EstadoWorker,
	ehDoWorker,
	SAIDA_WORKER,
} from "@decidas/core/mac";

/*
 * Supervisor do worker embutido. Sobe o worker, pinga, reinicia com backoff
 * quando ele cai ou trava, e no fim espera ele sair limpo. Não sabe nada de
 * Electron: quem cria o processo é `lancar`, o que deixa testar com worker
 * falso.
 */

export interface ProcessoWorker {
	readonly pid?: number | undefined;
	send(m: DoApp): boolean;
	kill(sinal?: NodeJS.Signals): boolean;
	on(evento: "message", f: (m: unknown) => void): unknown;
	on(
		evento: "exit",
		f: (codigo: number | null, sinal: NodeJS.Signals | null) => void,
	): unknown;
	on(evento: "error", f: (erro: Error) => void): unknown;
}

export type Lancar = (o: { pausado: boolean }) => ProcessoWorker;

export type FaseSupervisor =
	/** Ninguém pediu pra rodar (ou já saiu). */
	| "parado"
	/** Processo criado, esperando o primeiro sinal de vida. */
	| "iniciando"
	| "rodando"
	/** Caiu; espera o backoff pra tentar de novo. */
	| "esperando"
	/** Outro worker está lendo (launchd ou trava); não sobe o nosso. */
	| "bloqueado"
	/** O worker diz que falta configuração; reiniciar não resolve. */
	| "sem-configuracao"
	| "parando";

export interface EstadoSupervisor {
	fase: FaseSupervisor;
	/** Último estado dito pelo worker; null se ainda não falou. */
	worker: EstadoWorker | null;
	ultimoSinalEm: number | null;
	/** Quedas seguidas desde o último período estável. */
	quedas: number;
	proximaTentativaEm: number | null;
	/** Por que está bloqueado ou por que caiu da última vez. */
	motivo: string | null;
	/** O que o usuário escolheu; vale também para o próximo worker. */
	pausado: boolean;
}

export interface OpcoesSupervisor {
	lancar: Lancar;
	/** Devolve um motivo se outro worker já está lendo. */
	bloqueio?: () => Promise<string | null>;
	pingMs?: number;
	/** Pings seguidos sem resposta até matar e reiniciar. */
	pingsPerdidos?: number;
	/**
	 * Prazo pro primeiro sinal depois de subir. Separado dos pings: abrir o
	 * Node e carregar o worker pode levar segundos num Mac ocupado.
	 */
	inicioMs?: number;
	/** Rodando este tempo sem cair, o backoff volta ao começo. */
	estavelMs?: number;
	backoffBaseMs?: number;
	backoffMaxMs?: number;
	/** Bloqueado ou sem configuração: de quanto em quanto tempo olhar de novo. */
	revisaoMs?: number;
	/** Depois do SIGTERM, quanto esperar antes do SIGKILL. */
	saidaMs?: number;
	agora?: () => number;
	aoMudar?: (e: EstadoSupervisor) => void;
	registrar?: (evento: string, dados?: Record<string, unknown>) => void;
}

/** 1 s, 2 s, 4 s… até o máximo. `quedas` começa em 1. */
export function atrasoDoReinicio(
	quedas: number,
	baseMs = 1_000,
	maxMs = 300_000,
): number {
	const n = Math.max(1, quedas);
	return Math.min(maxMs, baseMs * 2 ** Math.min(n - 1, 30));
}

export class Supervisor {
	#o: Required<Omit<OpcoesSupervisor, "bloqueio">> &
		Pick<OpcoesSupervisor, "bloqueio">;
	#e: EstadoSupervisor = {
		fase: "parado",
		worker: null,
		ultimoSinalEm: null,
		quedas: 0,
		proximaTentativaEm: null,
		motivo: null,
		pausado: false,
	};
	#p: ProcessoWorker | null = null;
	#querRodar = false;
	#subidoEm = 0;
	#pingId = 0;
	#pongId = 0;
	#perdidos = 0;
	#timerPing: ReturnType<typeof setInterval> | null = null;
	#timerVolta: ReturnType<typeof setTimeout> | null = null;
	#timerKill: ReturnType<typeof setTimeout> | null = null;
	#timerInicio: ReturnType<typeof setTimeout> | null = null;
	#esperandoSair: (() => void)[] = [];

	constructor(o: OpcoesSupervisor) {
		this.#o = {
			pingMs: 10_000,
			pingsPerdidos: 3,
			inicioMs: 30_000,
			estavelMs: 60_000,
			backoffBaseMs: 1_000,
			backoffMaxMs: 300_000,
			revisaoMs: 30_000,
			saidaMs: 15_000,
			agora: Date.now,
			aoMudar: () => {},
			registrar: () => {},
			...o,
		};
	}

	estado(): EstadoSupervisor {
		return { ...this.#e };
	}

	/** Pid do worker de agora, se houver. */
	get pid(): number | undefined {
		return this.#p?.pid;
	}

	iniciar(pausado = this.#e.pausado) {
		this.#e.pausado = pausado;
		this.#querRodar = true;
		if (this.#p || this.#e.fase === "parando") return;
		void this.#subir();
	}

	pausar() {
		this.#e.pausado = true;
		this.#enviar({ tipo: "pausar" });
		this.#pingar();
		this.#mudou();
	}

	retomar() {
		this.#e.pausado = false;
		this.#enviar({ tipo: "retomar" });
		this.#pingar();
		this.#mudou();
	}

	lerAgora() {
		if (this.#e.pausado) return;
		this.#enviar({ tipo: "ler-agora" });
		this.#pingar();
	}

	/** Termina o worker com calma; resolve quando ele saiu. */
	parar(): Promise<void> {
		this.#querRodar = false;
		this.#limparVolta();
		const p = this.#p;
		if (!p) {
			this.#e.proximaTentativaEm = null;
			this.#fase("parado");
			return Promise.resolve();
		}
		const saiu = new Promise<void>((r) => this.#esperandoSair.push(r));
		if (this.#e.fase !== "parando") {
			this.#fase("parando");
			this.#o.registrar("supervisor.parando", { pid: p.pid });
			p.kill("SIGTERM");
			this.#timerKill = setTimeout(() => {
				this.#o.registrar("supervisor.forcou_saida", { pid: p.pid });
				p.kill("SIGKILL");
			}, this.#o.saidaMs);
		}
		return saiu;
	}

	async #subir() {
		this.#limparVolta();
		if (!this.#querRodar || this.#p) return;
		const motivo = (await this.#o.bloqueio?.()) ?? null;
		if (!this.#querRodar || this.#p) return;
		if (motivo) {
			this.#e.motivo = motivo;
			this.#o.registrar("supervisor.bloqueado", { motivo });
			this.#voltarEm(this.#o.revisaoMs, "bloqueado");
			return;
		}
		let p: ProcessoWorker;
		try {
			p = this.#o.lancar({ pausado: this.#e.pausado });
		} catch (e) {
			this.#caiu(null, null, e instanceof Error ? e.message : String(e));
			return;
		}
		this.#p = p;
		this.#subidoEm = this.#o.agora();
		this.#pingId = 0;
		this.#pongId = 0;
		this.#perdidos = 0;
		this.#e.worker = null;
		this.#e.ultimoSinalEm = null;
		this.#e.proximaTentativaEm = null;
		this.#fase("iniciando");
		this.#o.registrar("supervisor.subiu", { pid: p.pid });

		let acabou = false;
		const fim = (
			codigo: number | null,
			sinal: string | null,
			erro?: string,
		) => {
			if (acabou) return;
			acabou = true;
			this.#saiu(p, codigo, sinal, erro);
		};
		p.on("message", (m) => this.#recebeu(p, m));
		p.on("exit", (codigo, sinal) => fim(codigo, sinal));
		// Spawn que nem começou (executável sumiu) não emite "exit".
		p.on("error", (e) => fim(null, null, e.message));
		this.#timerPing = setInterval(() => this.#vigiar(), this.#o.pingMs);
		this.#timerInicio = setTimeout(() => {
			if (p !== this.#p || this.#e.fase !== "iniciando") return;
			this.#o.registrar("supervisor.nao_abriu_a_tempo", { pid: p.pid });
			this.#e.motivo = "O leitor não respondeu ao abrir";
			p.kill("SIGKILL");
		}, this.#o.inicioMs);
	}

	#recebeu(p: ProcessoWorker, m: unknown) {
		if (p !== this.#p || !ehDoWorker(m)) return;
		if (m.tipo === "pong") this.#pongId = Math.max(this.#pongId, m.id);
		this.#perdidos = 0;
		this.#e.worker = m.estado;
		this.#e.ultimoSinalEm = this.#o.agora();
		if (this.#e.fase === "iniciando") {
			this.#limparInicio();
			this.#e.motivo = null;
			this.#fase("rodando");
			// Pausado no app mas não no worker (mudou enquanto subia): alinha.
			if (m.estado.pausado !== this.#e.pausado)
				this.#enviar({ tipo: this.#e.pausado ? "pausar" : "retomar" });
		} else this.#mudou();
		if (
			this.#e.quedas > 0 &&
			this.#o.agora() - this.#subidoEm >= this.#o.estavelMs
		)
			this.#e.quedas = 0;
	}

	/** A cada intervalo: conta ping sem resposta e manda outro. */
	#vigiar() {
		// Subindo, quem vigia é o prazo de início, não os pings.
		if (!this.#p || this.#e.fase !== "rodando") return;
		if (this.#pingId > this.#pongId) this.#perdidos++;
		if (this.#perdidos >= this.#o.pingsPerdidos) {
			this.#o.registrar("supervisor.sem_resposta", { pid: this.#p.pid });
			this.#e.motivo = "O leitor parou de responder";
			this.#p.kill("SIGKILL");
			return;
		}
		this.#pingar();
	}

	#pingar() {
		if (!this.#p) return;
		this.#pingId++;
		this.#enviar({ tipo: "ping", id: this.#pingId });
	}

	#enviar(m: DoApp) {
		try {
			this.#p?.send(m);
		} catch {
			// Canal fechando: o "exit" vem logo.
		}
	}

	#saiu(
		p: ProcessoWorker,
		codigo: number | null,
		sinal: string | null,
		erro?: string,
	) {
		if (p !== this.#p) return;
		this.#p = null;
		if (this.#timerPing) clearInterval(this.#timerPing);
		if (this.#timerKill) clearTimeout(this.#timerKill);
		this.#limparInicio();
		this.#timerPing = null;
		this.#timerKill = null;
		this.#e.worker = null;
		this.#o.registrar("supervisor.worker_saiu", { codigo, sinal, erro });
		if (!this.#querRodar) {
			this.#fase("parado");
			for (const r of this.#esperandoSair.splice(0)) r();
			return;
		}
		if (codigo === SAIDA_WORKER.semConfiguracao) {
			this.#e.motivo = "Falta configurar a conexão com o Decidas";
			this.#voltarEm(this.#o.backoffMaxMs, "sem-configuracao");
			return;
		}
		if (codigo === SAIDA_WORKER.outroWorker) {
			this.#e.motivo = "Outro leitor do Decidas já está rodando neste Mac";
			this.#voltarEm(this.#o.revisaoMs, "bloqueado");
			return;
		}
		this.#caiu(codigo, sinal, erro);
	}

	#caiu(codigo: number | null, sinal: string | null, erro?: string) {
		const estavel = this.#o.agora() - this.#subidoEm >= this.#o.estavelMs;
		this.#e.quedas = estavel ? 1 : this.#e.quedas + 1;
		if (!this.#e.motivo || estavel)
			this.#e.motivo = erro
				? `O leitor não abriu: ${erro}`
				: `O leitor caiu (${sinal ?? `código ${codigo}`})`;
		const atraso = atrasoDoReinicio(
			this.#e.quedas,
			this.#o.backoffBaseMs,
			this.#o.backoffMaxMs,
		);
		this.#voltarEm(atraso, "esperando");
	}

	#voltarEm(ms: number, fase: FaseSupervisor) {
		this.#limparVolta();
		this.#e.proximaTentativaEm = this.#o.agora() + ms;
		this.#fase(fase);
		this.#timerVolta = setTimeout(() => {
			this.#timerVolta = null;
			this.#e.motivo = fase === "esperando" ? this.#e.motivo : null;
			void this.#subir();
		}, ms);
	}

	#limparInicio() {
		if (this.#timerInicio) clearTimeout(this.#timerInicio);
		this.#timerInicio = null;
	}

	#limparVolta() {
		if (this.#timerVolta) clearTimeout(this.#timerVolta);
		this.#timerVolta = null;
	}

	#fase(f: FaseSupervisor) {
		this.#e.fase = f;
		if (f === "rodando" || f === "parado") this.#e.proximaTentativaEm = null;
		this.#mudou();
	}

	#mudou() {
		this.#o.aoMudar(this.estado());
	}
}
