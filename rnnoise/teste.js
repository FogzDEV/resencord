'use strict';
// Testa o supressor com IA fora do navegador: roda o public/rnnoise-worklet.js de verdade (com o AudioWorklet
// "fingido") em cima de um .wasm.
//   node teste.js caminho/rnnoise.wasm --simulado      -> confere atraso, desligar, corte e erros com um wasm de mentira
//   node teste.js caminho/rnnoise.wasm fala.wav        -> RNNoise de verdade: mede ruído cortado, voz mantida e velocidade
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const [arqWasm, extra] = process.argv.slice(2);
const SR = 48000;
const classes = {};
const mensagens = [];
const ctx = {
  sampleRate: SR, currentTime: 0, console, WebAssembly, Date, Math, Number, String, Float32Array, DataView, Error,
  AudioWorkletProcessor: class { constructor() { this.port = { postMessage: (m) => mensagens.push(m), onmessage: null }; } },
  registerProcessor: (nome, cls) => { classes[nome] = cls; },
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'rnnoise-worklet.js'), 'utf8'), ctx);
const modulo = new WebAssembly.Module(fs.readFileSync(arqWasm));
console.log('importações do wasm:', WebAssembly.Module.imports(modulo).map((i) => `${i.module}.${i.name}`).join(', ') || 'nenhuma');
console.log('tamanho do wasm:', (fs.statSync(arqWasm).size / 1024).toFixed(0), 'KB');

// diagnóstico: um quadro direto na rede, sem o worklet
{
  const motor = vm.runInContext('criarMotorRNNoise', ctx)(modulo);
  const q = new Float32Array(480);
  const out = new Float32Array(480);
  let vad = 0;
  try {
    for (let k = 0; k < 50; k++) { for (let i = 0; i < 480; i++) q[i] = 0.01 * Math.sin(i * 0.37 + k); vad = motor.quadro(q, out); }
    console.log('quadro direto: vad', vad.toFixed(3), 'rms entrada', Math.sqrt(q.reduce((a, v) => a + v * v, 0) / 480).toFixed(4), 'rms saída', Math.sqrt(out.reduce((a, v) => a + v * v, 0) / 480).toFixed(4));
  } catch (e) { console.log('quadro direto: ERRO', e.stack); throw e; }
}
// roda um sinal inteiro pelo processador, em blocos de 128 como o navegador faz
function rodar(sinal, { ativo = 1, forca = 0 } = {}) {
  mensagens.length = 0;
  const proc = new classes['supressor-ia']({ processorOptions: { modulo } });
  assert.ok(mensagens[0] && mensagens[0].ok, 'o processador não iniciou: ' + JSON.stringify(mensagens[0]));
  const saida = new Float32Array(sinal.length);
  const p = { ativo: new Float32Array([ativo]), forca: new Float32Array([forca]) };
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < sinal.length; i += 128) {
    const blocoEnt = new Float32Array(128);
    blocoEnt.set(sinal.subarray(i, i + 128));
    const sai = [new Float32Array(128)];
    proc.process([[blocoEnt]], [sai], p);
    saida.set(sai[0].subarray(0, Math.min(128, sinal.length - i)), i);
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const erro = mensagens.find((m) => m.ok === false);
  assert.ok(!erro, 'o RNNoise deu erro no meio do processamento: ' + (erro && erro.erro));
  return { saida, ms, proc };
}
const rms = (a, ini = 0, fim = a.length) => { let s = 0; for (let i = ini; i < fim; i++) s += a[i] * a[i]; return Math.sqrt(s / Math.max(1, fim - ini)); };
const db = (x) => 20 * Math.log10(x + 1e-12);
let aleat = 12345;
const ruido = () => { aleat = (aleat * 1103515245 + 12345) & 0x7fffffff; return aleat / 0x7fffffff * 2 - 1; };
const ATRASO = 480;

