'use strict';
/*
 * Portão de ruído do Resencord (AudioWorklet).
 * Deixa o microfone passar só quando tem voz. Entre as falas corta tudo
 * (teclado, ventilador, respiração).
 *
 * - limiar (dB): abaixo disso é considerado silêncio
 * - auto: calcula o limiar sozinho a partir do ruído de fundo
 * - antiClique: exige som contínuo por ~25 ms pra abrir. Clique de teclado e de
 *   mouse dura pouco e não abre o portão. Pra não comer o começo das palavras,
 *   o áudio sai com 30 ms de atraso (o portão "olha pra frente").
 */
class PortaoRuido extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'ativo', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'limiar', defaultValue: -50, minValue: -100, maxValue: 0, automationRate: 'k-rate' },
      { name: 'auto', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'antiClique', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this.atraso = Math.round(0.03 * sampleRate);
    this.anel = new Float32Array(this.atraso + 256);
    this.pos = 0;
    this.ganho = 0;
    this.acimaAmostras = 0;
    this.segurar = 0;
    this.chao = -60; // ruído de fundo estimado (dB)
    this.relatorio = 0;
    this.nivelPico = -100;
    this.ataque = 1 - Math.exp(-1 / (0.004 * sampleRate));
    this.soltura = 1 - Math.exp(-1 / (0.12 * sampleRate));
    this.minAcima = Math.round(0.025 * sampleRate);
    this.tempoSegurar = Math.round(0.3 * sampleRate);
  }

  process(entradas, saidas, p) {
    const ent = entradas[0] && entradas[0][0];
    const sai = saidas[0];
    if (!sai || !sai[0]) return true;
    const n = sai[0].length;
    if (!ent) { for (const c of sai) c.fill(0); return true; }

    // nível deste bloco
    let soma = 0;
    for (let i = 0; i < n; i++) soma += ent[i] * ent[i];
    const db = 10 * Math.log10(soma / n + 1e-12);
    if (db > this.nivelPico) this.nivelPico = db;

    // ruído de fundo: desce rápido, sobe devagar
    if (db < this.chao) this.chao += (db - this.chao) * 0.2;
    else this.chao += 0.003;
    this.chao = Math.max(-90, Math.min(-25, this.chao));

    const ativo = p.ativo[0] >= 0.5;
    const limiar = p.auto[0] >= 0.5 ? Math.max(-70, Math.min(-25, this.chao + 12)) : p.limiar[0];
    const acima = db > limiar;
    this.acimaAmostras = acima ? this.acimaAmostras + n : 0;
    const precisa = p.antiClique[0] >= 0.5 ? this.minAcima : 1;
    if (this.acimaAmostras >= precisa) this.segurar = this.tempoSegurar;
    else if (this.segurar > 0) this.segurar -= n;
    const aberto = !ativo || this.segurar > 0;
    const alvo = aberto ? 1 : 0;

    // saída atrasada (olhando pra frente) com ganho suave
    const len = this.anel.length;
    for (let i = 0; i < n; i++) {
      this.anel[this.pos] = ent[i];
      const ler = (this.pos - this.atraso + len) % len;
      this.ganho += (alvo - this.ganho) * (alvo > this.ganho ? this.ataque : this.soltura);
      const v = this.anel[ler] * this.ganho;
      for (let c = 0; c < sai.length; c++) sai[c][i] = v;
      this.pos = (this.pos + 1) % len;
    }

    // manda o nível pra tela ~20 vezes por segundo (medidor)
    this.relatorio += n;
    if (this.relatorio >= sampleRate / 20) {
      this.port.postMessage({ nivel: this.nivelPico, limiar, aberto, ativo });
      this.relatorio = 0;
      this.nivelPico = -100;
    }
    return true;
  }
}

registerProcessor('portao-ruido', PortaoRuido);
