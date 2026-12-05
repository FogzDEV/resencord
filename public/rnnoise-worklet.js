'use strict';
/*
 * Supressor de ruído com IA do Resencord (AudioWorklet).
 *
 * Usa o RNNoise (Xiph.Org Foundation, licença BSD), uma rede neural pequena treinada pra separar voz de ruído:
 * tira teclado, mouse, ventilador, cachorro, conversa no fundo e chiado, também enquanto a pessoa fala.
 * O .wasm é compilado do código oficial pelo GitHub Actions (.github/workflows/rnnoise.yml) e fica em
 * /rnnoise/rnnoise.wasm. A página compila o módulo e manda pra cá em processorOptions.modulo.
 *
 * - Trabalha em quadros de 480 amostras (10 ms a 48 kHz; o contexto do microfone roda a 48 kHz).
 * - Além de limpar o som, a rede diz a "chance de ter voz" em cada quadro. Com "forca" > 0, os quadros
 *   sem voz são silenciados por completo (igual ao Discord, que deixa silêncio total entre as falas).
 *   Olha um quadro pra frente pra não comer o começo das palavras e segura 200 ms depois da fala.
 * - Atraso total: 2 quadros (20 ms), sempre o mesmo (ligado ou desligado), pra não dar estalo ao trocar.
 */
const QUADRO = 480;
const ESCALA = 32768; // o RNNoise espera amostras na escala de 16 bits

// Cria o RNNoise a partir do módulo compilado. As importações (WASI) são só "de mentirinha": a biblioteca
// não usa arquivo nem relógio no processamento, mas o Emscripten às vezes deixa essas funções ligadas.
function criarMotorRNNoise(modulo) {
  let inst = null;
  const dv = () => new DataView(inst.exports.memory.buffer);
  const imports = {};
  for (const imp of WebAssembly.Module.imports(modulo)) {
    const m = (imports[imp.module] ||= {});
    if (imp.kind !== 'function') throw new Error(`importação inesperada: ${imp.module}.${imp.name} (${imp.kind})`);
    if (imp.name === 'fd_write') {
      m[imp.name] = (fd, iov, n, pEscrito) => {
        const v = dv();
        let total = 0;
        for (let i = 0; i < n; i++) total += v.getUint32(iov + i * 8 + 4, true);
        v.setUint32(pEscrito, total, true);
        return 0;
      };
    } else if (imp.name === 'proc_exit' || imp.name === 'abort' || imp.name === '__assert_fail') {
      m[imp.name] = () => { throw new Error('o RNNoise parou (' + imp.name + ')'); };
    } else if (imp.name === 'environ_sizes_get' || imp.name === 'args_sizes_get') {
      m[imp.name] = (a, b) => { const v = dv(); v.setUint32(a, 0, true); v.setUint32(b, 0, true); return 0; };
    } else {
      m[imp.name] = () => 0;
    }
  }
  inst = new WebAssembly.Instance(modulo, imports);
  const e = inst.exports;
  const f = (nome) => e[nome] || e['_' + nome];
  f('_initialize')?.();
  const tamanho = f('rnnoise_get_frame_size')?.() ?? QUADRO;
  if (tamanho !== QUADRO) throw new Error('quadro do RNNoise inesperado: ' + tamanho);
  const st = f('rnnoise_create')(0);
  if (!st) throw new Error('rnnoise_create falhou');
  const pEnt = f('malloc')(QUADRO * 4);
  const pSai = f('malloc')(QUADRO * 4);
  const processar = f('rnnoise_process_frame');
  return {
    // limpa um quadro (Float32Array de 480, -1..1) e devolve a chance de ter voz (0..1)
    quadro(entrada, saida) {
      const mem = new Float32Array(e.memory.buffer);
      const a = pEnt >> 2;
      const b = pSai >> 2;
      for (let i = 0; i < QUADRO; i++) mem[a + i] = entrada[i] * ESCALA;
      const vad = processar(st, pSai, pEnt);
      const mem2 = e.memory.buffer === mem.buffer ? mem : new Float32Array(e.memory.buffer);
      for (let i = 0; i < QUADRO; i++) {
        const v = mem2[b + i] / ESCALA;
        saida[i] = v > 1 ? 1 : v < -1 ? -1 : v === v ? v : 0; // corta e troca NaN por 0
      }
      return vad === vad ? vad : 0;
    },
    liberar() { try { f('rnnoise_destroy')(st); f('free')(pEnt); f('free')(pSai); } catch { /* ok */ } },
  };
}