if (extra === '--simulado') {
  // seno alto (a "IA" de mentira diz que é voz) e depois silêncio
  const n = SR * 2;
  const sinal = new Float32Array(n);
  for (let i = 0; i < SR; i++) sinal[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / SR);
  let r = rodar(sinal, { ativo: 1, forca: 0 });
  for (let i = ATRASO; i < SR; i++) assert.ok(Math.abs(r.saida[i] - 0.5 * sinal[i - ATRASO]) < 1e-4, `atraso/valor errado na amostra ${i}`);
  for (let i = 0; i < ATRASO; i++) assert.strictEqual(r.saida[i], 0);
  console.log('ok: saída = rede(entrada) com 10 ms de atraso exato (mais o da rede)');
  r = rodar(sinal, { ativo: 0 });
  for (let i = ATRASO; i < n; i++) assert.ok(Math.abs(r.saida[i] - sinal[i - ATRASO]) < 1e-6, `desligado deveria passar igual (amostra ${i})`);
  console.log('ok: desligado passa o som igual, com o mesmo atraso');
  // corte: fala até 1 s, silêncio (ruído baixinho) depois
  const s2 = new Float32Array(n);
  for (let i = 0; i < n; i++) s2[i] = i < SR ? 0.3 * Math.sin((2 * Math.PI * 300 * i) / SR) : 0.004 * ruido();
  r = rodar(s2, { ativo: 1, forca: 0.5 });
  assert.ok(rms(r.saida, ATRASO + 4800, SR) > 0.1, 'a voz deveria passar');
  assert.ok(rms(r.saida, SR + ATRASO + 0.3 * SR, n) === 0, 'depois de 200 ms sem voz deveria ficar silêncio total');
  assert.ok(rms(r.saida, SR + ATRASO, SR + ATRASO + 0.15 * SR) > 0, 'deveria segurar uns 200 ms depois da voz');
  console.log('ok: corte entre falas (segura 200 ms e depois silêncio total)');
  const s3 = new Float32Array(48000).fill(NaN);
  r = rodar(s3, { ativo: 1, forca: 0 });
  assert.ok(r.saida.every((v) => v === v), 'NaN não pode sair');
  console.log('ok: entrada com NaN não estraga a saída');
  console.log('SIMULADO: TUDO OK');
  process.exit(0);
}

