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

/*
 * Supressor de ruído do Resencord (AudioWorklet), roda ANTES do portão.
 * Diferente do portão (que só corta entre as falas), ele tira o ruído constante
 * (ventilador, ar-condicionado, chiado, zumbido de PC) também ENQUANTO você fala.
 *
 * Como funciona (filtro espectral de Wiener):
 * - divide o som em janelas de 512 amostras (~10 ms), com 50% de sobreposição, e passa pra frequência (FFT)
 * - estima o ruído de fundo em cada frequência: segue o mínimo do som (o ruído nunca some, a voz vai e volta)
 * - em cada frequência, deixa passar o que está acima do ruído e abaixa o resto
 *   (ganho "decisão direcionada": muda suave, sem aquele chiado metálico)
 * - forca (0 a 1): 0 = desligado | 1 = corta até ~35 dB do ruído
 * Atraso: 512 amostras (~10,7 ms a 48 kHz).
 */
const N_FFT = 512;
const HOP = N_FFT / 2;
const BINS = N_FFT / 2 + 1;

class SupressorRuido extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'forca', defaultValue: 0.6, minValue: 0, maxValue: 1, automationRate: 'k-rate' }];
  }

  constructor() {
    super();
    // janela raiz de Hann (análise e síntese): soma perfeita com 50% de sobreposição
    this.janela = new Float32Array(N_FFT);
    for (let i = 0; i < N_FFT; i++) this.janela[i] = Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N_FFT));
    // FFT: tabelas de bit-reverso e senos/cossenos
    this.rev = new Uint16Array(N_FFT);
    const bits = Math.log2(N_FFT);
    for (let i = 0; i < N_FFT; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.cos = new Float32Array(N_FFT / 2);
    this.sin = new Float32Array(N_FFT / 2);
    for (let i = 0; i < N_FFT / 2; i++) { this.cos[i] = Math.cos((2 * Math.PI * i) / N_FFT); this.sin[i] = -Math.sin((2 * Math.PI * i) / N_FFT); }
    this.re = new Float32Array(N_FFT);
    this.im = new Float32Array(N_FFT);

    this.entrada = new Float32Array(N_FFT); // últimas 512 amostras
    this.novas = 0; // amostras novas desde o último quadro
    this.saida = new Float32Array(N_FFT); // soma sobreposta
    this.pronta = new Float32Array(HOP); // bloco pronto pra sair
    this.lerPronta = HOP;
    this.filaPronta = [];

    this.potSuave = new Float32Array(BINS);
    this.ruido = new Float32Array(BINS);
    this.ganhoAnt = new Float32Array(BINS).fill(1);
    this.postAnt = new Float32Array(BINS).fill(1);
    this.ganho = new Float32Array(BINS);
    this.quadros = 0;
  }

  fft(re, im, inversa) {
    const n = N_FFT;
    for (let i = 0; i < n; i++) {
      const j = this.rev[i];
      if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let tam = 2; tam <= n; tam <<= 1) {
      const meio = tam >> 1;
      const passo = n / tam;
      for (let i = 0; i < n; i += tam) {
        for (let k = 0; k < meio; k++) {
          const wr = this.cos[k * passo];
          const wi = inversa ? -this.sin[k * passo] : this.sin[k * passo];
          const a = i + k;
          const b = a + meio;
          const tr = re[b] * wr - im[b] * wi;
          const ti = re[b] * wi + im[b] * wr;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
  }

  quadro(forca) {
    const { re, im, janela } = this;
    for (let i = 0; i < N_FFT; i++) { re[i] = this.entrada[i] * janela[i]; im[i] = 0; }
    this.fft(re, im, false);
    this.quadros++;
    const inicio = this.quadros < 25; // primeiros ~130 ms: aprende o ruído rápido
    const alfa = 0.97; // memória do SNR (quanto maior, menos "chiado musical")
    const piso = Math.pow(10, -(8 + 27 * forca) / 20); // 0,6 -> ~-24 dB | 1 -> -35 dB
    const exagero = 1 + 1.5 * forca; // superestima o ruído um pouco (corta mais forte)
    for (let k = 0; k < BINS; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      const s = (this.potSuave[k] = this.potSuave[k] * 0.7 + p * 0.3);
      // ruído = mínimo que acompanha: desce na hora, sobe devagar (~2 dB/s)
      if (inicio) this.ruido[k] = this.quadros === 1 ? s : Math.min(this.ruido[k] * 1.05, s) || s;
      else if (s < this.ruido[k]) this.ruido[k] = s;
      else this.ruido[k] = this.ruido[k] * 1.0025 + 1e-12;
      const n = this.ruido[k] * exagero + 1e-12;
      const post = p / n;
      const prio = alfa * this.ganhoAnt[k] * this.ganhoAnt[k] * this.postAnt[k] + (1 - alfa) * Math.max(post - 1, 0);
      this.postAnt[k] = post;
      this.ganho[k] = Math.max(prio / (1 + prio), piso);
    }
    // suaviza entre frequências vizinhas (menos artefato)
    for (let k = 0; k < BINS; k++) {
      const a = this.ganho[k > 0 ? k - 1 : k];
      const c = this.ganho[k < BINS - 1 ? k + 1 : k];
      const g = 0.25 * a + 0.5 * this.ganho[k] + 0.25 * c;
      this.ganhoAnt[k] = g;
      re[k] *= g; im[k] *= g;
      if (k > 0 && k < N_FFT / 2) { re[N_FFT - k] = re[k]; im[N_FFT - k] = -im[k]; }
    }
    this.fft(re, im, true);
    // soma sobreposta: metade de cima vira saída pronta, desliza
    for (let i = 0; i < N_FFT; i++) this.saida[i] += (re[i] / N_FFT) * janela[i];
    const bloco = this.saida.slice(0, HOP);
    this.saida.copyWithin(0, HOP);
    this.saida.fill(0, HOP);
    this.filaPronta.push(bloco);
  }

  process(entradas, saidas, p) {
    const ent = entradas[0] && entradas[0][0];
    const sai = saidas[0];
    if (!sai || !sai[0]) return true;
    const n = sai[0].length;
    const forca = p.forca[0];
    if (!ent) { for (const c of sai) c.fill(0); return true; }
    if (forca <= 0.001) { for (const c of sai) c.set(ent); return true; }
    let pos = 0;
    while (pos < n) {
      // entra o que cabe até completar meio quadro
      const cabe = Math.min(n - pos, HOP - this.novas);
      this.entrada.copyWithin(0, cabe);
      this.entrada.set(ent.subarray(pos, pos + cabe), N_FFT - cabe);
      this.novas += cabe;
      // sai a mesma quantidade (com atraso de um quadro)
      for (let i = 0; i < cabe; i++) {
        if (this.lerPronta >= HOP) {
          this.pronta = this.filaPronta.shift() || new Float32Array(HOP);
          this.lerPronta = 0;
        }
        const v = this.pronta[this.lerPronta++];
        for (let c = 0; c < sai.length; c++) sai[c][pos + i] = v;
      }
      pos += cabe;
      if (this.novas >= HOP) { this.novas = 0; this.quadro(forca); }
    }
    return true;
  }
}

registerProcessor('supressor-ruido', SupressorRuido);