class SupressorIA extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'ativo', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      // 0 = só limpa o som | 1 = silencia tudo que a IA não acha que é voz
      { name: 'forca', defaultValue: 0.5, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor(opcoes) {
    super(opcoes);
    this.motor = null;
    try {
      this.motor = criarMotorRNNoise(opcoes.processorOptions.modulo);
      this.port.postMessage({ ok: true });
    } catch (erro) {
      this.port.postMessage({ ok: false, erro: String(erro && erro.message || erro) });
    }
    this.port.onmessage = (ev) => { if (ev.data === 'liberar') { this.motor?.liberar(); this.motor = null; this.fim = true; } };
    this.ent = new Float32Array(QUADRO);
    this.nEnt = 0;
    this.limpo = new Float32Array(QUADRO); // quadro que acabou de sair da rede
    this.pendente = new Float32Array(QUADRO); // quadro anterior, esperando o próximo pra decidir o corte
    this.vadPendente = 1;
    this.temPendente = false;
    // fila de saída (anel): começa com 2 quadros de silêncio (um de juntar amostras, outro do quadro pendente)
    this.anel = new Float32Array(QUADRO * 8);
    this.lerPos = 0;
    this.escPos = QUADRO * 2;
    this.ganho = 1;
    this.segurar = 0;
    this.tempoTotal = 0;
    this.quadros = 0;
    this.ultimoRelatorio = 0;
  }

  empurrar(quadro, ganhoAlvo) {
    // rampa suave de ganho dentro do quadro (abre rápido, fecha em ~50 ms)
    const g0 = this.ganho;
    const g1 = ganhoAlvo >= this.ganho ? ganhoAlvo : Math.max(ganhoAlvo, this.ganho - 0.2);
    const tam = this.anel.length;
    for (let i = 0; i < QUADRO; i++) {
      this.anel[this.escPos] = quadro[i] * (g0 + ((g1 - g0) * i) / QUADRO);
      this.escPos = (this.escPos + 1) % tam;
    }
    this.ganho = g1;
  }

  fecharQuadro(ativo, forca) {
    let vad = 1;
    if (ativo && this.motor) {
      const t0 = Date.now();
      try {
        vad = this.motor.quadro(this.ent, this.limpo);
      } catch (erro) {
        this.motor = null;
        this.port.postMessage({ ok: false, erro: String(erro && erro.message || erro) });
        this.limpo.set(this.ent);
      }
      this.tempoTotal += Date.now() - t0;
      this.quadros++;
    } else {
      this.limpo.set(this.ent);
    }
    if (this.temPendente) {
      let alvo = 1;
      if (ativo && this.motor && forca > 0.001) {
        const limiar = 0.1 + 0.75 * forca; // forca 0,5 -> chance de voz de 47%
        if (Math.max(this.vadPendente, vad) >= limiar) this.segurar = 20; // 200 ms depois da última voz
        else if (this.segurar > 0) this.segurar--;
        alvo = this.segurar > 0 ? 1 : 0;
      }
      this.empurrar(this.pendente, alvo);
    }
    // o limpo vira o pendente
    const t = this.pendente;
    this.pendente = this.limpo;
    this.limpo = t;
    this.vadPendente = vad;
    this.temPendente = true;
  }

  process(entradas, saidas, p) {
    if (this.fim) return false;
    const sai = saidas[0];
    if (!sai || !sai[0]) return true;
    const n = sai[0].length;
    const ent = entradas[0] && entradas[0][0];
    const ativo = p.ativo[0] >= 0.5;
    const forca = p.forca[0];
    for (let i = 0; i < n; i++) {
      this.ent[this.nEnt++] = ent ? ent[i] : 0;
      if (this.nEnt === QUADRO) { this.nEnt = 0; this.fecharQuadro(ativo, forca); }
    }
    const tam = this.anel.length;
    for (let i = 0; i < n; i++) {
      const v = this.anel[this.lerPos];
      this.lerPos = (this.lerPos + 1) % tam;
      for (let c = 0; c < sai.length; c++) sai[c][i] = v;
    }
    // a cada ~2 s conta quanto tempo a IA gasta por quadro (10 ms de áudio)
    if (this.quadros && this.quadros - this.ultimoRelatorio >= 200) {
      this.port.postMessage({ ms: this.tempoTotal / this.quadros });
      this.ultimoRelatorio = this.quadros;
    }
    return true;
  }
}

registerProcessor('supressor-ia', SupressorIA);