// ---------------------------------------------------------------- RNNoise de verdade
function lerWav(arq) {
  const b = fs.readFileSync(arq);
  let p = 12;
  let fmt = null;
  while (p < b.length) {
    const id = b.toString('ascii', p, p + 4);
    const tam = b.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { canais: b.readUInt16LE(p + 10), taxa: b.readUInt32LE(p + 12), bits: b.readUInt16LE(p + 22) };
    if (id === 'data') {
      assert.ok(fmt && fmt.bits === 16 && fmt.canais === 1 && fmt.taxa === SR, 'fala.wav tem que ser 48 kHz, mono, 16 bits: ' + JSON.stringify(fmt));
      const n = Math.floor(tam / 2);
      const s = new Float32Array(n);
      for (let i = 0; i < n; i++) s[i] = b.readInt16LE(p + 8 + i * 2) / 32768;
      return s;
    }
    p += 8 + tam + (tam & 1);
  }
  throw new Error('wav sem dados');
}
const fala = lerWav(extra);
// normaliza a fala pra -20 dBFS
const gFala = Math.pow(10, -20 / 20) / rms(fala);
for (let i = 0; i < fala.length; i++) fala[i] *= gFala;
// 2 s só de ruído, depois a fala com ruído, depois 2 s de ruído
const pre = 2 * SR;
const n = pre + fala.length + 2 * SR;
const limpo = new Float32Array(n);
limpo.set(fala, pre);
const sujo = new Float32Array(n);
for (let i = 0; i < n; i++) {
  // ruído de ventilador (branco filtrado) a -40 dBFS + cliques de teclado a cada ~150 ms
  sujo[i] = limpo[i] + 0.012 * ruido();
  const k = i % 7200;
  if (k < 240) sujo[i] += 0.25 * Math.exp(-k / 40) * ruido();
}
// mede o atraso de verdade (o RNNoise tem atraso próprio além dos 20 ms do worklet)
const { saida, ms } = rodar(sujo, { ativo: 1, forca: 0 });
function correl(a, b, lag, ini, fim) {
  let sab = 0, saa = 0, sbb = 0;
  for (let i = ini; i < fim; i++) { const x = a[i - lag]; const y = b[i]; sab += x * y; saa += x * x; sbb += y * y; }
  return sab / Math.sqrt(saa * sbb + 1e-12);
}
let melhor = { c: -1, lag: 0 };
for (let lag = 0; lag <= 3000; lag += 8) {
  const c = correl(limpo, saida, lag, pre + 3000, pre + fala.length);
  if (c > melhor.c) melhor = { c, lag };
}
for (let lag = Math.max(0, melhor.lag - 8); lag <= melhor.lag + 8; lag++) {
  const c = correl(limpo, saida, lag, pre + 3000, pre + fala.length);
  if (c > melhor.c) melhor = { c, lag };
}
const ruidoAntes = db(rms(sujo, SR / 2, pre - 1000));
const ruidoDepois = db(rms(saida, SR / 2 + melhor.lag, pre - 1000 + melhor.lag));
const cSujo = correl(limpo, sujo, 0, pre + 3000, pre + fala.length);
const tempoReal = (n / SR) * 1000;
const msQuadro = ms / (n / 480);
console.log(`atraso total: ${melhor.lag} amostras (${(melhor.lag / 48).toFixed(1)} ms)`);
console.log(`ruído sozinho: ${ruidoAntes.toFixed(1)} dBFS -> ${ruidoDepois.toFixed(1)} dBFS (cortou ${(ruidoAntes - ruidoDepois).toFixed(1)} dB)`);
console.log(`parecido com a fala limpa: antes ${cSujo.toFixed(3)} -> depois ${melhor.c.toFixed(3)}`);
console.log(`velocidade: ${msQuadro.toFixed(3)} ms por quadro de 10 ms (${(tempoReal / ms).toFixed(0)}x mais rápido que o tempo real)`);
// com o corte entre falas
const r2 = rodar(sujo, { ativo: 1, forca: 0.5 }).saida;
const ruidoCorte = db(rms(r2, SR / 2 + melhor.lag, pre - 1000 + melhor.lag));
const falaCorte = correl(limpo, r2, melhor.lag, pre + 3000, pre + fala.length);
console.log(`com corte entre falas (força 50): ruído ${ruidoCorte.toFixed(1)} dBFS, parecido com a fala ${falaCorte.toFixed(3)}`);
// ruído alto (-26 dBFS, perto do volume da fala): aqui a limpeza tem que deixar a fala MAIS parecida com a limpa
const sujoAlto = new Float32Array(n);
for (let i = 0; i < n; i++) { sujoAlto[i] = limpo[i] + 0.05 * ruido(); const k = i % 7200; if (k < 240) sujoAlto[i] += 0.4 * Math.exp(-k / 40) * ruido(); }
const altoSai = rodar(sujoAlto, { ativo: 1, forca: 0 }).saida;
const cAltoAntes = correl(limpo, sujoAlto, 0, pre + 3000, pre + fala.length);
const cAltoDepois = correl(limpo, altoSai, melhor.lag, pre + 3000, pre + fala.length);
console.log(`ruído alto: parecido com a fala limpa antes ${cAltoAntes.toFixed(3)} -> depois ${cAltoDepois.toFixed(3)}; ruído sozinho ${db(rms(sujoAlto, SR / 2, pre - 1000)).toFixed(1)} -> ${db(rms(altoSai, SR / 2 + melhor.lag, pre - 1000 + melhor.lag)).toFixed(1)} dBFS`);
assert.ok(ruidoAntes - ruidoDepois >= 12, 'deveria cortar pelo menos 12 dB do ruído sozinho');
assert.ok(melhor.c >= 0.9, 'com ruído baixo a fala tem que sair praticamente igual (correlação >= 0,9)');
assert.ok(cAltoDepois > cAltoAntes, 'com ruído alto a fala tem que ficar mais limpa que antes');
assert.ok(falaCorte >= 0.9, 'o corte entre falas não pode comer a fala');
assert.ok(ruidoCorte < -70, 'com o corte, o ruído entre falas deveria sumir');
assert.ok(msQuadro < 3, 'muito lento pra tempo real');
fs.mkdirSync(path.join(__dirname, 'saida'), { recursive: true });
const escreverWav = (arq, s) => {
  const b = Buffer.alloc(44 + s.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + s.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(s.length * 2, 40);
  for (let i = 0; i < s.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(s[i] * 32767))), 44 + i * 2);
  fs.writeFileSync(arq, b);
};
escreverWav(path.join(__dirname, 'saida', 'antes.wav'), sujo);
escreverWav(path.join(__dirname, 'saida', 'depois.wav'), saida);
escreverWav(path.join(__dirname, 'saida', 'depois-com-corte.wav'), r2);
escreverWav(path.join(__dirname, 'saida', 'ruido-alto-antes.wav'), sujoAlto);
escreverWav(path.join(__dirname, 'saida', 'ruido-alto-depois.wav'), altoSai);
console.log('RNNOISE: TUDO OK');
