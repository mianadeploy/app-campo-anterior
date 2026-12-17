// Ciclo 22e (item 1) – equalização celular × PC: resumo de cada registro do Diário (id → hash) que vai no meta do pacote do dia.
// A MESMA normalização de tools/equalizacao.py (o teste cruzado CA-409 confere os dois lados com os mesmos registros):
//   campos (nesta ordem) CAMPOS_EQ; texto: NFC, sem espaço nas pontas; horário em ms → segundos (inteiro); "H:MM" → "HH:MM";
//   marca (anulado, interno, apagado): "1" ou ""; tags: NFC, sem repetir, em ordem; fotos: os ids, em ordem; vazio / 0 / null → "".
//   Texto = "campo=valor" por linha; lista separada por \u001f. Hash = SHA-1 (UTF-8), 16 primeiros hexadecimais.
export const CAMPOS_EQ = ['k', 'dia', 'tipo', 'txt', 'desc', 'quem', 'tag', 'tags', 'sala', 'hora', 'ini', 'fim', 'dia_fim', 'ent', 'sai', 'sit', 'nome', 'empresa', 'funcao', 'fotos', 'anulado', 'interno', 'apagado'];
const TS = new Set(['hora', 'ini', 'fim']), MARCA = new Set(['anulado', 'interno', 'apagado']), HM = new Set(['ent', 'sai']);
const nfc = v => String(v).normalize('NFC').trim();
const ordena = l => [...new Set(l)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));   // por unidade de código; os valores são ASCII na prática
function norm(c, v) {
  if (MARCA.has(c)) return v ? '1' : '';
  if (v === undefined || v === null || v === '' || v === false) return '';
  if (c === 'tags') return ordena((Array.isArray(v) ? v : [v]).map(nfc).filter(Boolean)).join('\u001f');
  if (c === 'fotos') return ordena((Array.isArray(v) ? v : [v]).map(x => nfc(x && typeof x === 'object' ? (x.id || '') : x)).filter(Boolean)).join('\u001f');
  if (TS.has(c)) { const n = Number(v); return Number.isFinite(n) && n ? String(Math.floor(n / 1000)) : ''; }
  if (HM.has(c)) { const m = /^(\d{1,2}):(\d{2})$/.exec(nfc(v)); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : nfc(v); }
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  if (v === true) return '1';
  if (Array.isArray(v)) return v.map(nfc).join('\u001f');
  return nfc(v);
}
// ciclo 22g: o registro do dia (k 'ativd') leva também os lançamentos – "id:texto", em ordem de id, sem os apagados (só ele: o hash dos outros não muda)
const lancEq = r => (r.lanc || []).filter(l => l && l.id && !l.apagado).map(l => `${l.id}:${String(l.txt || '').normalize('NFC').trim()}`).sort().join('\x1f');
export const textoEq = r => CAMPOS_EQ.map(c => `${c}=${norm(c, (r || {})[c])}`).join('\n') + ((r || {}).k === 'ativd' ? `\nlanc=${lancEq(r)}\nprev=${String(r.prev || '').normalize('NFC').trim()}` : '');
// SHA-1 síncrono (sem crypto.subtle: vale também fora de contexto seguro)
export function sha1hex(str) {
  const b = new TextEncoder().encode(str), n = b.length, L = (((n + 8) >> 6) + 1) * 16, w = new Int32Array(L);
  for (let i = 0; i < n; i++) w[i >> 2] |= b[i] << (24 - (i % 4) * 8);
  w[n >> 2] |= 0x80 << (24 - (n % 4) * 8); w[L - 1] = n * 8;
  let h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0; const x = new Int32Array(80);
  const rol = (v, s) => (v << s) | (v >>> (32 - s));
  for (let o = 0; o < L; o += 16) {
    for (let t = 0; t < 80; t++) x[t] = t < 16 ? w[o + t] : rol(x[t - 3] ^ x[t - 8] ^ x[t - 14] ^ x[t - 16], 1);
    let a = h0, bb = h1, c = h2, d = h3, e = h4;
    for (let t = 0; t < 80; t++) {
      const f = t < 20 ? ((bb & c) | (~bb & d)) + 0x5A827999 : t < 40 ? (bb ^ c ^ d) + 0x6ED9EBA1 : t < 60 ? ((bb & c) | (bb & d) | (c & d)) + 0x8F1BBCDC : (bb ^ c ^ d) + 0xCA62C1D6;
      const tmp = (rol(a, 5) + f + e + x[t]) | 0; e = d; d = c; c = rol(bb, 30); bb = a; a = tmp;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + bb) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
  }
  return [h0, h1, h2, h3, h4].map(v => (v >>> 0).toString(16).padStart(8, '0')).join('');
}
export const hashReg = r => sha1hex(textoEq(r)).slice(0, 16);
