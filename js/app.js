// App de Campo · Miana Consulting – código genérico; nomes de projeto/cliente vêm do pacote de dados
import * as DB from './db.js';
import { makeZip, readZip } from './zip.js';
import { qrSvg } from './qr.js';
import { KB_COLS, KB_CSS, kbModelo, kbHtml, kbPos, kbUMTxt } from './kanban.js';
import { hashReg, textoEq } from './equaliza.js';

export const APP_VERSION = '1.22.0';
const DITAR = 'use o microfone do teclado para ditar';
const ACEITA_PACOTE = '.zip,.json,application/zip,application/x-zip-compressed,application/json,application/octet-stream';
const ETAPAS = ['Conferido', 'Preparado', 'Desceu', 'Na doca', 'Embarcado'];   // CHAVES das etapas (campo dos eventos): não mudam
// ciclo 22d (item 6): "Desceu" passa a "Movimentação vertical" (elevador, talha ou guindaste) – só o rótulo; o histórico não é reescrito
const ROT_ETAPAS = ['Conferido', 'Preparado', 'Movimentação vertical', 'Na doca', 'Embarcado'];
const ROT_CURTO = ['Conferido', 'Preparado', 'Mov. vertical', 'Na doca', 'Embarcado'];
const PROX = ['1 Conferir', '2 Preparar', '3 Mov. vertical', '4 Levar à doca', '5 Embarcar', '6 Embarcado'];
// motivos e rótulos de escopo: do pacote de dados (seed.escopo); aqui só o padrão genérico
const ESCOPO_PADRAO = { motivos_fora: ['Lote anterior (já retirado)', 'Duplicado na lista', 'Outro (documentado)'],
  motivos_diverg: ['Não encontrado', 'Não está no site'], rotulo_fora: 'Fora do escopo (motivo documentado)', rotulo_diverg: 'Não encontrado / não está no site' };
const ESC = () => ({ ...ESCOPO_PADRAO, ...((S.seed && S.seed.escopo) || {}) });
// v1.6.0 (ciclo 10) – "Preparação do site": a lista vem do pacote de dados (seed.preparacao, montada a partir do config do escritório);
// pacote de dados sem ela (anterior ao ciclo 10): vale esta lista mínima.
const PREP_PADRAO = [{ id: 'container', nome: 'Container' }, { id: 'elevador', nome: 'Elevador consertado' }, { id: 'gerador', nome: 'Gerador' }];
const prepBase = () => (S.seed && Array.isArray(S.seed.preparacao) && S.seed.preparacao.length ? S.seed.preparacao : PREP_PADRAO);
// v1.6.2: mais os itens acrescentados no aparelho ("+ Adicionar item", no Resumo) – vão no pacote do dia e aparecem no painel
// v1.7.0: nome igual sem diferenciar maiúsculas, acentos, traços nem espaços – item criado à mão no aparelho que depois chega no pacote de
// dados não aparece duas vezes (ver unificarPrep); e cada item aceita várias fotos (p.fotos; p.foto continua sendo a última, para as versões anteriores)
const prepNorm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const prepFotos = p => (p && Array.isArray(p.fotos) ? p.fotos : (p && p.foto ? [p.foto] : []));
const prepItens = () => { const b = prepBase(), ids = new Set(b.map(x => x.id)), nomes = new Set(b.map(x => prepNorm(x.nome)));
  return [...b, ...Object.values(S.meta.prep || {}).filter(p => p && p.novo && !p.removido && !p.convertido && !ids.has(p.id) && !nomes.has(prepNorm(p.nome))).sort((a, c) => (a.criado || 0) - (c.criado || 0)).map(p => ({ id: p.id, nome: p.nome, novo: 1 }))]; };
const S = { seed: null, itens: [], byId: new Map(), estado: new Map(), meta: {}, planta: 'L0', view: 'planta',
            zoom: { s: 1, x: 0, y: 0 }, painel: null, plantaUrls: {}, salasEd: [], edit: false, draw: null,
            filtro: null, abertos: {}, det: false, detIt: new Set(), eqSel: null, fq: {}, alias: {}, aliasInv: {}, fotosSala: new Map(), fotosPlaq: new Map(), thumbUrl: new Map(), ultPac: null };
const $ = (sel, el = document) => el.querySelector(sel);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v; else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
};
const fmtD = d => new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const hoje = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };
const slug = s => String(s || '').replace(/[^A-Za-z0-9]+/g, '');
// nome de arquivo válido no Windows/OneDrive: sem \ / : * ? " < > | nem caracteres de controle
export const nomeArq = s => String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-. ]+|[-. ]+$/g, '') || 'sem-nome';
// foto de sala de pacotes antigos (…_SALA:<id>_SALA_FT-0001.jpg) → AAAAMMDD_<SALA>_SALA_FT-NNNN.jpg; qualquer nome sai limpo
export const nomeFoto = n => nomeArq(String(n || '').replace(/_SALA:[^_]*_SALA_/, '_SALA_'));
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('acao'); t.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 2200); }
// aviso com um botão (ex.: "Foto apagada – desfazer"), por alguns segundos
function toastAcao(msg, rotulo, fn, ms = 6000) {
  const t = $('#toast'); t.innerHTML = ''; t.classList.add('on', 'acao'); clearTimeout(toast._t);
  t.append(h('span', {}, msg), h('button', { type: 'button', id: 'btnToastAcao', onclick: async () => { t.classList.remove('on', 'acao'); clearTimeout(toast._t); await fn(); } }, rotulo));
  toast._t = setTimeout(() => t.classList.remove('on', 'acao'), ms);
}

// ---------- navegação (ciclo 7): o "voltar" do Android fecha a camada de cima ----------
// Cada camada aberta (painel da sala, sala limpa, ficha, Lista/Resumo/Equipamentos, vista do equipamento) vale um passo no
// histórico do navegador. Abaixo delas há um passo de guarda: ao chegar na raiz, o app pergunta "Sair do app?".
// A guarda só é criada depois do primeiro toque (o Chrome ignora, no botão voltar, passos criados sem toque).
const NAV = { pilha: [], guarda: false, pend: 0 };
const passo = d => { try { history.pushState({ appcampo: 1, d }, ''); } catch { /* sem histórico (arquivo local): vale só a pilha */ } };
function garantirGuarda() {
  if (NAV.guarda) return; NAV.guarda = true;
  const d = $('#sair'); if (d) d.remove();
  if (!(history.state && history.state.appcampo)) passo(0);
}
function recuar(n) { if (n > 0) { NAV.pend++; try { history.go(-n); } catch { NAV.pend--; } } }
function fecharAte(d) { while (NAV.pilha.length > d) NAV.pilha.pop().fechar(); }
function empilhar(tipo, fechar) { garantirGuarda(); NAV.pilha.push({ tipo, fechar }); passo(NAV.pilha.length); }
// fechar pela tela (✕, Cancelar, Salvar, ← Voltar): fecha já a camada (e as de cima) e recua o histórico
function desempilhar(tipo) {
  const i = NAV.pilha.map(c => c.tipo).lastIndexOf(tipo); if (i < 0) return false;
  const n = NAV.pilha.length - i; fecharAte(i); recuar(n); return true;
}
// troca a pilha inteira (ex.: "Ir para a sala" a partir da vista do equipamento)
function substituir(novas) {
  const n = NAV.pilha.length; fecharAte(0); garantirGuarda(); NAV.pilha = novas; const m = novas.length;
  if (m < n) recuar(n - m); else for (let d = n + 1; d <= m; d++) passo(d);
}
function perguntarSair() {
  if ($('#sair')) return;
  document.body.append(h('div', { id: 'sair', onclick: ev => { if (ev.target.id !== 'btnSairSim') garantirGuarda(); } }, h('div', { class: 'mbox' }, h('h2', {}, 'Sair do app?'),
    h('p', {}, 'Nada se perde: o que foi registrado fica guardado neste aparelho. Para sair, aperte "voltar" mais uma vez.'),
    h('div', { class: 'acts' }, h('button', { id: 'btnSairSim', onclick: () => { try { window.close(); } catch { /* o navegador não deixa fechar */ } history.back(); } }, 'Sair'),
      h('button', { class: 'primary', id: 'btnSairNao' }, 'Continuar no app')))));
}
window.addEventListener('popstate', ev => {
  const st = ev.state, meu = NAV.pend > 0; if (meu) NAV.pend--;
  if (!(st && st.appcampo)) { if (meu) return; fecharAte(0); NAV.guarda = false; perguntarSair(); return; }  // chegou na raiz
  if (!meu) fecharAte(st.d);
  if (st.d !== NAV.pilha.length) { try { history.replaceState({ appcampo: 1, d: NAV.pilha.length }, ''); } catch { /* idem */ } }
});
for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, garantirGuarda, { capture: true, once: true });

// ---------- sala atual e vistoria automática (ciclo 7) ----------
// O app não sabe onde o conferente está; deduz pela sala em que ele mexe. "Sala atual" = a última sala cujo painel foi aberto,
// até abrir outra, ficar mais de 2 min na planta sem painel, ou fechar o dia. A janela de vistoria da sala vai da 1ª à última
// ação feita nela (conferir, etapa, foto, nota, item novo); só olhar não abre janela. Tudo vai em vistorias.json (casar fotos).
const DOIS_MIN = 120e3;
const codSala = s => !s ? '' : s.tipo === 'sala' || s.tipo === 'externa' || !s.tipo ? (s.codigo && s.codigo !== '?' ? s.codigo : s.id) : (s.id === '__SL__' ? s.codigo : (s.nome || s.codigo || s.id));
// v1.5.1 (ciclo 9b): não há mais a chave "Inspeção". TODA entrada numa sala (planta, lista, busca, vista do equipamento) abre uma
// janela nova, com nº novo, e mostra a tela de abertura com QR novo – mesmo que seja a mesma sala de antes. A janela vai da abertura
// do painel à saída (evento "vistoria" com modo "inspecao"). Voltar de uma ficha ou de um filtro dentro da sala aberta não abre janela.
// Marcação (buffer, fornos…) e porta do elevador nunca viram sala: a janela, o QR e as fotos vão para a sala oficial da marcação
// (campo "sala" da marcação no pacote de dados; na falta, a sala sob ela) e a marcação fica no campo "marcacao".
function oficialDe(s) {
  if (!s || s.tipo !== 'marca' || !S.seed) return s;
  const pl = s.planta || s.nivel || S.planta, todas = ((S.seed.plantas[pl] || {}).salas || []);
  const o = s.sala && (salasDe(pl).find(x => x.id === s.sala && x.tipo !== 'marca') || todas.find(x => x.id === s.sala && x.tipo !== 'marca'));
  return (o && { ...o, planta: pl }) || salaSob({ ...s, planta: pl }) || s;
}
const nomeMarca = s => s.nome || s.codigo || s.id;
async function proxSeq(chave) { const n = ((await DB.get('meta', chave)) || 0) + 1; await DB.put('meta', n, chave); return n; }
const idAtual = () => (S.meta.vistoria && S.meta.vistoria.abriu ? S.meta.vistoria.sala : null);
// ciclo 22e (item 2): chave "Inspeção predial". Ligada (padrão; volta a ligada a cada Cheguei): como acima. Desligada: abrir a sala é CONSULTA – sem
// janela nova, sem QR, sem evento; ação feita na sala (foto, conferir, etapa, item novo, transferência) continua com a sala e abre a janela pela regra
// "da 1ª à última ação" (evento "vistoria" sem modo "inspecao"). "📺 Mostrar QR" na sala abre a janela de inspeção na hora, mesmo desligada.
// A regra "inspecionada = ≥1 foto da sala" não muda. A troca vira evento "sistema" (o fechamento lista os períodos desligada).
const inspLigada = () => S.meta.inspPredial !== 0;
async function setInspecao(on, porque = '') {
  if (espelho()) return;
  on = on ? 1 : 0; if ((inspLigada() ? 1 : 0) === on) return;
  S.meta.inspPredial = on; await DB.put('meta', on, 'inspPredial');
  await log('sistema', null, 'inspeção predial', on ? 'ligada' : 'desligada', porque ? { motivo: porque } : {});
  const v = S.meta.vistoria, s = S.painel;
  if (v && v.abriu && (!!v.insp !== !!on) && s && v.sala === oficialDe(s).id) await entrouSala(s);   // a sala aberta passa ao modo novo (ligada: janela + QR)
  else if (v && v.insp && !on) await encerrarVistoria();
  renderStatus();
}
async function alternarInspecao() {
  const on = !inspLigada();
  if (!on && !confirm('Desligar a inspeção predial?\n\nAbrir uma sala vira consulta: sem janela nova e sem tela de QR. Foto, conferência, etapa ou item novo na sala continuam registrados com a sala.\n\nVolta a ligada no próximo "Cheguei".')) return;
  await setInspecao(on); toast(on ? '🔎 Inspeção predial ligada: abrir a sala abre janela e mostra o QR' : '👁 Inspeção predial desligada: abrir a sala é só consulta');
}
async function entrouSala(s, forcaInsp) {
  if (espelho()) return;
  const agora = Date.now(), o = oficialDe(s), insp = forcaInsp || inspLigada();
  if (S.meta.vistoria) await encerrarVistoria(agora);
  S.meta.vistoria = insp ? { sala: o.id, rot: codSala(o), abriu: agora, ini: agora, ult: null, n: 0, fora: null, insp: 1, seq: await proxSeq('inspSeq'), telas: [],
    ...(o !== s ? { marcacao: nomeMarca(s), marca_id: s.id } : {}) }
    : { sala: o.id, rot: codSala(o), abriu: agora, ini: null, ult: null, n: 0, fora: null, consulta: 1, ...(o !== s ? { marcacao: nomeMarca(s), marca_id: s.id } : {}) };
  await DB.put('meta', S.meta.vistoria, 'vistoria');
  if (S.painel && S.painel.id === s.id && !window.__SEM_QR__) telaAbertura(s);  // a janela acabou de abrir (os testes antigos desligam a exibição automática)
  S.meta.recentes = [o.id, ...(S.meta.recentes || []).filter(x => x !== o.id)].slice(0, 8); await DB.put('meta', S.meta.recentes, 'recentes');
  renderStatus();
}
async function encerrarVistoria(saiu = Date.now()) {
  const v = S.meta.vistoria; if (!v) return;
  S.meta.vistoria = null; await DB.put('meta', null, 'vistoria');
  if (v.consulta && !v.ini) { renderStatus(); return; }   // ciclo 22e: consulta sem ação (chave desligada) não grava nada
  // com ações: evento "fim" no horário da última ação (janela = ini → fim); sem ações: só a visita.
  // Inspeção: a janela vai da abertura do painel até a saída da sala, com ou sem ação.
  const t = v.insp ? saiu : (v.ult || saiu);
  await DB.put('eventos', { ts: t, tipo: 'vistoria', id: v.sala, campo: v.ini ? 'fim' : 'visita', valor: new Date(t).toISOString(), sala: v.sala, rot: v.rot,
    ini: v.ini, fim: v.insp ? saiu : v.ult, abriu: v.abriu, saiu, n: v.n, auto: 1, exportado: 0,
    ...(v.insp ? { modo: 'inspecao', ordem: v.seq, telas: v.telas || [] } : {}),  // "seq" é a chave do registro de eventos: não usar
    ...(v.marcacao ? { marcacao: v.marcacao, marca_id: v.marca_id } : {}) });
  renderStatus();
}
function acaoNaSala(ts) {
  const v = S.meta.vistoria; if (!v || !v.abriu) return;
  v.ini = v.ini || ts; v.ult = ts; v.n = (v.n || 0) + 1; return DB.put('meta', v, 'vistoria');
}
// janela aberta pela regra antiga (até a v1.5.0, modo inspeção desligado: "só ação conta") que ficou no aparelho: fecha como
// fechava antes, no horário da última ação – nenhuma janela antiga se perde. Daqui em diante todas nascem pela regra nova.
async function migrarJanelaAntiga() {
  const v = S.meta.vistoria; if (!v || !v.abriu || v.insp || v.consulta) return;   // ciclo 22e: a consulta (chave desligada) não é janela antiga
  await encerrarVistoria(v.fora || v.ult || v.abriu);
  try { localStorage.removeItem('appcampo.insp'); } catch { /* sem armazenamento */ }
}
function renderTopo() {
  const m = $('#btnMenu'); if (m) m.onclick = () => { if (S.seed) abrirMenu(); };
  const d = $('#btnDiario'); if (d) { d.onclick = abrirDiario; d.hidden = !S.seed; }
}
// "Mostrar QR": a tela de abertura da janela desta sala; se a janela já fechou (2 min na planta, fechar o dia), abre outra
async function mostrarQR(s) {
  if (espelho()) return;
  const v = S.meta.vistoria;
  if (!v || v.sala !== oficialDe(s).id || !v.insp) await entrouSala(s, true);   // ciclo 22e: com a chave desligada, o QR abre a janela de inspeção na hora
  if (!$('#abertura')) telaAbertura(s);
}
function abrirMenu() {
  const s = S.painel, v = S.meta.vistoria;
  modal(h('div', { class: 'ficha', id: 'menu' }, h('h2', {}, 'Menu'),
    h('div', { class: 'menu-ops' },
      h('button', { id: 'mnCalibrar', onclick: () => { fecharModal(); setTimeout(telaCalibrar, 150); } }, '🕒 Calibrar relógio (fotógrafo)'),
      s && v && v.sala === oficialDe(s).id ? h('button', { id: 'mnAbertura', onclick: () => { fecharModal(); setTimeout(() => mostrarQR(s), 150); } }, `📺 Mostrar QR de ${codSala(oficialDe(s))}`) : null,
      h('button', { id: 'mnInsp', onclick: () => { fecharModal(); setTimeout(alternarInspecao, 150); } }, inspLigada() ? '👁 Desligar a inspeção predial (só consultar salas)' : '🔎 Ligar a inspeção predial'),
      h('button', { id: 'mnEntregar', onclick: () => { fecharModal(); setTimeout(entregarAparelho, 150); } }, '📲 Entregar este aparelho')),
    h('p', { class: 'sub' }, 'Calibrar relógio: o fotógrafo fotografa essa tela no início do dia; a foto dá o desvio do relógio da câmera.'),
    h('p', { class: 'sub', id: 'mnAparelho' }, `Aparelho: ${S.meta.aparelho.nome} · ${inativo() ? 'INATIVO (os dados estão em outro aparelho)' : 'ativo'}. Entregar: para passar o trabalho a outro aparelho (um em uso por vez).`),
    h('div', { class: 'acts' }, h('button', { type: 'button', onclick: fecharModal }, 'Fechar'))));
}
// ---------- tela de abertura da sala e calibração do relógio (ciclo 8) ----------
// O relógio da câmera do fotógrafo quase nunca bate com o do celular. Ao entrar numa sala (modo inspeção), o app mostra em tela
// cheia o código da sala, a hora com segundos e um QR "sala|data-hora ISO|nº"; o fotógrafo fotografa a tela e, no escritório,
// essa foto abre a sala para as fotos seguintes dele. O QR só leva o identificador da sala, a hora e o nº (nada de projeto).
const p2 = n => String(n).padStart(2, '0');
export const isoLocal = ts => { const d = new Date(ts), o = -d.getTimezoneOffset(), a = Math.abs(o);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}${o >= 0 ? '+' : '-'}${p2(Math.floor(a / 60))}:${p2(a % 60)}`; };
const horaSeg = ts => { const d = new Date(ts); return `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
// v1.7.0 – bateria: com o app oculto (outra aba, outro app na frente, tela apagada) NADA roda; ao voltar, retoma.
// Todo temporizador repetitivo passa por repetir() e toda câmera aberta se registra em CAMS; o "visibilitychange" para e retoma os dois.
// O app não usa bloqueio de tela (wake lock), localização nem tarefas periódicas do service worker.
const REPET = new Map(), CAMS = new Set(); let _rid = 0;
function repetir(fn, ms, nome) { const id = ++_rid, r = { fn, ms, nome, iv: document.hidden ? null : setInterval(fn, ms) }; REPET.set(id, r); return id; }
function pararRepetir(id) { const r = REPET.get(id); if (r) { clearInterval(r.iv); REPET.delete(id); } }
export const estadoBateria = () => ({ oculto: document.hidden, timers: [...REPET.values()].filter(r => r.iv !== null).map(r => r.nome), registrados: [...REPET.values()].map(r => r.nome), cameras: [...CAMS].filter(c => c.ativa()).length, cameras_abertas: CAMS.size });
function aoMudarVisibilidade() {
  const oculto = document.hidden;
  for (const r of REPET.values()) { clearInterval(r.iv); r.iv = null; if (!oculto) { r.iv = setInterval(r.fn, r.ms); try { r.fn(); } catch { /* segue */ } } }
  for (const c of CAMS) { if (oculto) c.parar(); else c.retomar(); }
  window.__BATERIA__ = estadoBateria();
}
document.addEventListener('visibilitychange', aoMudarVisibilidade);
window.addEventListener('pagehide', () => { for (const c of CAMS) c.parar(); });
function telaCheia(conteudo, aoTique) {
  if ($('#abertura')) desempilhar('abertura');
  const el = h('div', { id: 'abertura', role: 'dialog', onclick: () => { if (!desempilhar('abertura')) fim(); } }, conteudo);
  const iv = repetir(() => aoTique(el), 250, 'relógio da tela de abertura');
  const fim = () => { pararRepetir(iv); el.remove(); };
  document.body.append(el); aoTique(el); empilhar('abertura', fim);
}
async function telaAbertura(s) {
  const v = S.meta.vistoria, o = oficialDe(s); if (!v || v.sala !== o.id || !v.insp) return;
  const ts = Date.now(), cod = codSala(o), txt = `${o.id}|${isoLocal(ts)}|${v.seq}`;  // o QR leva a sala oficial, nunca a marcação
  v.telas = [...(v.telas || []), ts]; await DB.put('meta', v, 'vistoria');
  telaCheia(h('div', { class: 'ab-box', 'data-qr': txt },
    h('div', { class: 'ab-rot' }, 'SALA'),
    h('div', { class: 'ab-cod', id: 'abCod', style: `font-size:min(${Math.round(130 / Math.max(6, cod.length))}vw,17vh)` }, cod),
    h('div', { class: 'ab-nome' }, [Array.isArray(o.codigos) && o.codigos.length > 1 ? codigosDe(o) : '', o.nome && o.nome !== cod ? o.nome : ''].filter(Boolean).join(' · ')),
    o !== s ? h('div', { class: 'ab-marc', id: 'abMarc' }, `marcação: ${nomeMarca(s)}`) : null,
    h('div', { class: 'ab-data' }, new Date(ts).toLocaleDateString('pt-BR'), h('b', { id: 'abHora' }, horaSeg(ts))),
    h('div', { class: 'ab-qr', id: 'abQr', html: qrSvg(txt) }),
    h('div', { class: 'ab-pe' }, `nº ${v.seq} · fotografe esta tela ao entrar na sala · toque para fechar`)),
    el => { const hr = el.querySelector('#abHora'); if (hr) hr.textContent = horaSeg(Date.now()); });
}
async function telaCalibrar() {
  const n = await proxSeq('calSeq'); let ult = '';
  await log('sistema', null, 'calibração do relógio', isoLocal(Date.now()));
  telaCheia(h('div', { class: 'ab-box cal' },
    h('div', { class: 'ab-rot' }, 'CALIBRAR RELÓGIO'),
    h('div', { class: 'ab-cod', id: 'abHora' }, ''),
    h('div', { class: 'ab-data', id: 'abDia' }, ''),
    h('div', { class: 'ab-qr', id: 'abQr' }),
    h('div', { class: 'ab-pe' }, 'fotografe esta tela com a câmera, no início do dia · toque para fechar')),
    el => {  // o QR acompanha o relógio, segundo a segundo: a foto dá o desvio do relógio da câmera
      const agora = Date.now(), iso = isoLocal(agora); if (iso === ult) return; ult = iso;
      el.querySelector('#abHora').textContent = horaSeg(agora); el.querySelector('#abDia').textContent = new Date(agora).toLocaleDateString('pt-BR');
      const q = el.querySelector('#abQr'); q.innerHTML = qrSvg(`CAL|${iso}|${n}`); q.dataset.qr = `CAL|${iso}|${n}`;
    });
}
async function tique() {
  const v = S.meta.vistoria; if (!v || !v.abriu) return;
  const naPlanta = S.view === 'planta' && !S.painel && !S.eqSel && !$('#modal').classList.contains('on') && !$('#abertura') && !$('#camera');
  if (!naPlanta) { if (v.fora) { v.fora = null; await DB.put('meta', v, 'vistoria'); } }
  else if (!v.fora) { v.fora = Date.now(); await DB.put('meta', v, 'vistoria'); }
  else if (Date.now() - v.fora > DOIS_MIN) await encerrarVistoria(v.fora);
  renderStatus();
}
// vistoria manual (até a v1.3.x) que ficou aberta: fecha no horário do último evento de item daquela passada
// (os eventos seguidos, sem intervalo maior que 30 min, a partir do início)
async function migrarVistoriaManual() {
  const v = S.meta.vistoria; if (!v || v.abriu) return;
  const ts = (await DB.all('eventos')).filter(e => ['item', 'lote', 'foto'].includes(e.tipo) && e.ts >= (v.ini || 0)).map(e => e.ts).sort((a, b) => a - b);
  let fim = v.ini || Date.now(); for (const t of ts) { if (t - fim > 30 * 60e3) break; fim = t; }
  await DB.put('eventos', { ts: fim, tipo: 'vistoria', id: v.sala, campo: 'fim', valor: new Date(fim).toISOString(), sala: v.sala, ini: v.ini, fim,
    migrado: 'vistoria manual sem fim: fechada no último evento', exportado: 0 });
  S.meta.vistoria = null; await DB.put('meta', null, 'vistoria');
}

// ---------- estado ----------
const novoEstado = id => ({ id, c: [0, 0, 0, 0, 0], enc: '', estado: '', onde: '', com: '', fotos: [], fora: '', fora_obs: '', diverg: '', diverg_obs: '', cr: '', ts: 0 });
const est = id => S.estado.get(id) || estInicial(id);   // ciclo 22d: unidade vinda do PC começa com as etapas herdadas (c0)
// fora do escopo (motivo documentado) e divergência (não encontrado / não está no site, com comentário e foto):
// os dois saem da planta e das pendências; ficam na lista, no histórico e no pacote, cada um contado à parte
const foraEsc = it => !!est(it.id).fora;
const divEsc = it => !!est(it.id).diverg;
const ativos = lista => lista.filter(it => !foraEsc(it) && !divEsc(it));
const prevista = it => /prevista/.test(it.pos_fonte || '');
function proxima(it) {
  const e = est(it.id).c;
  if (!e[0]) return 0; if (!e[1]) return 1; if (it.elev && !e[2]) return 2; if (!e[3]) return 3; if (!e[4]) return 4; return 5;
}
function progresso(lista) { // fração de etapas aplicáveis feitas (sem os itens fora do escopo)
  let tot = 0, ok = 0;
  for (const it of ativos(lista)) { const c = est(it.id).c; for (let k = 0; k < 5; k++) { if (k === 2 && !it.elev) continue; tot++; if (c[k]) ok++; } }
  return tot ? ok / tot : 0;
}
const conferidos = lista => ativos(lista).filter(it => est(it.id).c[0]).length;
const pendEtapa = (lista, k) => ativos(lista).filter(i => proxima(i) === k).length;

async function log(tipo, id, campo, valor, extra = {}) {
  if (espelho()) return;
  const ts = Date.now();
  await DB.put('eventos', { ts, tipo, id, campo, valor, exportado: 0, ...extra });
  if (tipo === 'item' || tipo === 'lote' || tipo === 'foto') await acaoNaSala(ts);
  if (!S.meta.pendentes) { S.meta.pendDesde = Date.now(); await DB.put('meta', S.meta.pendDesde, 'pendDesde'); }
  S.meta.pendentes = (S.meta.pendentes || 0) + 1; await DB.put('meta', S.meta.pendentes, 'pendentes');
  renderStatus();
}
// ---------- troca de aparelho (v1.6.0): um aparelho em uso por vez ----------
// Cada aparelho tem um id e um nome (vão no meta.json do pacote). "Entregar este aparelho" (menu ⋮) fecha o dia, gera o backup completo
// e deixa o aparelho INATIVO: faixa cinza, e registrar pede confirmação explícita. "Restaurar backup" torna o aparelho ativo.
function nomePadraoAparelho() {
  const ua = navigator.userAgent || '';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1)) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Celular' : 'Tablet';
  return 'Computador';
}
async function carregarAparelho() {
  let a = await DB.get('meta', 'aparelho');
  if (!a || !a.id) {
    const r = new Uint32Array(2); try { crypto.getRandomValues(r); } catch { r[0] = Math.random() * 2 ** 32; r[1] = Date.now() % 2 ** 32; }
    a = { id: 'AP-' + (r[0].toString(36) + r[1].toString(36)).slice(0, 10).toUpperCase(), nome: nomePadraoAparelho(), ativo: true, desde: Date.now() };
    await DB.put('meta', a, 'aparelho');
  }
  S.meta.aparelho = a;
}
const inativo = () => !!(S.meta.aparelho && S.meta.aparelho.ativo === false);
const espelho = () => !!S.meta.espelho;   // ciclo 18: app aberto no PC só para ver
class Inativo extends Error { constructor() { super('aparelho inativo'); this.inativo = true; } }
// registrar num aparelho inativo: pede confirmação explícita, uma vez por sessão (fica no histórico); sem ela, nada é gravado
function podeRegistrar() {
  if (espelho()) { const x = new Error('espelho'); x.espelho = true; throw x; }
  if (!inativo() || S._regInativo) return;
  if (!confirm('APARELHO INATIVO – os dados estão em outro aparelho.\n\nO que for registrado aqui pode conflitar com o que está sendo feito no outro aparelho. '
    + 'O certo é receber o trabalho de volta por "Restaurar backup" (Resumo).\n\nRegistrar aqui mesmo assim?')) throw new Inativo();
  S._regInativo = true;
  DB.put('eventos', { ts: Date.now(), tipo: 'sistema', id: null, campo: 'registro em aparelho inativo', valor: S.meta.aparelho.nome, exportado: 0 });
}
window.addEventListener('unhandledrejection', ev => { if (ev.reason && ev.reason.espelho) { ev.preventDefault(); toast('ESPELHO – só leitura: nada foi registrado'); return; } if (ev.reason && ev.reason.inativo) { ev.preventDefault(); toast('Nada foi registrado: este aparelho está inativo'); } if (ev.reason && ev.reason.presenca) ev.preventDefault(); });

async function setEstado(id, patch, campo, valor, extra = {}) {   // extra (ciclo 22d): origem do registro no evento (atividade, caixa, pecas, lancada_junto…)
  podeRegistrar();
  const e = { ...est(id), ...patch, ts: Date.now() };
  S.estado.set(id, e); await DB.put('estado', e);
  await log('item', id, campo, valor, extra);
}
// v1.11.0 – volume que junta várias caixas físicas (it.partes_m, do pacote de dados): só fica Conferido com todas as partes vistas, ou com a confirmação "conferir mesmo assim".
const partesM = it => +(it && it.partes_m) || 0;
const partesN = it => Math.min(+est(it.id).partes_n || 0, partesM(it));
const partesFaltam = (it, n = partesN(it)) => partesM(it) > 0 && n < partesM(it);
const confirmaPartes = (it, n = partesN(it)) => !partesFaltam(it, n) || confirm(`${it.vol || it.id}: partes vistas ${n} de ${partesM(it)}. Conferir mesmo assim?`);
// ciclo 20 (v1.13.0): comportamentos novos. Nos testes antigos (window.__TEST__) ficam desligados, a não ser que o teste peça (window.__C20__ = { ficha, troca, galeria, fechar, zoom });
// no aparelho valem sempre. Mesmo padrão de bloqueiaDrive (__BLOQUEIO_DRIVE__).
// ciclo 22f (item 9): como as do 22e, a marca __TEST__ só desliga no servidor local; no app publicado os comportamentos ficam sempre ligados
const c20Em = (k, host) => !(hostTeste(host) && window.__TEST__) || !!(window.__C20__ && window.__C20__[k]);
const c20 = k => c20Em(k, location.hostname);
// ciclo 20: "Conferido" = encontrado. Volume conferido antes da v1.10.2 sem "encontrado" marcado conta como encontrado no app (o histórico não muda).
const encDe = e => e.enc || (e.c && e.c[0] && !e.fora && !e.diverg ? 'S' : '');
async function toggleEtapa(it, k) {
  if (k === 2 && !it.elev) return;
  // ciclo 22d: volume desmontado ou dentro de caixa anda pelas peças / pela caixa; a unidade propaga (caixa → conteúdo, peça → volume)
  if (desmontado(it.id) || caixaDe(it.id)) { toast(desmontado(it.id) ? `${desmTxt(it.id)}: marque nas peças` : `Está na ${caixaDe(it.id)}: marque na caixa`); return; }
  if (unDe(it.id)) { const v = est(it.id).c[k] ? 0 : 1; await etapaUM(it.id, k, v, { origem: 'manual' }); if (v) fazParte(it.tag, { unid: [it.id], etapa: k, op: 'etapa' }); return; }
  const c = [...est(it.id).c]; c[k] = c[k] ? 0 : 1;
  if (k === 0 && c[0] && !confirmaPartes(it)) return;
  // v1.10.2 – "Conferido" já vale como "encontrado = Sim": quem marca Conferido não precisa abrir o volume para dizer que ele está ali. Só quando o
  // campo está vazio (um "Não" ou "Parcial" já registrado fica) e o volume não tem divergência nem está fora do escopo. Desmarcar não apaga.
  const e0 = est(it.id), achou = k === 0 && c[0] && !e0.enc && !e0.fora && !e0.diverg;
  await setEstado(it.id, achou ? { c, enc: 'S' } : { c }, ETAPAS[k], c[k]);
  if (c[k]) fazParte(it.tag, { unid: [it.id], etapa: k, op: 'etapa' });   // ciclo 22g (item 1c)
  // regra do crated: antes de embarcar o item deveria estar crated ou "não se aplica" – o app avisa, não bloqueia
  if (k === 4 && c[4] && !est(it.id).cr) setTimeout(() => toast('⚠ Embarcado sem Crated – marque "Crated" ou "não se aplica"'), 50);
}
// ---------- crated (v1.6.0): estado por item, fora da sequência das 5 etapas: não → sim → não se aplica ----------
const crDe = id => est(id).cr || '';
async function setCrated(it, v) {
  if (unDe(it.id)) { await etapaUM(it.id, 'cr', v, { origem: 'manual' }); return; }   // ciclo 22d: crated da caixa vale para o conteúdo
  if (desmontado(it.id) || caixaDe(it.id)) { toast(desmontado(it.id) ? 'Volume desmontado: crated nas peças' : `Está na ${caixaDe(it.id)}: crated na caixa`); return; }
  await setEstado(it.id, { cr: v, cr_ts: v ? Date.now() : 0, cr_por: v ? (S.meta.conferente || '') : '' }, 'Crated', v);
}
async function crateTodos(lst) {
  podeRegistrar();
  const ab = ativos(lst).filter(it => volAberto(it.id)).length, at = ativos(lst).filter(it => !volAberto(it.id)), alvo = at.filter(it => est(it.id).c[0] && !crDe(it.id)), semConf = at.filter(it => !est(it.id).c[0]).length;
  if (!alvo.length) { toast(ab ? 'Equipamento aberto: crated é volume a volume (caixa fechada)' : semConf ? 'Nenhum volume conferido sem crated – confira antes' : 'Todos os volumes já têm crated'); return; }
  const ts = Date.now();
  for (const it of alvo) {
    const e = { ...est(it.id), cr: 'S', cr_ts: ts, cr_por: S.meta.conferente || '', ts }; S.estado.set(it.id, e); await DB.put('estado', e);
    await log('item', it.id, 'Crated', 'S', { lote: 1 });
  }
  await log('lote', alvo[0].tag, 'Crated (todos)', alvo.length);
  refrescar(); toast(`${alvo.length} volume${alvo.length === 1 ? '' : 's'} crated${semConf ? ` · ${semConf} ainda não conferido${semConf === 1 ? '' : 's'} ficou de fora` : ''}`);
}
// ---------- preparação do site (v1.6.0): lista de prontidão no Resumo – feito / não feito, data, comentário e foto ----------
// v1.7.0 – o pacote de dados trouxe um item com o mesmo nome de um que foi acrescentado à mão neste aparelho: o que foi registrado no item
// feito à mão (feito, data, comentário, fotos) passa para o item do pacote e o feito à mão sai da lista. Nada se perde; fica no histórico.
async function unificarPrep() {
  const base = prepBase(), prep = S.meta.prep || {}; let mudou = false;
  for (const b of base) {
    const dup = Object.values(prep).filter(p => p && p.novo && !p.removido && p.id !== b.id && prepNorm(p.nome) === prepNorm(b.nome)); if (!dup.length) continue;
    for (const p of dup) {
      const at = prep[b.id] || {}, fotos = [...new Set([...prepFotos(at), ...prepFotos(p)])];
      const { novo, criado, ...resto } = p;
      prep[b.id] = { ...resto, ...(at.ts ? { feito: at.feito || p.feito || 0, data: at.data || p.data || '', com: at.com || p.com || '' } : {}), id: b.id, nome: b.nome, fotos, foto: fotos[fotos.length - 1] || '', ts: Date.now(), unificado_de: p.id };
      prep[p.id] = { ...p, removido: 1, unificado_em: b.id, ts: Date.now() };
      for (const fid of prepFotos(p)) { const f = await DB.get('fotos', fid); if (f) await DB.put('fotos', { ...f, prep: b.id }); }
      await log('prep', b.id, 'item unificado', p.nome, { de: p.id }); mudou = true;
    }
  }
  if (mudou) { S.meta.prep = { ...prep }; await DB.put('meta', S.meta.prep, 'prep'); }
}
async function setPrep(b, patch, campo, valor) {
  podeRegistrar();
  const p = { feito: 0, data: '', com: '', foto: '', ...(S.meta.prep[b.id] || {}), ...patch, id: b.id, nome: b.nome, ts: Date.now(), por: S.meta.conferente || '' };
  if (patch && 'fotos' in patch) p.foto = p.fotos[p.fotos.length - 1] || '';   // "foto" = a última (o que as versões anteriores entendem)
  S.meta.prep = { ...S.meta.prep, [b.id]: p }; await DB.put('meta', S.meta.prep, 'prep');
  await log('prep', b.id, campo, valor);
}
// ---------- v1.9.0 – nº de série (S/N) por equipamento ----------
// O pacote de dados traz, em cada equipamento, o S/N dos documentos como está na fonte (sn_doc) e o mesmo texto pronto para comparar
// (sn_chaves: maiúsculas, só letras e algarismos; pode haver mais de um serial). No campo digita-se o que está na PLAQUETA e tira-se a foto
// dela. O app compara ignorando maiúsculas, espaços, traços e outros sinais (zeros à esquerda contam) e diz "confere" ou "DIVERGE".
// NUNCA corrige nada sozinho: guarda o que foi digitado, como foi digitado. Vai no pacote do dia (seriais.json) e no backup.
const SN_TXT = { av: 'a verificar em campo', ok: 'confere', div: 'DIVERGE', sem: 'sem serial nos documentos – ler a plaqueta', seml: 'sem serial nos documentos – plaqueta lida', nb: 'não bate com nenhum – conferir' };
// v1.10.0: equipamento com VÁRIOS seriais nos documentos cuja plaqueta não é igual a nenhum deles não é "DIVERGE" (não se sabe qual módulo é qual):
// o selo é "não bate com nenhum dos N – conferir". "DIVERGE" fica para quem tem um serial só.
const snN = e => e.sn_n || Math.max(1, (e.sn_chaves || []).length - 1);
const snTxt = (tag, k = snVerif(tag)) => (k === 'nb' ? `não bate com nenhum dos ${snN(eqDe(tag) || {})} – conferir` : SN_TXT[k] || '');
export const snNorm = s => String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
const eqDe = tag => ((S.seed && S.seed.equips) || []).find(e => e.tag === tag) || null;
const snTem = () => ((S.seed && S.seed.equips) || []).some(e => 'sn_doc' in e);   // pacote de dados anterior ao S/N: nada é afirmado
const snReg = tag => (S.meta.sn || {})[tag] || {};
function snVerif(tag) {
  const e = eqDe(tag); if (!e || !('sn_doc' in e)) return '';
  const ch = e.sn_chaves || [], p = snNorm(snReg(tag).sn);
  if (!ch.length) return p ? 'seml' : 'sem';
  return !p ? 'av' : ch.includes(p) ? 'ok' : e.sn_tipo === 'varios' ? 'nb' : 'div';
}
const snPend = k => k === 'av' || k === 'div' || k === 'sem' || k === 'nb';
const snBusca = tag => { const e = eqDe(tag) || {}; return `${e.sn_doc || ''} ${snReg(tag).sn || ''} ${(e.cod_vend || []).join(' ')}`.toLowerCase(); };   // v1.16.1: a busca acha também o código do vendedor (etiqueta)
const snCasa = (tag, t) => { const b = snBusca(tag), n = t.replace(/[^0-9a-z]/g, ''); return !!b.trim() && (b.includes(t) || (n.length > 2 && b.replace(/[^0-9a-z]/g, '').includes(n))); };
async function setSN(tag, valor) {
  podeRegistrar();
  const sn = String(valor || '').trim().slice(0, 80);
  S.meta.sn = { ...(S.meta.sn || {}), [tag]: { ...snReg(tag), tag, sn, ts: Date.now(), por: S.meta.conferente || '' } }; await DB.put('meta', S.meta.sn, 'sn');
  await log('sn', tag, 'S/N na plaqueta', sn, { ver: snTxt(tag) });
}
// sala em que a foto da plaqueta é registrada: a sala aberta agora; senão, onde está a maior parte dos volumes do equipamento
function salaDoEquip(tag) {
  const a = idAtual(), sa = a ? salaPorId(a) : null, g = sa ? null : resumoLocais(itensDoEquip(tag))[0], s = sa || (g && g.s) || null, o = s ? oficialDe(s) : null;
  return o ? (o.codigo && o.codigo !== '?' ? o.codigo : o.id) : ((itensDoEquip(tag)[0] || {}).sala || 'GERAL');
}

// ---------- carga ----------
async function carregar() {
  S.meta.espelho = (await DB.get('meta', 'espelho')) || null; DB.soLeitura(!!S.meta.espelho);   // ciclo 18: antes de qualquer gravação
  await carregarAparelho(); S.meta.prep = (await DB.get('meta', 'prep')) || {}; S.meta.sn = (await DB.get('meta', 'sn')) || {}; S.meta.diario = (await DB.get('meta', 'diario')) || {}; S._horas = null;   // o kanban relê as horas das etapas depois de carregar ou restaurar
  const seed = await DB.get('meta', 'seed');
  if (!seed) return false;
  // pacote de dados antigo (v1.1) sem a ligação sala limpa → L2: a sala limpa passa a abrir pelo L2
  if (seed.plantas.SL && !seed.plantas.SL.pai && seed.plantas.L2) seed.plantas.SL.pai = 'L2';
  S.seed = seed;
  const novos = await DB.all('novos');
  S.itens = [...seed.itens, ...novos];
  S.byId = new Map(S.itens.map(i => [i.id, i]));
  S.estado = new Map((await DB.all('estado')).map(e => [e.id, e]));
  S.meta.unidades = (await DB.get('meta', 'unidades')) || {}; S.unVer = (S.unVer || 0) + 1; await migrarCaixasProvisorias();   // ciclo 22d
  S.salasEd = await DB.all('salas');
  for (const k of ['pendentes', 'ultimoFechamento', 'ultFech', 'ftSeq', 'novoSeq', 'conferente', 'vistoria', 'pendDesde', 'recentes', 'shareRecusado', 'lembDrive', 'apelidosPC', 'voltas', 'dadosNovos', 'inspPredial']) S.meta[k] = await DB.get('meta', k);
  await unificarPrep();   // v1.7.0: item da Preparação feito à mão que chegou no pacote de dados com o mesmo nome
  // nome da sala no Schedule (ex.: DOCA) ↔ sala da planta: "Onde está agora" pode guardar um ou outro
  S.alias = {}; S.aliasInv = {};
  for (const i of seed.itens) if (i.local && i.sala && i.sala !== i.local) { S.alias[i.sala] = i.local; S.aliasInv[i.local] = i.sala; }
  await migrarDivergencias(); await migrarVistoriaManual(); await migrarJanelaAntiga(); await indexarFotosSala();
  for (const nv of Object.keys(seed.plantas)) {
    const blob = await DB.get('arquivos', 'planta_' + nv);
    if (S.plantaUrls[nv]) URL.revokeObjectURL(S.plantaUrls[nv]);
    S.plantaUrls[nv] = blob ? URL.createObjectURL(blob) : seed.plantas[nv].img;
    const alt = seed.plantas[nv].img_sem_eq;
    if (alt) {
      const b2 = await DB.get('arquivos', 'planta_' + nv + '~sem');
      if (S.plantaUrls[nv + '~sem']) URL.revokeObjectURL(S.plantaUrls[nv + '~sem']);
      S.plantaUrls[nv + '~sem'] = b2 ? URL.createObjectURL(b2) : alt;
    }
  }
  return true;
}
// ciclo 8: cada foto de sala é um registro (sala, hora, origem, comentário, equipamento, ponto na planta). As fotos de
// "Notas / inspeção" de versões anteriores viram registros, sem perder nada. O índice em memória guarda só os metadados.
async function indexarFotosSala() {
  S.fotosSala = new Map(); S.fotosPlaq = new Map();
  for (const f of await DB.all('fotos')) {
    if (f.plaqueta && f.tag && !f.desc) { if (!S.fotosPlaq.has(f.tag)) S.fotosPlaq.set(f.tag, []); S.fotosPlaq.get(f.tag).push(f.id); }   // v1.9.0: fotos de plaqueta, por equipamento
    if (!String(f.item || '').startsWith('SALA:')) continue;
    if (!f.reg) { Object.assign(f, { sala_id: f.item.slice(5), origem: 'app', com: f.com || '', equip: f.equip || '', ponto: f.ponto || null, reg: 1, migrado: 'Notas / inspeção' }); await DB.put('fotos', f); }
    // v1.5.1: foto registrada numa marcação (até a v1.5.0) passa para a sala oficial; a marcação fica guardada. O nome do arquivo não muda.
    const mk = salaPorId(f.sala_id), of = mk && mk.tipo === 'marca' ? oficialDe(mk) : null;
    if (of && of !== mk) {
      Object.assign(f, { sala_id: of.id, item: 'SALA:' + of.id, sala: of.codigo && of.codigo !== '?' ? of.codigo : of.id, planta: of.planta || f.planta, marcacao: nomeMarca(mk), marca_id: mk.id });
      await DB.put('fotos', f);
    }
    const { blob, ...m } = f; if (!S.fotosSala.has(f.sala_id)) S.fotosSala.set(f.sala_id, []); S.fotosSala.get(f.sala_id).push(m);
  }
  for (const l of S.fotosSala.values()) l.sort((a, b) => a.ts - b.ts);
}
// na marcação aparecem as fotos da sala oficial; na sala unificada, também as das salas que entraram nela
function fotosDaSala(s) { const o = oficialDe(s); return [o.id, ...(o.juntou || [])].flatMap(id => S.fotosSala.get(id) || []).filter(m => !m.desc).sort((a, b) => a.ts - b.ts); }
// ciclo 6b: "não está no site / não encontrado" deixou de ser "fora do escopo" e passou a ser divergência
async function migrarDivergencias() {
  const md = new Set(ESC().motivos_diverg.concat(['Não está no site', 'Não encontrado']));
  for (const e of S.estado.values()) {
    if (e.fora && md.has(e.fora)) {
      const n = { ...e, diverg: e.fora, diverg_obs: e.fora_obs || '', fora: '', fora_obs: '', ts: Date.now(), migrado: 'fora→divergência' };
      S.estado.set(e.id, n); await DB.put('estado', n);
      await log('item', e.id, 'divergência (migrado de fora do escopo)', `${n.diverg}${n.diverg_obs ? ' – ' + n.diverg_obs : ''}`);
    }
  }
}
async function importarSeed(seed, imagens = {}) {
  if (!seed || !Array.isArray(seed.itens) || !seed.plantas) throw new Error('Pacote de dados inválido');
  // demonstração e controle não se misturam: o que foi registrado com um tipo de pacote não passa para o outro
  if (S.seed && !!S.seed.demo !== !!seed.demo && ((await DB.all('estado')).length || (await DB.all('novos')).length || (await DB.all('fotos')).length))
    throw new Error(S.seed.demo ? 'Este aparelho tem registros de DEMONSTRAÇÃO. Para carregar o pacote oficial, use antes "Zerar dados deste aparelho" (Resumo).'
      : 'Este aparelho tem registros do controle. Um pacote de DEMONSTRAÇÃO só entra num aparelho zerado ("Zerar dados deste aparelho", no Resumo, depois de fechar o dia).');
  await DB.put('meta', seed, 'seed');
  for (const [nv, blob] of Object.entries(imagens)) await DB.put('arquivos', blob, 'planta_' + nv);
  await log('sistema', null, 'seed', seed.versao);
}
// ciclo 22e (equalização no celular): antes de trocar o pacote de dados, o que o aparelho tem e o escritório ainda não recebeu (registro não
// enviado) ou que não casa com o pacote novo (volume / unidade com registro aqui que não existe nele; unidade mudada aqui depois da do pacote).
// Havendo algo: lista e pergunta; o padrão é NÃO importar (feche o dia e envie o pacote antes). Importar mesmo assim vira evento "sistema".
const ROT_DI_K = { ativ: 'Atividade', pres: 'Presença', ocor: 'Ocorrência', ponto: 'Ponto (Cheguei / Saí)', pessoa: 'Cadastro de pessoa', clima: 'Clima', dest: 'Foto destaque', pend: 'Pendência', prox: 'Próximo passo', planx: 'Plano do dia', grupo: 'Grupo', ativmod: 'Atividade recorrente', lote: 'Marcação em lote', eq117: 'Equipamento do Lote 117' };
const rotDiK = (k, r) => (k === 'fato' ? ((DI_FATO[(r || {}).tipo] || [])[1] || 'Fato') : ROT_DI_K[k] || (k ? `Diário – ${k}` : 'Diário'));
async function pendentesParaDados(seed) {
  const evs = (await DB.all('eventos')).filter(e => !e.exportado && e.tipo !== 'sistema'), fotos = (await DB.all('fotos')).filter(f => !f.exportado && !f.desc);
  const ids = new Set([...(seed.itens || []).map(i => i.id), ...(seed.unidades || []).flatMap(u => [u.id, ...(u.alias || [])])]);
  for (const u of Object.values(unLocal())) if (u && u.id) ids.add(u.id);
  for (const n of await DB.all('novos')) if (n && n.id) ids.add(n.id);   // item novo criado no aparelho: não é do pacote, mas não some
  const fora = [...S.estado.values()].filter(e => e && e.ts && !String(e.id).includes(':') && !ids.has(e.id)).map(e => e.id);   // SALA:… é a sala, não volume
  const doPac = new Map(); for (const u of seed.unidades || []) for (const k of [u.id, ...(u.alias || [])]) doPac.set(k, u);
  const unDiv = Object.values(unLocal()).filter(u => u && u.id && doPac.has(u.id) && (u.ts || 0) > (doPac.get(u.id).ts || 0)).map(u => u.id);
  const L = [];
  // ciclo 22e: registro do Diário (atividade, presença, ocorrência, anotação, ponto…) alterado e não enviado – um por registro, pelo tipo
  const evDi = evs.filter(e => e.tipo === 'diario'), evOut = evs.filter(e => e.tipo !== 'diario');
  if (evDi.length) { const reg = diReg(), ids = [...new Set(evDi.map(e => e.id))], por = {};
    for (const id of ids) { const r = reg[id] || {}, k = r.k || (evDi.find(e => e.id === id) || {}).k || ''; const rot = rotDiK(k, r); por[rot] = (por[rot] || 0) + 1; }
    L.push(`${ids.length} registro(s) do Diário não enviado(s) ao escritório: ` + Object.entries(por).map(([k, n]) => `${k} (${n})`).join('; ')); }
  if (evOut.length) { const por = {}; for (const e of evOut) { const k = `${e.tipo} ${e.id || ''}`.trim(); por[k] = (por[k] || 0) + 1; }
    L.push(`${evOut.length} registro(s) de volume / sala não enviado(s) ao escritório: ` + Object.entries(por).slice(0, 12).map(([k, n]) => (n > 1 ? `${k} (${n})` : k)).join('; ') + (Object.keys(por).length > 12 ? '…' : '')); }
  if (fotos.length) L.push(`${fotos.length} foto(s) não enviada(s)`);
  if (fora.length) L.push(`${fora.length} volume(s) / unidade(s) com registro neste aparelho que não existem no pacote novo: ${fora.slice(0, 12).join(', ')}${fora.length > 12 ? '…' : ''}`);
  if (unDiv.length) L.push(`${unDiv.length} unidade(s) mudada(s) neste aparelho depois da versão do pacote: ${unDiv.slice(0, 12).join(', ')}${unDiv.length > 12 ? '…' : ''}`);
  return L;
}
function podeImportarDados(seed) {
  return pendentesParaDados(seed).then(L => {
    window.__ANTES_DADOS__ = L; if (!L.length) return true;
    return new Promise(res => {
      const fim = async v => { fecharModal(); if (v) await log('sistema', null, 'pacote de dados importado com registros não enviados', `${seed.versao}: ${L.join(' | ').slice(0, 400)}`); res(v); };
      modal(h('div', { class: 'ficha', id: 'antesDados' }, h('h2', {}, '⚠ Antes de importar o pacote de dados'),
        h('p', {}, `Este aparelho tem o que o escritório ainda não recebeu ou que não casa com o pacote ${seed.versao}:`),
        h('ul', { id: 'antesDadosLista' }, ...L.map(t => h('li', {}, t))),
        h('p', { class: 'sub' }, 'O certo é fechar o dia e enviar o pacote antes; o escritório gera o pacote de dados novo já com isso. Nada se apaga ao importar, mas o que não existir no pacote novo deixa de aparecer.'),
        h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnDadosMesmoAssim', onclick: () => fim(true) }, 'Importar mesmo assim'),
          h('button', { type: 'button', class: 'primary', id: 'btnDadosNao', onclick: () => fim(false) }, 'Não importar'))));
      const b = $('#btnDadosNao'); if (b) b.focus();
    });
  });
}
async function importarArquivo(file) {
  if (file.name.toLowerCase().endsWith('.json')) {
    await importarSeed(JSON.parse(await file.text()));
  } else {
    const z = await readZip(file);
    if (tipoPacote(z) === 'espelho') return entrarEspelho(file, z);
    if (espelho()) throw new Error('ESPELHO – só leitura. Saia do espelho antes de carregar outro pacote.');
    if (tipoPacote(z) === 'volta') { if (!S.seed) throw new Error('Este é um pacote de volta do escritório. Carregue primeiro o pacote de dados.'); toast('Há atualização do escritório neste arquivo'); return receberEscritorio(file, z); }
    if (!z['seed.json']) throw new Error('O ZIP não tem seed.json');
    const seed = JSON.parse(new TextDecoder().decode(z['seed.json']));
    if (S.seed && c22e('dados') && !(await podeImportarDados(seed))) return 'cancelado';   // ciclo 22e: registro não enviado ou divergente → pergunta; padrão = não importar
    const imgs = {};
    for (const nv of Object.keys(seed.plantas)) {
      const k = Object.keys(z).find(n => n.endsWith(`plantas/${nv}.jpg`)); if (k) imgs[nv] = new Blob([z[k]], { type: 'image/jpeg' });
      const alt = seed.plantas[nv].img_sem_eq; const k2 = alt && Object.keys(z).find(n => n.endsWith(alt));
      if (k2) imgs[nv + '~sem'] = new Blob([z[k2]], { type: 'image/jpeg' });
    }
    await importarSeed(seed, imgs);
  }
}

// ---------- telas ----------
function renderStatus() {
  const p = S.meta.pendentes || 0, u = S.meta.ultimoFechamento;
  const el = $('#status'); if (!el) return;
  const velho = !u || (Date.now() - u) > 24 * 3600e3;
  el.innerHTML = '';
  el.append(...[S.seed ? h('span', { class: 'pill dados', id: 'pillDados', title: 'Versão do pacote de dados' }, `dados ${S.seed.versao}`) : null,
            S.seed && !espelho() ? h('button', { type: 'button', class: 'pill insp ' + (inspLigada() ? 'on' : 'off'), id: 'pillInsp', 'aria-pressed': String(inspLigada()), title: 'Inspeção predial: toque para ligar / desligar', onclick: alternarInspecao },
              inspLigada() ? '🔎 Inspeção' : '👁 Consulta') : null,
            h('span', { class: 'pill' + (p ? ' warn' : ''), id: 'pillPend' }, `${p} alteração(ões) a fechar`),
            h('span', { class: 'pill hide-sm' + (velho && p ? ' bad' : '') }, u ? `Último fechamento ${fmtD(u)}` : 'Nunca fechado'),
            idAtual() ? h('span', { class: 'pill vist', id: 'pillSala', title: 'Sala em que o app considera que você está' },
              `${S.meta.vistoria.consulta && !S.meta.vistoria.ini ? '👁' : '📷'} ${S.meta.vistoria.rot || S.meta.vistoria.sala}${S.meta.vistoria.marcacao ? ' · ' + S.meta.vistoria.marcacao : ''} · ${Math.max(0, Math.round((Date.now() - S.meta.vistoria.abriu) / 60e3))} min`) : null].filter(Boolean));
  renderTopo();
  const fx = $('#faixaDemo'); if (fx) fx.hidden = !(S.seed && S.seed.demo); document.body.classList.toggle('demo', !!(S.seed && S.seed.demo));
  const fi = $('#faixaInativo'); if (fi) fi.hidden = !inativo(); document.body.classList.toggle('inativo', inativo());
  const fe = $('#faixaEspelho'); if (fe) { fe.hidden = !espelho(); if (espelho()) { $('#faixaEspelhoTxt').textContent = `ESPELHO – só leitura · estado do escritório de ${fmtD(S.meta.espelho.gerado)}`; $('#btnSairEspelho').onclick = sairEspelho; } } document.body.classList.toggle('espelho', espelho());
}
// Lista, Resumo e Equipamentos são uma camada sobre a planta: o voltar retorna à planta, com o zoom de antes
function nav(view) {
  if (view === 'planta') { substituir([]); S.view = 'planta'; render(); return; }
  substituir([{ tipo: 'view', fechar: () => { S.view = 'planta'; render(); } }]);
  S.view = view; render();
}
function render() {
  const aba = S.view === 'planta' ? ((S.seed && S.seed.plantas[S.planta] && S.seed.plantas[S.planta].pai) || S.planta) : S.view;
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === aba));
  const main = $('#main'); const rol = S._viewAnt === S.view ? main.scrollTop : 0; S._viewAnt = S.view;  // mesma tela: mesma rolagem
  main.innerHTML = '';
  if (S.view === 'planta') main.append(telaPlanta());
  else if (S.view === 'lista') { S._rol = rol; main.append(telaLista()); }
  else if (S.view === 'equip') main.append(telaEquip());
  else if (S.view === 'quadro') main.append(telaQuadro());
  else if (S.view === 'resumo') main.append(telaResumo());
  main.scrollTop = rol;
  renderStatus();
}
// depois de uma ação: atualiza o que estiver aberto (vista do equipamento, painel da sala ou a tela)
function refrescar() { if (S.eqSel) renderVista(); if (S.painel) renderPainel(); else render(); }

// salas = base do pacote de dados + edições feitas no aparelho (store "salas")
function salasDe(pl) {
  const base = (S.seed.plantas[pl] && S.seed.plantas[pl].salas) || [];
  const ed = S.salasEd.filter(s => s.planta === pl);
  const m = new Map(base.map(s => [s.id, { ...s, planta: pl }]));
  for (const e of ed) {
    if (e.excluida) { m.delete(e.id); continue; }
    const b = m.get(e.id) || {};
    // edição feita antes de um pacote com contornos simplificados, sem mexer na forma (só código, nome, revisada):
    // ela guardou o contorno antigo – vale o contorno novo do pacote. Quem mexeu na forma continua com a sua.
    if (!e.poly && !b.poly) continue;  // edição só de código/nome de uma sala que o pacote novo não tem mais: sem contorno, não entra
    const velho = e.poly && b.poly_antes && mesmoPoly(e.poly, b.poly_antes);
    m.set(e.id, { ...b, ...e, ...(velho ? { poly: b.poly, label: b.label } : {}) });
  }
  return [...m.values()].filter(s => !s.dentro); // salas cobertas por um bloco (ex.: dentro da sala limpa) ficam no detalhe
}
function mesmoPoly(a, b) { return !!a && !!b && a.length === b.length && a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1]); }
function todasSalas() { return Object.keys(S.seed.plantas).flatMap(pl => salasDe(pl)); }
function salaPorId(id) { return todasSalas().find(s => s.id === id); }
function pip(pt, poly) {
  let d = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) d = !d;
  }
  return d;
}
// sala oficial sob uma marcação de uso (buffer, crating, célula...): pela posição, vale também para marcações feitas no aparelho
function salaSob(m) {
  if (!m || m.tipo !== 'marca' || !m.poly || !m.poly.length) return null;
  const c = [m.poly.reduce((a, p) => a + p[0], 0) / m.poly.length, m.poly.reduce((a, p) => a + p[1], 0) / m.poly.length];
  const base = salasDe(m.planta || S.planta).concat(((S.seed.plantas[m.planta] || {}).salas || []).filter(x => x.dentro));
  return base.find(x => x.tipo === 'sala' && x.poly && pip(c, x.poly)) || base.find(x => x.tipo === 'area' && x.poly && pip(c, x.poly))
    || base.find(x => x.tipo === 'externa' && x.poly && pip(c, x.poly)) || null;
}
function nomeOficial(o) { return [o.codigo && o.codigo !== '?' && o.codigo !== o.nome ? o.codigo : '', o.nome].filter(Boolean).join(' '); }
function rotuloSala(s) {
  if (!s) return '';
  if (s.tipo === 'marca') { const uso = s.nome || s.codigo; const o = salaSob(s); return o && nomeOficial(o) ? `${uso} · ${nomeOficial(o)}` : uso; }
  const ap_ = (S.meta.apelidosPC || {})[s.id];
  return `${codigosDe(s)}${ap_ ? ' · ' + ap_ : ''}${s.nome && s.nome !== s.codigo ? ' · ' + s.nome : ''}`;
}
// sala unificada (ex.: duas salas juntadas numa só): o rótulo leva todos os códigos oficiais – "L1.P.101 + L1.P.102 · NOME"
function codigosDe(s) { return Array.isArray(s.codigos) && s.codigos.length > 1 ? s.codigos.join(' + ') : (s.codigo && s.codigo !== '?' ? s.codigo : s.id); }
// ciclo 18: código pequeno no rótulo da planta – a sala que juntou muitas mostra o primeiro e quantas mais
function codigoCurto(s) { const c = Array.isArray(s.codigos) ? s.codigos : []; return c.length > 3 ? `${c[0]} +${c.length - 1}` : codigosDe(s); }
// todos os itens de uma planta-detalhe (a sala limpa): os da sala de origem dela, os criados nela e os movidos para uma área dela
function itensDaPlanta(pl) {
  const p = S.seed.plantas[pl] || {}; const ids = new Set(salasDe(pl).map(x => x.id));
  const orig = p.sala_itens || 'SALA LIMPA';
  return S.itens.filter(i => i.sala === orig || i.planta_novo === pl || ids.has(est(i.id).onde));
}
function itensDaSala(s) {
  if (!s) return [];
  if (s.tipo === 'bloco') return itensDaPlanta(s.abre);
  if (s.id === '__SL__') return itensDaPlanta('SL');
  if (s.planta === 'SL' && s.tipo === 'area') return S.itens.filter(i => i.area === s.id || est(i.id).onde === s.id);
  if (s.planta === 'SL' && s.tipo === 'marca') return S.itens.filter(i => i.sub === s.id || est(i.id).onde === s.id);
  const ids = new Set([s.id, ...(s.juntou || [])]);
  return S.itens.filter(i => ids.has(i.local) || ids.has(est(i.id).onde));
}
function cor(p) { return p >= 0.999 ? '#2e7d32' : p > 0 ? '#e0a100' : '#7a8597'; }
const COR_MARCA = { ocupado: '#7b3fa0', ideia: '#1f7a8c', estacao: '#c55a11', buffer: '#2e7d32', bloqueado: '#c62828', porta: '#0d47a1' };
const area2 = poly => Math.abs(poly.reduce((a, p, i) => { const q = poly[(i + 1) % poly.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
function noPoligono(x, y, poly) {
  let dentro = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) dentro = !dentro;
  }
  return dentro;
}

function telaPlanta() {
  const pl = S.seed.plantas[S.planta];
  const salas = salasDe(S.planta);
  const wrap = h('div', { class: 'mapwrap' + (S.edit ? ' editando' : ''), id: 'mapwrap' });
  const layer = h('div', { class: 'layer' + (pl.pai ? ' detalhe' : ''), id: 'layer', style: `width:${pl.w}px;height:${pl.h}px` },
    h('img', { id: 'imgPlanta', src: (semEq() && pl.img_sem_eq && S.plantaUrls[S.planta + '~sem']) || S.plantaUrls[S.planta], width: pl.w, height: pl.h, alt: pl.nome, draggable: 'false' }));
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${pl.w} ${pl.h}`); svg.setAttribute('width', pl.w); svg.setAttribute('height', pl.h); svg.classList.add('salas');
  const ordem = { externa: -1, bloco: 0, area: 0, sala: 1, marca: 2 };  // áreas externas (ciclo 8) por baixo de tudo
  svg.innerHTML = '<defs><pattern id="hachuraExt" width="26" height="26" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="26" stroke="#00796b" stroke-width="5" stroke-opacity=".28"/></pattern></defs>';
  for (const s of [...salas].sort((a, b) => ordem[a.tipo] - ordem[b.tipo])) {
    const its = ativos(itensDaSala(s)); const cf = conferidos(its);
    const pr = S.modoCor === 'mov' ? progresso(its) : (its.length ? cf / its.length : 0);
    const pg = document.createElementNS(NS, 'polygon');
    pg.setAttribute('points', s.poly.map(p => p.join(',')).join(' '));
    pg.dataset.sala = s.id; pg.dataset.n = its.length;
    pg.classList.add('sl', 'sl-' + s.tipo); if (its.length) pg.classList.add('tem'); if (S.painel && S.painel.id === s.id) pg.classList.add('sel');
    pg.style.setProperty('--c', s.tipo === 'marca' ? (COR_MARCA[s.marca] || '#555') : cor(pr));
    svg.append(pg);
    const lx = s.label ? s.label[0] : s.poly.reduce((a, p) => a + p[0], 0) / s.poly.length;
    const ly = s.label ? s.label[1] : s.poly.reduce((a, p) => a + p[1], 0) / s.poly.length;
    const nomeada = s.tipo === 'sala' && !!s.nome && (/^NOVA-/.test(s.id) || (s.juntou || []).length > 0);   // ciclo 18: área do escritório ou sala unificada
    if (its.length || s.tipo !== 'sala' || nomeada) {
      layer.append(h('span', { class: 'dot dot-' + s.tipo, style: `left:${lx}px;top:${ly}px;--c:${cor(pr)}`, 'data-dot': s.id }));
      const tit = nomeada ? s.nome : s.tipo === 'sala' ? (s.codigo !== '?' ? codigosDe(s) : s.id) : s.tipo === 'bloco' ? `${s.codigo} ▸` : s.tipo === 'externa' ? s.codigo : s.nome;
      layer.append(h('button', { class: `pin pin-${s.tipo}` + (nomeada ? ' pin-nomeada' + (its.length ? '' : ' so-rotulo') : ''), style: `left:${lx}px;top:${ly}px;--c:${s.tipo === 'marca' ? (COR_MARCA[s.marca] || '#555') : cor(pr)}`,
        'data-pin': s.tipo === 'sala' && s.codigo !== '?' ? s.codigo : s.id, 'data-sala': s.id, onclick: ev => { ev.stopPropagation(); tocarSala(s); } },
        h('b', {}, tit), nomeada ? h('i', { class: 'pcod' }, codigoCurto(s)) : null, its.length ? h('small', {}, `${cf}/${its.length}`) : null));
    } else if (s.codigo && s.codigo !== '?') {
      layer.append(h('span', { class: 'lbl', style: `left:${lx}px;top:${ly}px` }, s.codigo.replace(/^L\d\.P\./, '')));
    }
  }
  if (S.draw) {
    const pl2 = document.createElementNS(NS, 'polyline');
    pl2.setAttribute('points', S.draw.map(p => p.join(',')).join(' ')); pl2.classList.add('desenho'); svg.append(pl2);
    for (const p of S.draw) { const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', p[0]); c.setAttribute('cy', p[1]); c.setAttribute('r', 10); c.classList.add('vert'); svg.append(c); }
  }
  layer.insertBefore(svg, layer.children[1]);
  wrap.append(layer);
  const ctr = h('div', { class: 'zoomctl' },
    h('button', { onclick: () => zoomBy(1.4), 'aria-label': 'Aproximar' }, '+'),
    h('button', { onclick: () => zoomBy(1 / 1.4), 'aria-label': 'Afastar' }, '−'),
    h('button', { onclick: () => fit(), 'aria-label': 'Ajustar' }, '⤢'));
  const barra = S.draw
    ? h('div', { class: 'editbar' }, h('b', {}, `Nova sala: toque nos cantos (${S.draw.length} ponto(s))`),
        h('button', { id: 'btnDesfazer', onclick: () => { S.draw.pop(); render(); } }, 'Desfazer'),
        h('button', { class: 'primary', id: 'btnConcluir', disabled: S.draw.length < 3, onclick: () => salvarSalaNova() }, 'Concluir'),
        btnEncaixe(), h('button', { onclick: () => { S.draw = null; render(); } }, 'Cancelar'))
    : S.edit ? barraEdicao() : null;
  const filhas = Object.entries(S.seed.plantas).filter(([, p]) => p.pai === S.planta);
  const leg = h('div', { class: 'legend' }, h('b', {}, pl.nome), h('span', { class: 'hide-sm' }, ` · ${pl.fonte} ·`), ' cor por ',
    h('button', { class: 'chip sm' + (S.modoCor !== 'mov' ? ' on' : ''), id: 'corConf', onclick: () => { S.modoCor = 'conf'; render(); } }, 'conferência'),
    h('button', { class: 'chip sm' + (S.modoCor === 'mov' ? ' on' : ''), id: 'corMov', onclick: () => { S.modoCor = 'mov'; render(); } }, 'move-out'),
    ...filhas.map(([k, p]) => h('button', { class: 'chip sm', 'data-entrar': k, onclick: () => entrarPlanta(k) }, `▸ ${p.titulo || 'Entrar: ' + k}`)),
    h('button', { class: 'chip sm' + (S.edit ? ' on' : ''), id: 'btnEditar', onclick: () => { S.edit = !S.edit; S.draw = null; render(); } }, '✏️ Editar salas'));
  // dentro de uma planta-detalhe (sala limpa): barra com voltar e "todos os itens"
  const sub = pl.pai ? h('div', { class: 'subbar' },
    h('button', { id: 'btnVoltar', class: 'primary', onclick: () => entrarPlanta(pl.pai) }, `← Voltar ao ${pl.pai}`),
    h('b', {}, pl.titulo || pl.nome),
    S.planta !== 'SL' ? null : h('button', { class: 'chip sm', id: 'btnSLtodos', onclick: () => abrirSala({ id: '__SL__', planta: S.planta, tipo: 'area', codigo: pl.titulo || 'Sala limpa', nome: 'todos os itens' }) }, 'Todos os itens'),
    // ciclo 20: entre as plantas-detalhe de um mesmo andar (sala de geradores: térreo ↔ pavimento superior), um toque
    ...(S.planta === 'SL' ? [] : Object.entries(S.seed.plantas).filter(([k, p]) => k !== S.planta && k !== 'SL' && p.pai === pl.pai).map(([k, p]) => h('button', { class: 'chip sm', 'data-irma': k, onclick: () => entrarPlanta(k) }, `▸ ${p.titulo || k}`))),
    pl.img_sem_eq ? h('button', { class: 'chip sm' + (semEq() ? '' : ' on'), id: 'btnEquip', 'aria-pressed': String(!semEq()),
      onclick: () => { semEq(!semEq()); render(); } }, semEq() ? 'Equipamentos: desligados' : 'Equipamentos: ligados') : null) : null;
  if (S.edit) desenhoEdicao(svg, layer);
  const box = h('div', { class: 'planta' }, sub, barra, wrap, ctr, leg);
  requestAnimationFrame(() => { if (!S.zoom._nv || S.zoom._nv !== S.planta) fit(); else applyZoom(); bindPanZoom(wrap); });
  return box;
}
// "Equipamentos: ligar/desligar" (sala limpa): fundo só com paredes e áreas; lembrado no aparelho
function semEq(v) {
  if (v === undefined) { if (S.semEq === undefined) { try { S.semEq = localStorage.getItem('appcampo.semEq') === '1'; } catch { S.semEq = false; } } return S.semEq; }
  S.semEq = !!v; try { localStorage.setItem('appcampo.semEq', v ? '1' : '0'); } catch { /* sem armazenamento: vale só nesta sessão */ }
}
function applyZoom() {
  const l = $('#layer'); if (!l) return;
  l.style.transform = `translate(${S.zoom.x}px,${S.zoom.y}px) scale(${S.zoom.s})`;
  l.style.setProperty('--inv', 1 / S.zoom.s);
  l.classList.toggle('perto', S.zoom.s > (S.zoom.fit || 1) * 1.9);
  const mw = $('#mapwrap'); const emPe = mw && mw.clientHeight > mw.clientWidth * 1.15;  // celular em pé
  l.classList.toggle('longe', !!emPe && S.zoom.s < (S.zoom.fit || 1) * 1.6);
  declutter(l);
  if (S.edModo === 'vertices' && S.edTmp && S.edTmp.poly) atualizaVertices();
}
// afasta rótulos que se sobrepõem na tela (o ponto fica na posição real; uma linha liga ponto e rótulo)
function declutter(l) {
  const pins = [...l.querySelectorAll('.pin')];
  pins.forEach(p => { p.style.setProperty('--dy', '0px'); p.style.setProperty('--dx', '0px'); });
  const W = (l.parentElement || l).getBoundingClientRect();
  const rs = pins.map(p => ({ p, r: p.getBoundingClientRect() })).sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left);
  const placed = [];
  for (const o of rs) {
    let dy = 0; let moved = true, guard = 0;
    // rótulo cortado na borda da tela: puxa para dentro (o ponto continua no lugar)
    let dx = o.r.left < W.left + 2 ? W.left + 2 - o.r.left : o.r.right > W.right - 2 ? W.right - 2 - o.r.right : 0;
    if (o.r.width > W.width - 4) dx = 0;
    const r = { left: o.r.left + dx, right: o.r.right + dx, top: o.r.top, bottom: o.r.bottom };
    o.p.style.setProperty('--dx', `${dx / S.zoom.s}px`);
    while (moved && guard++ < 40) {
      moved = false;
      for (const q of placed) {
        if (r.left < q.right + 4 && r.right > q.left - 4 && r.top + dy < q.bottom + 4 && r.bottom + dy > q.top - 4) { dy = q.bottom + 4 - r.top; moved = true; }
      }
    }
    placed.push({ left: r.left, right: r.right, top: r.top + dy, bottom: r.bottom + dy });
    o.p.style.setProperty('--dy', `${dy / S.zoom.s}px`);
    const dot = l.querySelector(`.dot[data-dot="${CSS.escape(o.p.dataset.sala)}"]`);
    if (dot) { dot.style.setProperty('--len', `${dy / S.zoom.s}px`); dot.classList.toggle('lead', dy > 0); }
  }
}
function fit() {
  const w = $('#mapwrap'), pl = S.seed.plantas[S.planta]; if (!w) return;
  let s = Math.min(w.clientWidth / pl.w, w.clientHeight / pl.h);
  const emPe = w.clientHeight > w.clientWidth * 1.15;
  if (pl.pai && emPe) s = w.clientWidth / pl.w;  // planta-detalhe no celular em pé: pela largura
  S.zoom = { s, fit: s, x: (w.clientWidth - pl.w * s) / 2, y: Math.max(0, (w.clientHeight - pl.h * s) / 2), _nv: S.planta };
  // ciclo 20: no celular (em pé ou deitado), o andar abre com zoom no prédio – o retângulo das salas, sem as áreas externas e a margem do desenho
  // (deitado: o prédio inteiro na tela).
  // "fit" continua sendo o da planta inteira (rótulos perto/longe); o − afasta até a planta inteira.
  const bb = (!pl.pai || S.planta !== 'SL') && celular() && c20('zoom') && caixaPredio(S.planta);   // a sala limpa fica como era; a sala de geradores também abre no prédio
  if (bb) { const [x0, y0, x1, y1] = bb, cw = w.clientWidth, ch = w.clientHeight; let sb = Math.min(cw / (x1 - x0), ch / (y1 - y0));
    // em pé, um prédio largo ficaria uma faixa fina no meio da tela: ele ganha altura (até 2,2× o enquadramento), centrado – arrasta-se para os lados
    if (emPe) sb = Math.max(sb, Math.min(Math.max(cw / (x1 - x0), ch / (y1 - y0)), sb * 2.2));
    if (sb > s * 1.08) S.zoom = { ...S.zoom, s: sb, x: (cw - (x0 + x1) * sb) / 2, y: (ch - (y0 + y1) * sb) / 2 }; }
  applyZoom();
}
const celular = () => Math.min(window.innerWidth, window.innerHeight) < 600;   // celular em pé ou deitado (o iPad e o PC ficam com a planta inteira)
function caixaPredio(plId) {   // retângulo das salas do andar (sem áreas externas), com 3% de margem
  const ps = salasDe(plId).filter(x => x.tipo !== 'externa' && x.poly && x.poly.length).flatMap(x => x.poly); if (ps.length < 3) return null;
  const xs = ps.map(p => p[0]), ys = ps.map(p => p[1]), pl = S.seed.plantas[plId];
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), m = Math.max(x1 - x0, y1 - y0) * 0.03;
  return [Math.max(0, x0 - m), Math.max(0, y0 - m), Math.min(pl.w, x1 + m), Math.min(pl.h, y1 + m)];
}
function zoomBy(f, cx, cy) {
  const w = $('#mapwrap'); if (!w) return;
  cx = cx ?? w.clientWidth / 2; cy = cy ?? w.clientHeight / 2;
  const s2 = Math.min(6, Math.max(0.05, S.zoom.s * f)); const k = s2 / S.zoom.s;
  S.zoom.x = cx - (cx - S.zoom.x) * k; S.zoom.y = cy - (cy - S.zoom.y) * k; S.zoom.s = s2; applyZoom();
}
function bindPanZoom(w) {
  const pts = new Map(); let last = null, down = null;
  w.onscroll = () => { if (w.scrollTop || w.scrollLeft) { w.scrollTop = 0; w.scrollLeft = 0; } };
  w.onpointerdown = e => {
    if (S.edModo === 'vertices' && S.edTmp && S.edTmp.poly) {
      const md = e.target.closest('.mid'), vt = e.target.closest('.vtx[data-i]');
      if (md) { e.preventDefault(); inserirVertice(+md.dataset.i); return; }
      if (vt) {  // arrastar o vértice; duplo clique ou toque longo apaga
        const i = +vt.dataset.i, agora = Date.now(); e.preventDefault(); clearTimeout(S.longo);
        if (S.ultVtx && S.ultVtx.i === i && agora - S.ultVtx.t < 400) { S.ultVtx = null; apagarVertice(i); return; }
        S.ultVtx = { i, t: agora }; S.drag = i; S.dragMov = 0;
        S.longo = setTimeout(() => { if (S.drag === i && S.dragMov < 8) { S.drag = null; S.ultVtx = null; apagarVertice(i); } }, 650);
        w.setPointerCapture(e.pointerId); return;
      }
      const r = w.getBoundingClientRect(), x = (e.clientX - r.left - S.zoom.x) / S.zoom.s, y = (e.clientY - r.top - S.zoom.y) / S.zoom.s;
      const ar = arestaSob(x, y);
      if (ar != null && !e.target.closest('.pin') && pts.size === 0) { iniciaAresta(ar, [x, y]); w.setPointerCapture(e.pointerId); e.preventDefault(); return; }
    }
    if (e.target.closest('.pin')) return;
    w.setPointerCapture(e.pointerId); pts.set(e.pointerId, e); last = null;
    down = pts.size === 1 ? { x: e.clientX, y: e.clientY, t: Date.now(), mov: 0 } : null;
  };
  w.onpointermove = e => {
    if (S.dragE && S.edTmp && S.edTmp.poly) {  // arrastando uma aresta inteira
      const r = w.getBoundingClientRect();
      moveAresta([(e.clientX - r.left - S.zoom.x) / S.zoom.s, (e.clientY - r.top - S.zoom.y) / S.zoom.s]); return;
    }
    if (S.drag != null && S.edTmp && S.edTmp.poly) {  // arrastando um vértice
      S.dragMov = (S.dragMov || 0) + Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0);
      if (S.dragMov < 4) return;  // clique parado (1º do duplo clique, início do toque longo) não mexe no ponto
      const r = w.getBoundingClientRect();
      S.edTmp.poly[S.drag] = encaixar([(e.clientX - r.left - S.zoom.x) / S.zoom.s, (e.clientY - r.top - S.zoom.y) / S.zoom.s]);
      atualizaVertices(); return;
    }
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId); pts.set(e.pointerId, e);
    if (down) down.mov += Math.abs(e.clientX - prev.clientX) + Math.abs(e.clientY - prev.clientY);
    if (pts.size === 1) { S.zoom.x += e.clientX - prev.clientX; S.zoom.y += e.clientY - prev.clientY; applyZoom(); }
    else if (pts.size === 2) {
      down = null;
      const [a, b] = [...pts.values()]; const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const r = w.getBoundingClientRect();
      if (last) zoomBy(d / last, (a.clientX + b.clientX) / 2 - r.left, (a.clientY + b.clientY) / 2 - r.top);
      last = d;
    }
  };
  const up = e => {
    if (S.drag != null || S.dragE) { S.drag = null; S.dragE = null; clearTimeout(S.longo); document.querySelectorAll('.aresta-sel').forEach(x => x.remove()); return; }
    const tap = down && pts.size === 1 && down.mov < 10 && Date.now() - down.t < 600;
    pts.delete(e.pointerId); if (pts.size < 2) last = null;
    if (tap && e.type === 'pointerup') {
      const r = w.getBoundingClientRect();
      const x = (e.clientX - r.left - S.zoom.x) / S.zoom.s, y = (e.clientY - r.top - S.zoom.y) / S.zoom.s;
      tocarPonto(x, y);
    }
    down = null;
  };
  w.onpointerup = up; w.onpointercancel = up;
  w.onwheel = e => { e.preventDefault(); const r = w.getBoundingClientRect(); zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top); };
}
function tocarPonto(x, y) {
  if (S.draw) { S.draw.push(encaixar([x, y])); render(); return; }
  if (S.edit && S.edModo === 'dividir' && S.edTmp) {
    S.edTmp.pts.push(encaixar([x, y]));
    if (S.edTmp.pts.length === 2) dividir(S.edTmp.sala, S.edTmp.pts[0], S.edTmp.pts[1]); else render();
    return;
  }
  const pri = { marca: 0, sala: 1, bloco: 2, area: 2, externa: 3 };
  const cand = salasDe(S.planta).filter(s => noPoligono(x, y, s.poly))
    .sort((a, b) => pri[a.tipo] - pri[b.tipo] || area2(a.poly) - area2(b.poly));
  if (cand.length) tocarSala(cand[0]);
}
function tocarSala(s) {
  if (s.tipo === 'bloco') return entrarPlanta(s.abre);
  if (!S.edit) return abrirSala(s);
  if (S.edModo === 'juntar') {
    if (!S.edTmp) { S.edTmp = s; toast(`${rotuloSala(s)}: agora toque na sala vizinha`); render(); }
    else if (S.edTmp.id !== s.id) juntar(S.edTmp, s);
    return;
  }
  if (S.edModo === 'dividir') { if (!S.edTmp) { S.edTmp = { sala: s, pts: [] }; toast('Toque em 2 pontos para traçar a linha de corte'); render(); } return; }
  if (S.edModo === 'vertices') return;
  editarSala(s);
}
// "entrar na sala": troca para a planta-detalhe (ou volta à planta-mãe, com o zoom de antes)
function entrarPlanta(pl) {
  if (!S.seed.plantas[pl]) return;
  const de = S.planta;
  if (S.seed.plantas[de] && S.seed.plantas[de].pai === pl) { if (!desempilhar('planta')) trocaPlanta(pl); return; }  // ← Voltar
  if (S.painel) fecharPainel();
  trocaPlanta(pl);
  if (S.seed.plantas[pl].pai === de) empilhar('planta', () => trocaPlanta(de));  // o voltar do Android sai da sala limpa
}
function trocaPlanta(pl) {
  const de = S.planta;
  if (S.seed.plantas[pl].pai === de) S.zoomMae = { ...S.zoom };
  S.planta = pl; S.view = 'planta'; S.draw = null; S.painel = null; $('#painel').classList.remove('on');
  if (S.seed.plantas[de] && S.seed.plantas[de].pai === pl && S.zoomMae && S.zoomMae._nv === pl) { S.zoom = S.zoomMae; } else S.zoom._nv = null;
  render();
}

// ---------- edição de salas ----------
async function gravarSala(s, acao, semHist) {
  const i = S.salasEd.findIndex(x => x.id === s.id);
  if (!semHist) await historico([s.id]);
  s = { ...s, ts: Date.now() };
  if (i >= 0) S.salasEd[i] = s; else S.salasEd.push(s);
  await DB.put('salas', s);
  await log('sala', s.id, acao || (s.excluida ? 'excluida' : 'editada'), rotuloSala(s), { planta: s.planta });
}
// desfazer: guarda o registro de edição anterior de cada sala tocada (ou "não havia")
async function historico(ids) {
  const h_ = (await DB.get('meta', 'edHist')) || [];
  h_.push(ids.map(id => ({ id, antes: S.salasEd.find(x => x.id === id) || null })));
  while (h_.length > 40) h_.shift();
  await DB.put('meta', h_, 'edHist'); S.meta.edHist = h_.length;
}
async function desfazer() {
  const h_ = (await DB.get('meta', 'edHist')) || []; const ult = h_.pop(); if (!ult) return;
  for (const { id, antes } of ult) {
    const i = S.salasEd.findIndex(x => x.id === id);
    if (antes) { if (i >= 0) S.salasEd[i] = antes; else S.salasEd.push(antes); await DB.put('salas', antes); }
    else { if (i >= 0) S.salasEd.splice(i, 1); await DB.del('salas', id); }
  }
  await DB.put('meta', h_, 'edHist'); S.meta.edHist = h_.length;
  await log('sala', ult.map(x => x.id).join(','), 'desfeita', 'desfazer última edição', { planta: S.planta });
  S.edModo = null; S.edTmp = null; render(); toast('Última edição desfeita');
}
// encaixe na linha de parede do DWG mais próxima (vértice da parede tem preferência)
function encaixeLigado() { if (S.snap === undefined) { try { S.snap = localStorage.getItem('appcampo.snap') !== '0'; } catch { S.snap = true; } } return S.snap; }
function btnEncaixe() {
  return h('button', { class: 'chip sm' + (encaixeLigado() ? ' on' : ''), id: 'btnEncaixe', onclick: () => {
    S.snap = !encaixeLigado(); try { localStorage.setItem('appcampo.snap', S.snap ? '1' : '0'); } catch { /* só nesta sessão */ } render(); } },
    `🧲 Encaixe: ${encaixeLigado() ? 'ligado' : 'desligado'}`);
}
function encaixar([x, y]) {
  const pl = S.seed.plantas[S.planta]; const segs = pl.paredes || [];
  if (!encaixeLigado() || !segs.length) return [Math.round(x), Math.round(y)];
  const tol = 14 / (S.zoom.s || 1); let best = null, bd = tol * tol;
  for (const [x1, y1, x2, y2] of segs) {  // vértices primeiro
    for (const [px, py] of [[x1, y1], [x2, y2]]) { const d = (px - x) ** 2 + (py - y) ** 2; if (d < bd * 0.6) { bd = d / 0.6; best = [px, py]; } }
  }
  if (best) return best;
  bd = tol * tol;
  for (const [x1, y1, x2, y2] of segs) {
    const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy; if (!L) continue;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / L)); const px = x1 + t * dx, py = y1 + t * dy;
    const d = (px - x) ** 2 + (py - y) ** 2; if (d < bd) { bd = d; best = [Math.round(px), Math.round(py)]; }
  }
  return best || [Math.round(x), Math.round(y)];
}
function revisadas(pl) { const ss = salasDe(pl).filter(x => x.tipo === 'sala'); return [ss.filter(x => x.revisada).length, ss.length]; }
function barraEdicao() {
  const [nr, nt] = revisadas(S.planta); const m = S.edModo;
  const msg = m === 'juntar' ? (S.edTmp ? `Juntar: toque na sala vizinha de ${rotuloSala(S.edTmp)}` : 'Juntar: toque na 1ª sala')
    : m === 'dividir' ? (S.edTmp ? `Dividir ${rotuloSala(S.edTmp.sala)}: toque em 2 pontos (${S.edTmp.pts.length}/2)` : 'Dividir: toque na sala')
    : m === 'vertices' ? `Forma de ${rotuloSala(S.edTmp.sala)} (${S.edTmp.poly.length} cantos): arraste a aresta (a vizinha acompanha) ou o canto · "+" insere canto · duplo clique / toque longo apaga`
    : 'Modo edição: toque numa sala para editar';
  return h('div', { class: 'editbar' }, h('b', { id: 'msgEdicao' }, msg),
    m === 'vertices'
      ? [h('button', { class: 'primary', id: 'btnSalvarForma', onclick: salvarForma }, 'Salvar forma'), h('button', { onclick: () => { S.edModo = null; S.edTmp = null; render(); } }, 'Cancelar')]
      : m ? h('button', { id: 'btnCancelarModo', onclick: () => { S.edModo = null; S.edTmp = null; render(); } }, 'Cancelar')
      : [h('button', { class: 'primary', id: 'btnNovaSala', onclick: () => { S.draw = []; render(); } }, '+ Nova sala'),
         h('button', { id: 'btnDividir', onclick: () => { S.edModo = 'dividir'; S.edTmp = null; render(); } }, '✂ Dividir'),
         h('button', { id: 'btnJuntar', onclick: () => { S.edModo = 'juntar'; S.edTmp = null; render(); } }, '⊕ Juntar')],
    h('button', { id: 'btnDesfazerEd', disabled: !S.meta.edHist, onclick: desfazer }, '↶ Desfazer'), btnEncaixe(),
    h('span', { class: 'pill', id: 'cntRev' }, `${S.planta}: ${nr}/${nt} revisadas`),
    h('button', { id: 'btnProxRev', onclick: proximaNaoRevisada }, '▸ Próxima não revisada'),
    h('button', { id: 'btnSairEdicao', onclick: () => { S.edit = false; S.edModo = null; S.edTmp = null; render(); } }, 'Sair da edição'));
}
function desenhoEdicao(svg, layer) {
  const NS = 'http://www.w3.org/2000/svg';
  if (S.edModo === 'juntar' && S.edTmp) { const pg = svg.querySelector(`polygon[data-sala="${CSS.escape(S.edTmp.id)}"]`); if (pg) pg.classList.add('sel'); }
  if (S.edModo === 'dividir' && S.edTmp) {
    const pg = svg.querySelector(`polygon[data-sala="${CSS.escape(S.edTmp.sala.id)}"]`); if (pg) pg.classList.add('sel');
    for (const [x, y] of S.edTmp.pts) layer.append(h('span', { class: 'vtx fixo', style: `left:${x}px;top:${y}px` }));
  }
  if (S.edModo === 'vertices' && S.edTmp) {
    const pg = document.createElementNS(NS, 'polygon'); pg.id = 'polyEd'; pg.classList.add('editando-forma');
    pg.setAttribute('points', S.edTmp.poly.map(p => p.join(',')).join(' ')); svg.append(pg);
    const P = S.edTmp.poly;
    P.forEach(([x, y], i) => { const q = P[(i + 1) % P.length]; layer.append(h('span', { class: 'mid', 'data-i': i, title: 'Inserir canto', style: `left:${(x + q[0]) / 2}px;top:${(y + q[1]) / 2}px` }, '+')); });
    P.forEach(([x, y], i) => layer.append(h('span', { class: 'vtx', 'data-i': i, style: `left:${x}px;top:${y}px` })));
    for (const [id, v] of Object.entries(S.edTmp.viz || {})) {  // vizinhas que acompanharam uma aresta (ainda não salvas)
      const pv = svg.querySelector(`polygon[data-sala="${CSS.escape(id)}"]`); if (pv) { pv.setAttribute('points', v.poly.map(p => p.join(',')).join(' ')); pv.classList.add('viz-ed'); }
    }
  }
}
function atualizaVertices() {
  const P = S.edTmp.poly;
  const pg = $('#polyEd'); if (pg) pg.setAttribute('points', P.map(p => p.join(',')).join(' '));
  document.querySelectorAll('.vtx[data-i]').forEach(v => { const [x, y] = P[+v.dataset.i]; v.style.left = x + 'px'; v.style.top = y + 'px'; });
  document.querySelectorAll('.mid').forEach(m => {
    const a = P[+m.dataset.i], b = P[(+m.dataset.i + 1) % P.length]; if (!a || !b) return;
    m.style.left = (a[0] + b[0]) / 2 + 'px'; m.style.top = (a[1] + b[1]) / 2 + 'px';
    m.style.display = Math.hypot(b[0] - a[0], b[1] - a[1]) * S.zoom.s < 64 ? 'none' : '';  // aresta curta na tela: o "+" atrapalharia os cantos
  });
  for (const [id, v] of Object.entries(S.edTmp.viz || {})) {
    const pv = document.querySelector(`polygon[data-sala="${CSS.escape(id)}"]`); if (pv) { pv.setAttribute('points', v.poly.map(p => p.join(',')).join(' ')); pv.classList.add('viz-ed'); }
  }
}
// ---- ciclo 6c: arrastar a aresta inteira (a sala vizinha que divide a parede acompanha), inserir e apagar cantos ----
const TOL_VIZINHA_M = 0.3;
function pxPorMetro() { const M = (S.seed.plantas[S.planta] || {}).dwg_M; return M ? Math.hypot(M[0][0], M[1][0]) * 1000 : 22; }
function distSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function arestaSob(x, y) {
  const P = S.edTmp.poly; let best = null, bd = 12 / S.zoom.s;
  P.forEach((a, i) => { const d = distSeg([x, y], a, P[(i + 1) % P.length]); if (d < bd) { bd = d; best = i; } });
  return best;
}
// arestas das outras salas que dividem a parede com a aresta a–b: os 2 vértices a menos de 0,3 m dela e na mesma direção
function vizinhasDaAresta(a, b, idSala) {
  const tol = TOL_VIZINHA_M * pxPorMetro(), L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, out = [];
  for (const s of salasDe(S.planta)) {
    if (s.id === idSala || s.tipo !== 'sala' || !s.poly) continue;
    const Q = (S.edTmp.viz && S.edTmp.viz[s.id]) ? S.edTmp.viz[s.id].poly : s.poly; const idx = new Set();
    Q.forEach((q, k) => {
      const q2 = Q[(k + 1) % Q.length], l2 = Math.hypot(q2[0] - q[0], q2[1] - q[1]); if (!l2) return;
      const par = Math.abs((q2[0] - q[0]) * (b[1] - a[1]) - (q2[1] - q[1]) * (b[0] - a[0])) / (l2 * L) < 0.35;
      if (par && distSeg(q, a, b) <= tol && distSeg(q2, a, b) <= tol) { idx.add(k); idx.add((k + 1) % Q.length); }
    });
    if (idx.size) out.push({ s, idx: [...idx], p0: Q.map(q => [...q]) });
  }
  return out;
}
function iniciaAresta(i, p) {
  const P = S.edTmp.poly, j = (i + 1) % P.length, a = [...P[i]], b = [...P[j]], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (L * L)));
  S.dragE = { i, j, a, b, n: [-dy / L, dx / L], p0: [a[0] + t * dx, a[1] + t * dy], viz: vizinhasDaAresta(a, b, S.edTmp.sala.id) };
  const NS = 'http://www.w3.org/2000/svg', ln = document.createElementNS(NS, 'line'); ln.classList.add('aresta-sel'); ln.id = 'arestaSel';
  const svg = document.querySelector('svg.salas'); if (svg) svg.append(ln); moveAresta(S.dragE.p0);
}
function moveAresta(cur) {
  const d = S.dragE, [nx, ny] = d.n;  // a aresta anda na perpendicular; com o encaixe ligado, para na linha de parede do DWG
  let t = (cur[0] - d.p0[0]) * nx + (cur[1] - d.p0[1]) * ny;
  if (Math.abs(t) * S.zoom.s >= 3) { const q = encaixar([d.p0[0] + t * nx, d.p0[1] + t * ny]); t = (q[0] - d.p0[0]) * nx + (q[1] - d.p0[1]) * ny; } else t = 0;
  const dx = Math.round(t * nx), dy = Math.round(t * ny), P = S.edTmp.poly;
  P[d.i] = [d.a[0] + dx, d.a[1] + dy]; P[d.j] = [d.b[0] + dx, d.b[1] + dy];
  S.edTmp.viz = S.edTmp.viz || {};
  for (const v of d.viz) { const poly = v.p0.map(p => [...p]); for (const k of v.idx) poly[k] = [v.p0[k][0] + dx, v.p0[k][1] + dy]; S.edTmp.viz[v.s.id] = { sala: v.s, poly }; }
  const ln = $('#arestaSel'); if (ln) { ln.setAttribute('x1', P[d.i][0]); ln.setAttribute('y1', P[d.i][1]); ln.setAttribute('x2', P[d.j][0]); ln.setAttribute('y2', P[d.j][1]); }
  atualizaVertices();
}
function inserirVertice(i) {
  const P = S.edTmp.poly, a = P[i], b = P[(i + 1) % P.length];
  P.splice(i + 1, 0, [Math.round((a[0] + b[0]) / 2), Math.round((a[1] + b[1]) / 2)]); S.ultVtx = null; render(); toast('Canto inserido – arraste para o lugar');
}
function apagarVertice(i) {
  const P = S.edTmp.poly; clearTimeout(S.longo);
  if (P.length <= 3) { toast('A sala precisa de pelo menos 3 cantos'); return; }
  P.splice(i, 1); render(); toast('Canto apagado');
}
async function salvarForma() {
  const s = S.edTmp.sala; const poly = S.edTmp.poly.map(p => [Math.round(p[0]), Math.round(p[1])]);
  const viz = Object.values(S.edTmp.viz || {}).filter(v => !mesmoPoly(v.poly, v.sala.poly));
  const rot = (o, p) => (o.label && pip(o.label, p) ? o.label : centroide(p));  // o rótulo fica onde estava, se continuar dentro
  await historico([s.id, ...viz.map(v => v.sala.id)]);  // um "desfazer" volta a sala e as vizinhas
  await gravarSala({ ...s, poly, label: rot(s, poly), planta: S.planta, editada: 1 }, 'forma', true);
  for (const v of viz) await gravarSala({ ...v.sala, poly: v.poly, label: rot(v.sala, v.poly), planta: S.planta, editada: 1 }, 'forma (aresta comum)', true);
  S.edModo = null; S.edTmp = null; render(); toast(viz.length ? `Forma salva – ${viz.length} sala(s) vizinha(s) acompanharam` : 'Forma da sala salva');
}
function centroide(poly) { return [Math.round(poly.reduce((a, p) => a + p[0], 0) / poly.length), Math.round(poly.reduce((a, p) => a + p[1], 0) / poly.length)]; }
function areaPoly(poly) { let a = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]); return Math.abs(a / 2); }
// corta o polígono pela reta a–b (semiplano de cada lado – Sutherland–Hodgman com um plano)
function cortar(poly, a, b, lado) {
  const f = p => lado * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const P = poly[i], Q = poly[(i + 1) % poly.length], fp = f(P), fq = f(Q);
    if (fp >= 0) out.push(P);
    if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); out.push([Math.round(P[0] + t * (Q[0] - P[0])), Math.round(P[1] + t * (Q[1] - P[1]))]); }
  }
  return out;
}
async function dividir(s, a, b) {
  const A = cortar(s.poly, a, b, 1), B = cortar(s.poly, a, b, -1);
  if (A.length < 3 || B.length < 3 || areaPoly(A) < 4 || areaPoly(B) < 4) { toast('A linha precisa atravessar a sala'); S.edTmp.pts = []; render(); return; }
  const [maior, menor] = areaPoly(A) >= areaPoly(B) ? [A, B] : [B, A];
  const nova = { id: `U-${S.planta}-${Date.now().toString(36)}`, planta: S.planta, nivel: S.planta, tipo: 'sala', codigo: '?', nome: '', poly: menor, label: centroide(menor), nova: 1, dividida_de: s.id };
  await historico([s.id, nova.id]);
  await gravarSala({ ...s, poly: maior, label: centroide(maior), planta: S.planta, editada: 1, dividida: 1 }, 'dividida', true);
  await gravarSala(nova, 'nova (divisão)', true);
  S.edModo = null; S.edTmp = null; render(); toast('Sala dividida em duas – toque na parte nova para dar código e nome');
}
// junta duas salas: contorno da união (raster 2 px + contorno externo)
function uniao(p1, p2) {
  const xs = [...p1, ...p2].map(p => p[0]), ys = [...p1, ...p2].map(p => p[1]); const k = 2;
  const x0 = Math.min(...xs) - 4, y0 = Math.min(...ys) - 4, W = Math.ceil((Math.max(...xs) - x0 + 8) / k), H = Math.ceil((Math.max(...ys) - y0 + 8) / k);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.fillStyle = '#000'; g.strokeStyle = '#000'; g.lineWidth = 3; g.lineJoin = 'round';
  for (const p of [p1, p2]) { g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo : g.moveTo).call(g, (x - x0) / k, (y - y0) / k)); g.closePath(); g.fill(); g.stroke(); }
  const d = g.getImageData(0, 0, W, H).data; const on = (x, y) => x >= 0 && y >= 0 && x < W && y < H && d[(y * W + x) * 4 + 3] > 0;
  let sx = -1, sy = -1; for (let y = 0; y < H && sx < 0; y++) for (let x = 0; x < W; x++) if (on(x, y)) { sx = x; sy = y; break; }
  const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]; const pts = [[sx, sy]];
  let cx = sx, cy = sy, dir = 6;
  for (let n = 0; n < W * H; n++) {  // contorno de Moore
    let ok = false;
    for (let k2 = 0; k2 < 8; k2++) { const di = (dir + 6 + k2) % 8; const nx = cx + dirs[di][0], ny = cy + dirs[di][1]; if (on(nx, ny)) { cx = nx; cy = ny; dir = di; ok = true; break; } }
    if (!ok || (cx === sx && cy === sy)) break; pts.push([cx, cy]);
  }
  return simplifica(pts.map(([x, y]) => [Math.round(x * k + x0), Math.round(y * k + y0)]), 2.5);
}
function simplifica(p, eps) {  // Douglas–Peucker
  if (p.length < 4) return p;
  const dp = (a, b) => { let im = -1, dm = 0; const [x1, y1] = p[a], [x2, y2] = p[b]; const L = Math.hypot(x2 - x1, y2 - y1) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((x2 - x1) * (y1 - p[i][1]) - (x1 - p[i][0]) * (y2 - y1)) / L; if (d > dm) { dm = d; im = i; } }
    return dm > eps ? [...dp(a, im).slice(0, -1), ...dp(im, b)] : [p[a], p[b]]; };
  const r = dp(0, p.length - 1); return r.length >= 3 ? r : p;
}
async function juntar(a, b) {
  const poly = uniao(a.poly, b.poly);
  await historico([a.id, b.id]);
  await gravarSala({ ...a, poly, label: a.label || centroide(poly), planta: S.planta, editada: 1, juntou: [...(a.juntou || []), b.id, ...(b.juntou || [])] }, 'juntada', true);
  await gravarSala({ ...b, planta: S.planta, excluida: 1, juntada_em: a.id }, 'excluida (juntada)', true);
  S.edModo = null; S.edTmp = null; render(); toast(`${rotuloSala(b)} juntada em ${rotuloSala(a)}`);
}
function proximaNaoRevisada() {
  const ss = salasDe(S.planta).filter(x => x.tipo === 'sala' && !x.revisada).sort((x, y) => (x.codigo === '?') - (y.codigo === '?') || (x.codigo + x.id).localeCompare(y.codigo + y.id));
  if (!ss.length) { toast('Todas as salas deste andar estão revisadas'); return; }
  const i = ss.findIndex(x => (x.codigo + x.id).localeCompare(S.edUlt || '') > 0); const s = ss[i >= 0 ? i : 0]; S.edUlt = s.codigo + s.id;
  const w = $('#mapwrap'); const [lx, ly] = s.label || centroide(s.poly); const z = Math.max(S.zoom.s, (S.zoom.fit || S.zoom.s) * 2.5);
  S.zoom.s = z; S.zoom.x = w.clientWidth / 2 - lx * z; S.zoom.y = w.clientHeight / 2 - ly * z; applyZoom();
  editarSala(s);
}
// lista de códigos/nomes (DWG, as-built, roombook, conferência) para o campo de código
function listaCatalogo() {
  let dl = document.getElementById('catSalas'); if (dl) return dl;
  dl = h('datalist', { id: 'catSalas' });
  const vis = new Set();
  for (const c of (S.seed.catalogo_salas || [])) { vis.add(c.c); dl.append(h('option', { value: c.c, label: `${c.n || ''} · ${c.f}` })); }
  for (const s of todasSalas()) if (s.codigo && s.codigo !== '?' && !vis.has(s.codigo) && s.tipo === 'sala') { vis.add(s.codigo); dl.append(h('option', { value: s.codigo, label: s.nome || '' })); }
  document.body.append(dl); return dl;
}
function formSala(s, titulo, onSalvar, comExcluir) {
  const form = h('form', { class: 'ficha', onsubmit: async ev => {
    ev.preventDefault(); const fd = new FormData(form);
    await onSalvar({ codigo: (fd.get('codigo') || '').trim() || '?', nome: (fd.get('nome') || '').trim(), tipo: fd.get('tipo'), nota: fd.get('nota') || '', marca: fd.get('marca') || s.marca,
      revisada: fd.get('revisada') ? 1 : 0 });
  } },
    h('h2', {}, titulo),
    h('div', { class: 'grid' },
      h('label', {}, 'Código (lista com busca ou digite)', h('input', { name: 'codigo', id: 'inCodigo', list: (listaCatalogo(), 'catSalas'), autocomplete: 'off',
        value: s.codigo && s.codigo !== '?' ? s.codigo : '', placeholder: '?', oninput: ev => {
          const c = (S.seed.catalogo_salas || []).find(x => x.c === ev.target.value.trim()); const nm = ev.target.form.querySelector('[name=nome]');
          if (c && nm && !nm.value) nm.value = c.n || ''; } })),
      h('label', {}, 'Nome', h('input', { name: 'nome', value: s.nome || '' })),
      s.tipo === 'sala' || !s.tipo ? h('label', { class: 'chk full' }, h('input', { type: 'checkbox', name: 'revisada', id: 'chkRevisada', checked: !!s.revisada }), ' Sala revisada (conferi contorno, código e nome)') : null,
      h('label', {}, 'Tipo', h('select', { name: 'tipo' }, [['sala', 'Sala'], ['area', 'Área (agrupa salas/subáreas)'], ['marca', 'Subárea / marcação'], ['externa', 'Área externa']].map(([v, t]) => h('option', { value: v, selected: v === (s.tipo || 'sala') }, t)))),
      h('label', {}, 'Marcação (se subárea)', h('select', { name: 'marca' }, h('option', { value: '' }, '—'), Object.keys(COR_MARCA).map(k => h('option', { value: k, selected: k === s.marca }, k)))),
      h('label', { class: 'full' }, 'Nota', h('textarea', { name: 'nota', rows: 2 }, s.nota || ''))),
    h('div', { class: 'acts' },
      comExcluir ? h('button', { type: 'button', class: 'danger', id: 'btnExcluirSala', onclick: async () => { await gravarSala({ ...s, planta: S.planta, excluida: 1 }); fecharModal(); toast('Sala excluída'); } }, 'Excluir sala') : null,
      comExcluir && s.poly ? h('button', { type: 'button', id: 'btnVertices', onclick: () => { S.edModo = 'vertices'; S.edTmp = { sala: s, poly: s.poly.map(p => [...p]) }; fecharModal(); } }, '⬚ Editar forma (arestas e cantos)') : null,
      h('button', { type: 'button', onclick: fecharModal }, 'Cancelar'), h('button', { type: 'submit', class: 'primary' }, 'Salvar')));
  modal(form);
}
function editarSala(s) {
  formSala(s, `Editar ${rotuloSala(s)}`, async v => { await gravarSala({ ...s, ...v, planta: S.planta, editada: 1 }); fecharModal(); toast('Sala atualizada'); }, true);
}
function salvarSalaNova() {
  const poly = S.draw; const cx = Math.round(poly.reduce((a, p) => a + p[0], 0) / poly.length), cy = Math.round(poly.reduce((a, p) => a + p[1], 0) / poly.length);
  const base = { id: `U-${S.planta}-${Date.now().toString(36)}`, planta: S.planta, nivel: S.planta, tipo: 'sala', codigo: '?', nome: '', poly, label: [cx, cy], nova: 1 };
  formSala(base, 'Nova sala', async v => { S.draw = null; await gravarSala({ ...base, ...v }); fecharModal(); toast('Sala criada'); }, false);
}

// ---------- painel de sala / área ----------
function abrirSala(s, q) {
  const novo = !S.painel, mesma = !!S.painel && S.painel.id === s.id;  // painel já aberto nesta sala: não é uma entrada nova
  if (!S.filtro || S.filtro.sala !== s.id) { S.filtro = { sala: s.id, q: q || '', pref: '' }; S.abertos = {}; }  // o filtro vale enquanto estiver na sala
  else if (q != null) { S.filtro.q = q; S.filtro.pref = ''; }
  S.painel = s; if (novo) empilhar('painel', fecharPainelJa);
  if (!mesma) entrouSala(s).then(() => { if (S.painel === s) renderPainel(); });  // cada entrada: janela nova + tela de abertura com QR novo
  renderPainel();
  if (S.view === 'planta') { const pg = document.querySelector(`polygon[data-sala="${CSS.escape(s.id)}"]`); document.querySelectorAll('polygon.sel').forEach(p => p.classList.remove('sel')); if (pg) pg.classList.add('sel'); }
}
function fecharPainelJa() { S.painel = null; $('#painel').classList.remove('on'); if (S.view === 'planta') render(); }
function fecharPainel() { if (!desempilhar('painel')) fecharPainelJa(); }
const prefixo = tag => (String(tag || '').match(/^[A-Za-z]+/) || [String(tag || '')])[0];
function filtraSala(its) {
  const f = S.filtro || {}; const t = (f.q || '').trim().toLowerCase();
  const g = f.grupo ? grupoPorId(f.grupo) : null, gt = g ? new Set(g.tags) : null;   // ciclo 21b: filtro por grupo de equipamentos
  return its.filter(i => (!f.pref || prefixo(i.tag) === f.pref) && (!gt || gt.has(i.tag)) && (!t || [i.id, i.tag, i.equip, i.vol, i.crate].some(v => String(v ?? '').toLowerCase().includes(t))));
}
// sala (da planta) onde o item deveria estar, pelo Schedule/layout; e onde ele está agora (o informado na ficha vale mais)
const SL_TODOS = () => ({ id: '__SL__', planta: 'SL', tipo: 'area', codigo: (S.seed.plantas.SL && S.seed.plantas.SL.titulo) || 'Sala limpa', nome: 'todos os itens' });
function salaOrigem(it) {
  if (it.local) return salaPorId(it.local) || null;
  if (it.area || it.sub) return salasDe('SL').find(x => x.id === it.area) || salasDe('SL').find(x => x.id === it.sub) || null;
  if (S.seed.plantas.SL && (it.sala === (S.seed.plantas.SL.sala_itens || 'SALA LIMPA') || it.planta_novo === 'SL')) return SL_TODOS();
  return null;
}
function origemNa(it, s) {
  if (s.id === '__SL__' || s.tipo === 'bloco') return (salaOrigem(it) || {}).planta === 'SL';
  if (s.planta === 'SL') return it.area === s.id || it.sub === s.id;
  return [s.id, ...(s.juntou || [])].includes(it.local);
}
const nomeLocal = s => S.aliasInv[s.id] || (s.planta === 'SL' && s.id !== '__SL__' ? `Sala limpa · ${codSala(s)}` : codSala(s));
function ondeEsta(it) {
  const o = est(it.id).onde;
  if (o) { const s = salaPorId(o) || salaPorId(S.alias[o]); return s ? { s, k: s.id, rot: nomeLocal(s), informado: true } : { s: null, k: 'local:' + o, rot: o, informado: true }; }
  const s = salaOrigem(it); return s ? { s, k: s.id, rot: nomeLocal(s) } : { s: null, k: 'local:' + (it.sala || '—'), rot: it.sala || '—' };
}
const itensDoEquip = tag => S.itens.filter(i => i.tag === tag);
// "1 aqui · 3 na L0.P.105": onde estão os volumes de um equipamento, contados por local (o local "aqui" vem primeiro)
function resumoLocais(its, aquiId) {
  const m = new Map();
  for (const it of its) { const o = ondeEsta(it); const g = m.get(o.k) || { ...o, n: 0 }; g.n++; m.set(o.k, g); }
  return [...m.values()].sort((a, b) => (b.k === aquiId) - (a.k === aquiId) || b.n - a.n);
}
function grupoPorEquip(its) {
  const m = new Map();
  for (const it of its) { if (!m.has(it.tag)) m.set(it.tag, []); m.get(it.tag).push(it); }
  return [...m.entries()].sort((a, b) => (a[1][0].lote + a[0]).localeCompare(b[1][0].lote + b[0]));
}
function renderPainel() {
  const s = S.painel; const p = $('#painel');
  if (!s) { p.innerHTML = ''; return; }
  const ant = p.querySelector('.pbody'); const rol = ant && p.dataset.sala === s.id ? ant.scrollTop : 0; p.dataset.sala = s.id;  // mesma sala: mesma rolagem
  const foco = document.activeElement && document.activeElement.id === 'filtroSala';
  p.innerHTML = '';
  const todosSala = itensDaSala(s); const todos = filtraSala(todosSala);
  const its = ativos(todos); const foraL = todos.filter(foraEsc); const divL = todos.filter(it => divEsc(it) && !foraEsc(it));
  const of = oficialDe(s); const nota = est('SALA:' + of.id); const f = S.filtro || (S.filtro = { sala: s.id, q: '', pref: '' });
  const lemb = lembretes(s);
  const prefs = [...new Set(todosSala.map(i => prefixo(i.tag)))].sort();
  const filtrando = !!(f.pref || f.grupo || (f.q || '').trim());
  const gSala = gruposSalvos().filter(g => g.tags.some(t => todosSala.some(i => i.tag === t)));
  const head = h('div', { class: 'phead' },
    h('div', {}, h('button', { class: 'voltar', id: 'btnVoltarPainel', onclick: fecharPainel }, '← Voltar'), h('h2', {}, rotuloSala(s) || s.id),
      h('div', { class: 'sub' }, `${{ sala: 'Sala', area: 'Área', marca: 'Subárea / marcação', externa: 'Área externa' }[s.tipo] || ''}${s.area_m2 ? ' · ' + Math.round(s.area_m2) + ' m²' : ''} · ${its.length} itens · ${conferidos(its)} conferidos`,
        of !== s ? h('div', { class: 'nota marca-of', id: 'avisoMarca' }, `Marcação: a janela, o QR e as fotos vão para a sala ${rotuloSala(of)}`) : null,
        s.duvida ? h('div', { class: 'nota duvida', id: 'avisoDuvida' }, '⚠ ' + s.duvida) : null,
        s.nota ? h('div', { class: 'nota' }, '📌 ' + s.nota) : null, nota.com ? h('div', { class: 'nota' }, '📝 ' + nota.com) : null,
        lemb.length ? h('div', { class: 'nota lembrete', id: 'lembreteSala' }, `⚡ Nesta sala: ${lemb.map(l => l.rot).join(' · ')} – fotografar`) : null)),
    h('div', { class: 'pact' },
      h('button', { class: 'bt-diario', 'data-diario': '1', title: 'Diário de hoje', 'aria-label': 'Diário de hoje', onclick: abrirDiario }, '📓'),
      h('button', { id: 'btnAbertura', class: 'primary qr-btn', title: 'Mostrar de novo a tela de abertura (QR) desta entrada na sala, para o fotógrafo', onclick: () => mostrarQR(s) }, '📺 Mostrar QR'),
      h('button', { id: 'btnDetalhes', class: S.det ? 'on' : '', 'aria-pressed': String(!!S.det), title: 'Mostrar peso e dimensões de todos os itens', onclick: () => { S.det = !S.det; S.detIt.clear(); renderPainel(); } }, S.det ? 'Detalhes: ligados' : 'Detalhes'),
      h('button', { id: 'btnNotasSala', onclick: () => notasSala(s) }, '📝 Notas / inspeção'),
      its.length > 1 ? btnVarios(() => ({ titulo: rotuloSala(s) || s.id, its }), 'sala') : null,
      h('button', { id: 'btnNovoItem', onclick: () => novoItem(s) }, '+ Item não previsto'),
      h('button', { class: 'x', onclick: fecharPainel, 'aria-label': 'Fechar' }, '✕')));
  // filtro da sala (ciclo 7): texto (tag, equipamento, CF-ID, volume) + botões rápidos com os prefixos das tags presentes
  const inp = h('input', { type: 'search', id: 'filtroSala', placeholder: 'Filtrar: tag, equipamento, CF-ID, volume…', value: f.q || '', autocomplete: 'off',
    oninput: ev => { f.q = ev.target.value; renderPainel(); } });
  const barra = todosSala.length > 1 ? h('div', { class: 'pfiltro' }, inp,
    prefs.length > 1 ? h('div', { class: 'prefs', id: 'prefsSala' }, prefs.map(pf => h('button', { class: 'chip sm' + (f.pref === pf ? ' on' : ''), 'data-pref': pf,
      onclick: () => { f.pref = f.pref === pf ? '' : pf; renderPainel(); } }, pf))) : null,
    gSala.length ? h('div', { class: 'prefs', id: 'gruposSala' }, gSala.map(g => h('button', { class: 'chip sm grupo' + (f.grupo === g.id ? ' on' : ''), 'data-grupo': g.id,
      onclick: () => { f.grupo = f.grupo === g.id ? '' : g.id; renderPainel(); } }, `🗂 ${g.nome}`))) : null,
    f.grupo && ativos(todos).length ? h('button', { class: 'mini', id: 'btnConfGrupo', onclick: () => conferirTodos(todos) }, `✓ Conferir todos do grupo (${ativos(todos).length})`) : null,
    filtrando ? h('div', { class: 'sub', id: 'nFiltro' }, `${todos.length} de ${todosSala.length} itens `, h('button', { class: 'mini', id: 'btnLimparFiltro', onclick: () => { f.q = ''; f.pref = ''; f.grupo = ''; renderPainel(); } }, '✕ limpar filtro')) : null) : null;
  const body = h('div', { class: 'pbody' });
  body.append(secFotos(s));  // as fotos da sala vêm antes da lista de equipamentos
  const grupos = grupoPorEquip(its);
  for (const b of agrupar(grupos, x => x[0])) body.append(b.g ? blocoGrupo(b.g, b.xs, (t, l) => blocoEquip(t, l, false, s), b.xs.length === 1 && !!(f.q || '').trim()) : blocoEquip(b.x[0], b.x[1], grupos.length <= 3, s));
  if (!its.length && filtrando) body.append(h('p', { class: 'vazio' }, 'Nenhum item desta sala passa no filtro.'));
  else if (!its.length) body.append(h('p', { class: 'vazio' }, foraL.length || divL.length ? 'Todos os itens daqui estão fora do escopo ou em divergência.' : 'Nenhum item previsto aqui. Use "+ Item não previsto" para registrar o que encontrar, "Fotos da sala" para fotografar e "Notas / inspeção" para observações.'));
  if (foraL.length) { // à parte, recolhido: não conta na planta, mas dá para rever e desfazer
    const det = h('details', { class: 'eq fora-grupo', id: 'grupoFora' }, h('summary', {}, h('b', {}, `⊘ ${ESC().rotulo_fora} (${foraL.length})`),
      h('span', { class: 'nm' }, ' não contam na planta nem nas pendências')));
    for (const it of foraL) det.append(linhaItem(it));
    body.append(det);
  }
  if (divL.length) {
    const det = h('details', { class: 'eq div-grupo', id: 'grupoDiv', open: true }, h('summary', {}, h('b', {}, `⚠ Divergências – ${ESC().rotulo_diverg} (${divL.length})`),
      h('span', { class: 'nm' }, ' com comentário e foto; não contam nas pendências')));
    for (const it of divL) det.append(linhaItem(it));
    body.append(det);
  }
  p.append(...[head, barra, body].filter(Boolean)); p.classList.add('on'); body.scrollTop = rol;
  if (foco) { inp.focus(); try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch { /* campo de busca sem seleção */ } }
}
// marca/desmarca "fora do escopo" num conjunto de itens (ficha ou lote por equipamento) – reversível
async function marcarFora(lst, motivo, obs) {
  podeRegistrar();
  for (const it of lst) {
    const e = { ...est(it.id), fora: motivo || '', fora_obs: motivo ? (obs || '') : '', ts: Date.now() };
    S.estado.set(it.id, e); await DB.put('estado', e);
    await log('item', it.id, 'fora', motivo ? `${motivo}${obs ? ' – ' + obs : ''}` : '(voltou ao escopo)');
  }
}
async function marcarDiverg(lst, motivo, obs, fotoIds) {
  podeRegistrar();
  for (const it of lst) {
    const e0 = est(it.id);
    const e = { ...e0, diverg: motivo || '', diverg_obs: motivo ? (obs || '') : '', fotos: [...new Set([...(e0.fotos || []), ...(fotoIds || [])])], ts: Date.now() };
    S.estado.set(it.id, e); await DB.put('estado', e);
    await log('item', it.id, 'divergência', motivo ? `${motivo} – ${obs}` : '(divergência resolvida)');
  }
}
function loteDiverg(tag, lst) {
  const alvo = ativos(lst); let fotos = [];
  const box = h('div', { class: 'thumbs' });
  const form = h('form', { class: 'ficha', onsubmit: async ev => {
    ev.preventDefault(); const fd = new FormData(form);
    if (!fd.get('motivo') || !(fd.get('obs') || '').trim() || !fotos.length) { toast('Divergência exige motivo, comentário e foto'); return; }
    await marcarDiverg(alvo, fd.get('motivo'), fd.get('obs').trim(), fotos.map(f => f.id));
    await log('lote', tag, 'Divergência (todos)', `${alvo.length} · ${fd.get('motivo')}`);
    fecharModal(); toast(`${alvo.length} itens de ${tag} em divergência`);
  } },
    h('h2', {}, `${tag} – ${ESC().rotulo_diverg}`),
    h('p', { class: 'sub' }, `Registra divergência para os ${alvo.length} itens de ${tag}. Exige comentário e pelo menos uma foto (do local onde deveria estar). Conta à parte no Resumo e no dashboard.`),
    h('div', { class: 'grid' },
      h('label', {}, 'Motivo', h('select', { name: 'motivo', id: 'loteDivMotivo' }, h('option', { value: '' }, '—'), ESC().motivos_diverg.map(m => h('option', { value: m }, m)))),
      h('label', { class: 'full' }, 'Comentário (obrigatório)', h('textarea', { name: 'obs', id: 'loteDivObs', rows: 2, placeholder: `onde procurou, quem confirmou… (${DITAR})` }))),
    h('div', { class: 'fotos' }, h('b', {}, 'Foto (obrigatória)'), box,
      h('label', { class: 'btn' }, '📷 Tirar / escolher foto', h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, name: 'foto', id: 'loteDivFoto',
        onchange: async ev => { for (const f of ev.target.files) { const fo = await addFoto(f, alvo[0]); fotos.push(fo); box.append(thumb(fo)); } ev.target.value = ''; } }))),
    h('div', { class: 'acts' }, h('button', { type: 'button', onclick: fecharModal }, 'Cancelar'), h('button', { type: 'submit', class: 'primary', id: 'btnLoteDiv' }, `Registrar ${alvo.length} itens`)));
  modal(form);
}
function loteFora(tag, lst) {
  const aqui = ativos(lst), ids = new Set(aqui.map(i => i.id));
  // v1.6.2: os outros volumes do mesmo equipamento (em outra sala, ou sem sala na planta). Antes, "todos" marcava só os listados na
  // tela – e os outros continuavam no escopo, sem aviso (no Quadro, o equipamento ficava meio cinza, meio "a conferir").
  // Ciclo 11b: a opção "Equipamento inteiro" continua, mostrando onde estão os outros volumes, mas vem DESMARCADA – marcar fora do escopo
  // por engano tira o volume dos totais e das pendências. O aviso final diz quantos continuam no escopo.
  const outros = ativos(itensDoEquip(tag)).filter(i => !ids.has(i.id));
  const form = h('form', { class: 'ficha', onsubmit: async ev => {
    ev.preventDefault(); const fd = new FormData(form);
    if (!fd.get('motivo')) { toast('Escolha o motivo'); return; }
    const alvo = fd.get('inteiro') ? [...aqui, ...outros] : aqui;
    await marcarFora(alvo, fd.get('motivo'), fd.get('obs') || '');
    await log('lote', tag, 'Fora do escopo (todos)', `${alvo.length} · ${fd.get('motivo')}`);
    const ficam = ativos(itensDoEquip(tag)).length;
    fecharModal(); toast(`${alvo.length} volume${alvo.length === 1 ? '' : 's'} de ${tag} fora do escopo${ficam ? ` · ${ficam} continua${ficam === 1 ? '' : 'm'} no escopo` : ' (equipamento inteiro)'}`);
  } },
    h('h2', {}, `${tag} – ${ESC().rotulo_fora}`),
    outros.length ? h('label', { class: 'chk inteiro', id: 'foraInteiro' }, h('input', { type: 'checkbox', name: 'inteiro', id: 'chkForaInteiro' }),
      h('b', {}, `Equipamento inteiro: marcar também os ${outros.length} volume${outros.length === 1 ? '' : 's'} que não estão nesta lista`),
      h('span', { class: 'sub' }, ` (${resumoLocais(outros).map(g => `${g.n} em ${g.rot}`).join(' · ')}). Sem marcar, ${aqui.length === 1 ? 'fica fora do escopo só o volume daqui' : `ficam fora do escopo só os ${aqui.length} daqui`}; os outros continuam no escopo.`)) : null,
    h('p', { class: 'sub' }, `Só para motivo documentado. Marca os ${aqui.length} itens de ${tag} ${lst[0].equip ? '(' + lst[0].equip + ') ' : ''}listados aqui${outros.length ? ' e, só se você marcar a opção acima, o equipamento inteiro' : ''}. Eles saem da planta e das pendências, mas ficam na Lista (filtro "Fora do escopo"), no histórico e no pacote do dia. Dá para desfazer. Item que não foi encontrado é divergência, não fora do escopo.`),
    h('div', { class: 'grid' },
      h('label', {}, 'Motivo', h('select', { name: 'motivo', id: 'loteMotivo' }, h('option', { value: '' }, '—'), ESC().motivos_fora.map(m => h('option', { value: m }, m)))),
      h('label', {}, 'Detalhe (opcional)', h('input', { name: 'obs', placeholder: 'ex.: retirado no lote 1, em 2025' }))),
    h('div', { class: 'acts' }, h('button', { type: 'button', onclick: fecharModal }, 'Cancelar'), h('button', { type: 'submit', class: 'primary', id: 'btnLoteFora' }, outros.length ? 'Marcar fora do escopo' : `Marcar ${aqui.length} itens`)));
  modal(form);
}
async function notasSala(s) {
  const id = 'SALA:' + oficialDe(s).id; const e = est(id);  // notas escritas a partir de uma marcação ficam na sala oficial
  const form = h('form', { class: 'ficha', onsubmit: async ev => {
    ev.preventDefault(); const fd = new FormData(form);
    await setEstado(id, { com: fd.get('com') || '', estado: fd.get('estado') || '' }, 'notas sala', fd.get('com') || '');
    fecharModal(); toast('Notas salvas');
  } },
    h('h2', {}, `Notas / inspeção – ${rotuloSala(s)}`),
    h('p', { class: 'sub' }, 'Observações gerais da sala (piso, paredes, forro, portas, iluminação, infiltração, elétrica). As fotos ficam em "Fotos da sala", no painel.'),
    h('div', { class: 'grid' },
      h('label', {}, 'Condição geral', h('select', { name: 'estado' }, h('option', { value: '' }, '—'), ['Boa', 'Regular', 'Ruim', 'Interditada'].map(o => h('option', { value: o, selected: o === e.estado }, o)))),
      h('label', { class: 'full' }, 'Observações', h('textarea', { name: 'com', rows: 4, placeholder: DITAR }, e.com || ''))),
    h('div', { class: 'acts' }, h('button', { type: 'button', onclick: fecharModal }, 'Cancelar'), h('button', { type: 'submit', class: 'primary' }, 'Salvar')));
  modal(form);
}

// ---------- fotos da sala (ciclo 8): registro com comentário, equipamento e ponto na planta ----------
// lembretes da sala (da sala oficial, se for marcação); o mesmo quadro com dois nomes (tag "A/B" e outra linha só "B") aparece uma vez
function lembretes(s0) {
  const s = oficialDe(s0), L = (S.seed && S.seed.lembretes) || {}, l = [...(L[s.id] || []), ...(s.codigo && s.codigo !== s.id ? (L[s.codigo] || []) : [])];
  const nomes = x => String(x.tag || x.rot || '').split('/').map(t => t.toUpperCase().replace(/[^A-Z0-9]+/g, '')).filter(Boolean), vistos = new Set(), fica = new Set();
  for (const x of [...l].sort((a, b) => nomes(b).length - nomes(a).length)) { const n = nomes(x); if (n.length && n.every(t => vistos.has(t))) continue; n.forEach(t => vistos.add(t)); fica.add(x); }
  return l.filter(x => fica.has(x));
}
function urlFoto(id) {  // miniatura: a imagem é lida do aparelho uma vez e reaproveitada
  if (!S.thumbUrl.has(id)) S.thumbUrl.set(id, DB.get('fotos', id).then(f => (f && f.blob ? URL.createObjectURL(f.blob) : '')));
  return S.thumbUrl.get(id);
}
function thumbReg(m, s) {
  const img = h('img', { alt: m.nome }); urlFoto(m.id).then(u => { if (u) img.src = u; });
  const marcas = [m.com ? '💬' : '', m.equip ? '🔧' : '', m.ponto ? '📍' : ''].join('');
  return h('figure', { class: 'reg', 'data-foto': m.id, title: 'Tocar para comentar, ligar a um equipamento ou marcar o ponto', onclick: () => editarFoto(m.id, s) },
    img, h('figcaption', {}, `${m.id} ${marcas}`), m.recebida ? h('div', { class: 'reg-rec', 'data-rec': m.id }, `📥 recebida${m.de ? ' de ' + m.de : ''}`) : null, m.marcacao ? h('div', { class: 'reg-marc' }, m.marcacao) : null, m.com ? h('div', { class: 'reg-com' }, m.com) : null, m.equip ? h('div', { class: 'reg-eq' }, m.equip) : null,
    acoesFoto(m.id, () => { if (S.painel) renderPainel(); }));
}
// seção "Fotos da sala": câmera contínua (foto → foto → foto, sem sair da tela) e, como alternativa, a câmera/galeria do aparelho
function secFotos(s) {
  const l = fotosDaSala(s), of = oficialDe(s);
  const aoEscolher = async ev => { const fs = [...ev.target.files]; ev.target.value = ''; for (const f of fs) await addFotoSala(f, s); renderPainel(); };
  return h('section', { class: 'fotos-sala', id: 'fotosSala' },
    h('div', { class: 'fs-head' }, h('b', { id: 'nFotosSala' }, `📷 Fotos da sala${of !== s ? ' ' + codSala(of) : ''} (${l.length})`),
      h('button', { type: 'button', class: 'primary', id: 'btnFotografar', onclick: () => abrirCamera(s) }, '📷 Fotografar'),
      btnGaleria('inFotoSala', async (f, gx) => { await addFotoSala(f, s, gx); renderPainel(); }),
      h('button', { type: 'button', class: 'mini', id: 'btnRecSala', title: 'Foto que chegou de outra pessoa (não conta como foto tirada na sala)', onclick: () => telaRecebidas({ tipo: 'sala', s }) }, '📥 Recebida'),
      h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, id: 'inFotoCap', onchange: aoEscolher })),
    l.length ? null : h('p', { class: 'sub' }, 'Sem fotos ainda. "Fotografar" abre a câmera e tira várias fotos seguidas; o comentário pode ficar para depois.'),
    h('div', { class: 'thumbs', id: 'thumbsSala' }, l.map(m => thumbReg(m, s))),
    l.length ? h('p', { class: 'sub' }, 'Toque numa foto para comentar, ligar a um equipamento ou marcar o ponto na planta.') : null);
}
// ---------- apagar foto (v1.6.2) ----------
// Foto que ainda não foi em pacote: some de vez do aparelho. Foto que já foi em pacote: fica marcada como descartada (não aparece mais
// no app) e sai um registro "foto descartada" (id, arquivo, hora, quem) – no escritório o fechar_dia.py tira a foto do painel, da mesa,
// das legendas e do relatório e guarda o arquivo numa pasta à parte. Backup e restaurar levam a foto descartada como descartada.
// Aparelho inativo: pede a mesma confirmação explícita de registrar. Devolve uma função que desfaz (ou null, se nada foi apagado).
async function apagarFoto(id) {
  podeRegistrar();
  const f = await DB.get('fotos', id); if (!f || f.desc) return null;
  const ts = Date.now(), por = S.meta.conferente || '', dono = f.item && !String(f.item).startsWith('SALA:') ? f.item : null;
  const tiraDoItem = async () => { if (!dono) return; const e = est(dono); if (!(e.fotos || []).includes(id)) return; const n = { ...e, fotos: e.fotos.filter(x => x !== id), ts: Date.now() }; S.estado.set(dono, n); await DB.put('estado', n); };
  const poeNoItem = async () => { if (!dono) return; const e = est(dono); if ((e.fotos || []).includes(id)) return; const n = { ...e, fotos: [...(e.fotos || []), id].sort(), ts: Date.now() }; S.estado.set(dono, n); await DB.put('estado', n); };
  const noIndice = fn => { if (!f.reg) return; const l = S.fotosSala.get(f.sala_id) || []; fn(l); S.fotosSala.set(f.sala_id, l); };
  const prepDono = Object.values(S.meta.prep || {}).find(p => prepFotos(p).includes(id));
  const prepSem = async () => { const p = S.meta.prep[prepDono.id], fs = prepFotos(p).filter(x => x !== id); S.meta.prep = { ...S.meta.prep, [prepDono.id]: { ...p, fotos: fs, foto: fs[fs.length - 1] || '', ts: Date.now() } }; await DB.put('meta', S.meta.prep, 'prep'); };
  const prepCom = async () => { const p = S.meta.prep[prepDono.id], fs = [...new Set([...prepFotos(p), id])].sort(); S.meta.prep = { ...S.meta.prep, [prepDono.id]: { ...p, fotos: fs, foto: fs[fs.length - 1] || '', ts: Date.now() } }; await DB.put('meta', S.meta.prep, 'prep'); };
  const extra = { foto: id, nome: nomeFoto(f.nome), foto_ts: f.ts, sala: f.sala_id || f.sala || '', item: dono || '', por };
  // v1.9.0: foto da plaqueta – sai da (ou volta à) lista de fotos de plaqueta do equipamento
  const plaq = volta => { if (!f.plaqueta || !f.tag) return; const l = (S.fotosPlaq.get(f.tag) || []).filter(x => x !== id); if (volta) l.push(id); S.fotosPlaq.set(f.tag, l.sort()); };
  if (!f.exportado) {   // ainda não foi em pacote: apaga de vez
    await DB.del('fotos', id); S.thumbUrl.delete(id); noIndice(l => { const i = l.findIndex(x => x.id === id); if (i >= 0) l.splice(i, 1); }); plaq(false);
    await tiraDoItem(); if (prepDono) await prepSem();
    await log('foto', id, 'foto apagada', extra.nome, { ...extra, antes_do_pacote: 1 });
    return async () => {
      await DB.put('fotos', f); noIndice(l => { const { blob, ...m } = f; l.push(m); l.sort((a, b) => a.ts - b.ts); }); await poeNoItem(); plaq(true);
      if (prepDono) await prepCom();
      await log('foto', id, 'foto restaurada', extra.nome, { ...extra, antes_do_pacote: 1 });
    };
  }
  const d = { ...f, desc: 1, desc_ts: ts, desc_por: por, ts_edit: ts }; await DB.put('fotos', d);
  noIndice(l => { const i = l.findIndex(x => x.id === id); if (i >= 0) l[i] = { ...l[i], desc: 1, desc_ts: ts, desc_por: por }; }); await tiraDoItem();
  if (prepDono) await prepSem();   // v1.7.0: foto de item da Preparação do site que já foi em pacote – sai da grade do item
  plaq(false);
  await log('foto', id, 'foto descartada', extra.nome, extra);
  return async () => {
    const { desc, desc_ts, desc_por, ...v } = d; await DB.put('fotos', { ...v, ts_edit: Date.now() }); plaq(true);
    noIndice(l => { const i = l.findIndex(x => x.id === id); if (i >= 0) { const { desc: _d, desc_ts: _t, desc_por: _p, ...m } = l[i]; l[i] = m; } }); await poeNoItem();
    if (prepDono) await prepCom();
    await log('foto', id, 'foto restaurada', extra.nome, extra);
  };
}
// "Apagar" na galeria (sala e item): pede confirmação
async function apagarComConfirmacao(id, depois) {
  const f = await DB.get('fotos', id); if (!f) return false;
  if (!confirm(`Apagar a foto ${id}?\n\n${f.exportado ? 'Ela já foi em um pacote do dia: sai também do painel e do relatório no escritório (o arquivo fica guardado lá, à parte).' : 'Ela ainda não foi em pacote: some de vez deste aparelho.'}`)) return false;
  const desfaz = await apagarFoto(id); if (!desfaz) return false;
  if (depois) depois();
  toastAcao(`Foto ${id} apagada`, 'desfazer', async () => { await desfaz(); refrescar(); toast(`Foto ${id} de volta`); });
  return true;
}
const btnApagar = (id, depois) => h('button', { type: 'button', class: 'mini apagar', 'data-apagar': id, title: 'Apagar esta foto', onclick: async ev => { ev.stopPropagation(); ev.preventDefault(); await apagarComConfirmacao(id, depois); } }, '🗑 Apagar');
async function addFotoSala(file, s, gx) {   // gx (ciclo 20): marca e hora da foto da galeria
  podeRegistrar();
  const o = oficialDe(s);  // foto tirada numa marcação: fica na sala oficial, com a marcação guardada
  return addFoto(file, { id: 'SALA:' + o.id, tag: 'SALA' }, o.codigo && o.codigo !== '?' ? o.codigo : o.id,
    { sala_id: o.id, planta: o.planta || s.planta || S.planta, origem: 'app', com: '', equip: '', ponto: null, reg: 1, ...(o !== s ? { marcacao: nomeMarca(s), marca_id: s.id } : {}), ...(gx || {}) });
}
// câmera dentro do app: cada toque no disparador grava uma foto e a câmera continua aberta
async function abrirCamera(s) {
  let stream = null; const PEDIDO = { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 4096 }, height: { ideal: 3072 } } };
  try { stream = await navigator.mediaDevices.getUserMedia(PEDIDO); }
  catch { const i = $('#inFotoCap'); if (i) { toast('Câmera do app indisponível – abrindo a câmera do aparelho'); i.click(); } return; }
  const video = h('video', { autoplay: true, playsinline: true, muted: true }); video.srcObject = stream; video.muted = true;
  const cnt = h('b', { id: 'camN' }, '0 fotos'), ult = h('img', { id: 'camUlt', alt: '' }); let n = 0, fila = Promise.resolve(); const feitas = [];
  const lix = h('button', { type: 'button', id: 'btnCamApagar', class: 'cam-lixo', hidden: true, 'aria-label': 'Apagar a última foto', title: 'Apagar a última foto' }, '🗑');
  const mostra = async () => { n = feitas.length; cnt.textContent = `${n} foto${n === 1 ? '' : 's'}`; lix.hidden = !n; if (n) { ult.src = await urlFoto(feitas[n - 1]); ult.dataset.foto = feitas[n - 1]; } else { ult.removeAttribute('src'); delete ult.dataset.foto; } };
  lix.onclick = () => { fila = fila.then(async () => {   // um toque apaga a última; "desfazer" por alguns segundos; a câmera continua aberta
    const id = feitas[feitas.length - 1]; if (!id) return; const desfaz = await apagarFoto(id); if (!desfaz) return;
    feitas.pop(); await mostra();
    toastAcao(`Foto ${id} apagada`, 'desfazer', async () => { await desfaz(); feitas.push(id); feitas.sort(); await mostra(); if (!$('#camera') && S.painel) renderPainel(); });
  }).catch(x => { if (!(x && x.inativo)) toast('Não apagou: ' + x.message); }); };
  const disparar = () => {
    el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 120);
    fila = fila.then(async () => {
      let blob = null; const tr = stream.getVideoTracks()[0];
      try { if (window.ImageCapture && !window.__TEST__) blob = await new ImageCapture(tr).takePhoto(); } catch { blob = null; }  // resolução cheia do sensor, se houver
      if (!blob) { const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight; c.getContext('2d').drawImage(video, 0, 0); blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92)); }
      const m = await addFotoSala(blob, s); feitas.push(m.id); await mostra();
    }).catch(x => toast('Foto não gravada: ' + x.message));
  };
  const el = h('div', { id: 'camera' }, video,
    h('div', { class: 'cam-topo' }, h('b', {}, `📷 ${codSala(s)}`), h('span', {}, 'foto → foto → foto; o comentário fica para depois')),
    h('div', { class: 'cam-barra' }, h('span', { class: 'cam-ult' }, h('span', { class: 'cam-mini' }, ult, lix), cnt),
      h('button', { id: 'btnDisparo', 'aria-label': 'Tirar foto', onclick: disparar }),
      h('button', { id: 'btnCamFim', class: 'primary', onclick: () => { if (!desempilhar('camera')) fim(); } }, 'Concluir')));
  // v1.7.0 – bateria: app oculto → a câmera é fechada (o aparelho deixa de filmar); ao voltar, abre de novo na mesma tela
  const cam = { ativa: () => !!stream && stream.getTracks().some(t => t.readyState === 'live'), parar: () => { if (stream) stream.getTracks().forEach(t => t.stop()); },
    retomar: async () => { if (cam.ativa() || !el.isConnected) return; try { stream = await navigator.mediaDevices.getUserMedia(PEDIDO); video.srcObject = stream; window.__BATERIA__ = estadoBateria(); }
      catch { toast('A câmera não reabriu – toque em "Concluir" e em "Fotografar" de novo'); } } };
  CAMS.add(cam);
  const fim = () => { CAMS.delete(cam); cam.parar(); fila.then(() => { el.remove(); if (S.painel) renderPainel(); }); };
  document.body.append(el); empilhar('camera', fim);
  if (document.hidden) cam.parar();
}
// miniatura da sala: toque marca o ponto (coordenadas do mapa) onde a foto foi tirada
function miniSala(s, ponto, aoMarcar) {
  const NS = 'http://www.w3.org/2000/svg', plId = s.planta || S.planta, pl = S.seed.plantas[plId] || S.seed.plantas[S.planta];
  let x0 = 0, y0 = 0, w = pl.w, hh = pl.h;
  if (s.poly && s.poly.length) {
    const xs = s.poly.map(p => p[0]), ys = s.poly.map(p => p[1]); const mx = Math.max(40, (Math.max(...xs) - Math.min(...xs)) * 0.12), my = Math.max(40, (Math.max(...ys) - Math.min(...ys)) * 0.12);
    x0 = Math.min(...xs) - mx; y0 = Math.min(...ys) - my; w = Math.max(...xs) - Math.min(...xs) + 2 * mx; hh = Math.max(...ys) - Math.min(...ys) + 2 * my;
  }
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', `${x0} ${y0} ${w} ${hh}`); svg.id = 'miniSala'; svg.classList.add('mini-sala');
  const im = document.createElementNS(NS, 'image'); im.setAttribute('href', S.plantaUrls[plId] || ''); im.setAttribute('width', pl.w); im.setAttribute('height', pl.h); svg.append(im);
  if (s.poly) { const pg = document.createElementNS(NS, 'polygon'); pg.setAttribute('points', s.poly.map(p => p.join(',')).join(' ')); svg.append(pg); }
  const pt = document.createElementNS(NS, 'circle'); pt.setAttribute('r', Math.max(w, hh) / 45); svg.append(pt);
  const poe = p => { pt.style.display = p ? '' : 'none'; if (p) { pt.setAttribute('cx', p[0]); pt.setAttribute('cy', p[1]); } };
  poe(ponto);
  svg.addEventListener('click', ev => {
    const m = svg.getScreenCTM(); if (!m) return; const q = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse());
    const p = [Math.round(q.x), Math.round(q.y)]; poe(p); aoMarcar(p);
  });
  svg.limpar = () => poe(null);
  return svg;
}
async function editarFoto(id, s) {
  const f = await DB.get('fotos', id); if (!f) return;
  s = s || salaPorId(f.sala_id) || { id: f.sala_id, codigo: f.sala, planta: f.planta };
  let ponto = f.ponto || null;
  const daSala = grupoPorEquip(itensDaSala(s)).map(([tag, lst]) => [tag, lst[0].equip || '']);
  const selEq = h('select', { name: 'equip', id: 'fotoEq' });
  const montaEq = filtro => {
    const val = selEq.options.length ? selEq.value : (f.equip || ''), t = (filtro || '').trim().toLowerCase(), passa = ([tag, nm]) => !t || `${tag} ${nm}`.toLowerCase().includes(t) || tag === val;
    const op = ([tag, nm]) => h('option', { value: tag, selected: tag === val }, `${tag}${nm ? ' · ' + nm : ''}`);
    const aqui = daSala.filter(passa), tags = new Set(daSala.map(x => x[0]));
    const outros = t || (val && !tags.has(val)) ? S.seed.equips.filter(e => !tags.has(e.tag)).map(e => [e.tag, e.nome || '']).filter(passa).slice(0, 30) : [];
    selEq.innerHTML = '';
    const l117 = eqsL117().map(e => [e.tag, e.nome || '']).filter(passa);   // ciclo 22l
    selEq.append(h('option', { value: '', selected: !val }, '— nenhum —'), ...(aqui.length ? [h('optgroup', { label: 'Nesta sala' }, aqui.map(op))] : []), ...(outros.length ? [h('optgroup', { label: 'Outros equipamentos' }, outros.map(op))] : []), ...(l117.length ? [h('optgroup', { label: 'Lote 117' }, l117.map(op))] : []));
    if (val && ![...selEq.options].some(o => o.value === val)) selEq.append(h('option', { value: val, selected: true }, val));
    selEq.value = val;
  };
  montaEq('');
  const img = h('img', { class: 'foto-grande', alt: f.nome, src: await urlFoto(id) });
  const mini = miniSala(s, ponto, p => { ponto = p; $('#fotoPonto').textContent = `ponto ${p[0]}, ${p[1]}`; });
  const form = h('form', { class: 'ficha', id: 'fichaFoto', onsubmit: async ev => {
    ev.preventDefault(); const fd = new FormData(form);
    const novo = { ...(await DB.get('fotos', id)), com: (fd.get('com') || '').trim(), equip: fd.get('equip') || '', ponto, planta: f.planta || s.planta || S.planta, ts_edit: Date.now() };
    if (eqL117(novo.equip)) novo.frente = 'L117'; else if (novo.frente === 'L117') delete novo.frente;   // ciclo 22l: foto de equipamento do Lote 117 não é da MD
    await DB.put('fotos', novo);
    const l = S.fotosSala.get(f.sala_id) || [], i = l.findIndex(x => x.id === id), { blob, ...m } = novo; if (i >= 0) l[i] = m;
    await log('foto', id, 'registro', [novo.com, novo.equip, ponto ? `ponto ${ponto.join(',')}` : ''].filter(Boolean).join(' | '), { sala: f.sala_id });
    fecharModal(); toast(`${id} atualizada`);
  } },
    h('h2', {}, `${id} · ${rotuloSala(s) || f.sala}`), h('p', { class: 'sub', id: 'fotoOrigem' }, f.recebida ? `Foto ${rotuloRecebida(f)} · ${f.nome}` : `${fmtD(f.ts)} · origem: ${f.origem || 'app'} · ${f.nome}`), img,
    h('div', { class: 'grid' },
      h('label', { class: 'full' }, 'Comentário (só se a foto não deixar claro)', h('textarea', { name: 'com', id: 'fotoCom', rows: 2, placeholder: DITAR }, f.com || '')),
      h('div', { class: 'fl full' }, 'Equipamento (opcional)',
        h('input', { type: 'search', id: 'fotoEqBusca', placeholder: 'Buscar tag ou nome…', autocomplete: 'off', oninput: ev => montaEq(ev.target.value) }), selEq),
      h('div', { class: 'fl full' }, 'Ponto na planta (opcional): toque na miniatura da sala', mini,
        h('div', { class: 'sub' }, h('span', { id: 'fotoPonto' }, ponto ? `ponto ${ponto[0]}, ${ponto[1]}` : 'sem ponto'), ' ',
          h('button', { type: 'button', class: 'mini', id: 'btnLimparPonto', onclick: () => { ponto = null; mini.limpar(); $('#fotoPonto').textContent = 'sem ponto'; } }, 'Limpar ponto')))),
    h('div', { class: 'acts' }, h('button', { type: 'button', class: 'danger', id: 'btnApagarFoto', onclick: async () => { if (await apagarComConfirmacao(id)) fecharModal(); } }, '🗑 Apagar'),
      h('button', { type: 'button', onclick: fecharModal }, 'Cancelar'), h('button', { type: 'submit', class: 'primary', id: 'btnSalvarFoto' }, 'Salvar')));
  modal(form);
}

// v1.5.1: dois ou mais itens do MESMO equipamento com o MESMO nome de volume – mostra em destaque o que os diferencia:
// o nº do volume ("vol. 2/20"), se cada um tiver o seu; senão o nº da caixa; senão a posição entre os iguais ("2 de 5 iguais", na ordem da lista)
function diferenca(it) {
  if (!S._ig || S._ig.n !== S.itens.length) {
    const g = new Map(); for (const i of S.itens) { const k = i.tag + '\u0001' + (i.vol || ''); if (!g.has(k)) g.set(k, []); g.get(k).push(i); }
    const m = new Map(), dist = (l, c) => l.every(x => x[c] != null && x[c] !== '') && new Set(l.map(x => String(x[c]))).size === l.length;
    for (const l of g.values()) {
      if (l.length < 2) continue;
      const modo = dist(l, 'nvol') ? 'nvol' : dist(l, 'crate') ? 'crate' : 'ordem';
      l.forEach((x, k) => m.set(x.id, modo === 'nvol' ? `vol. ${x.nvol}` : modo === 'crate' ? `caixa ${x.crate}` : `${k + 1} de ${l.length} iguais`));
    }
    S._ig = { n: S.itens.length, m };
  }
  return S._ig.m.get(it.id) || '';
}
function blocoEquip(tag, lst, abrir = false, sala = null) {
  const pr = progresso(lst); const nAt = ativos(lst).length;
  const det = h('details', { class: 'eq', open: S.abertos[tag] ?? (abrir || lst.length <= 12), 'data-tag': tag, ontoggle: () => { S.abertos[tag] = det.open; } });
  const eqInfo = (S.seed.equips.find(e => e.tag === tag) || {});
  const stop = fn => async ev => { ev.preventDefault(); ev.stopPropagation(); await fn(); };
  // v1.5.1: um cartão por equipamento (fundo alternado, no CSS); o cabeçalho com o tag fica preso no alto enquanto se rola os volumes
  // dele; os botões de lote saem do cabeçalho, para ele ficar numa linha só
  det.append(h('summary', {},
    h('span', { class: 'bar', style: `--p:${Math.round(pr * 100)}%;--c:${cor(pr)}` }),
    h('b', {}, tag), h('span', { class: 'nm' }, ` ${lst[0].equip || ''} · ${lst[0].lote}`),
    h('span', { class: 'cnt' }, nAt ? `${conferidos(lst)}/${nAt} conf.` : lst.some(divEsc) ? 'divergência' : 'fora do escopo'),
    eqInfo.dia_caminhao ? h('span', { class: 'cam' }, `🚚 ${eqInfo.dia_caminhao.split('-').reverse().join('/')}`) : null));
  det.append(h('div', { class: 'eq-acoes' },
    nAt ? h('button', { class: 'mini', onclick: stop(() => conferirTodos(lst)) }, '✓ Conferir todos') : null,
    nAt ? h('button', { class: 'mini cr-btn', 'data-crlote': tag, title: 'Marca "Crated" em todos os volumes já conferidos deste equipamento que ainda não têm', onclick: stop(() => crateTodos(lst)) }, '📦 Crated (todos)') : null,
    nAt ? h('button', { class: 'mini div-btn', title: ESC().rotulo_diverg, onclick: stop(() => loteDiverg(tag, lst)) }, '⚠ Não encontrado') : null,
    nAt ? h('button', { class: 'mini fora-btn', title: ESC().rotulo_fora, onclick: stop(() => loteFora(tag, lst)) }, '⊘ Fora do escopo')
      : h('button', { class: 'mini', onclick: stop(async () => { const f = lst.filter(foraEsc), d = lst.filter(divEsc); await marcarFora(f, ''); await marcarDiverg(d, ''); await log('lote', tag, 'Voltou ao escopo (todos)', lst.length); refrescar(); toast(`${lst.length} itens de ${tag} de volta ao escopo`); }) }, '↺ Voltar ao escopo')));
  if (sala) {  // dentro da sala: o equipamento inteiro (os volumes que estão em outras salas)
    const todos = itensDoEquip(tag); const loc = resumoLocais(todos, sala.id);
    const aqui = loc.filter(g => g.k === sala.id).reduce((a, g) => a + g.n, 0); const fora = loc.filter(g => g.k !== sala.id);
    det.append(h('div', { class: 'eq-todo', 'data-eqtodo': tag },
      `Este equipamento tem ${todos.length} volume${todos.length === 1 ? '' : 's'}: `, fora.length ? `${aqui} aqui · ${fora.map(g => `${g.n} ${g.s ? 'na' : 'em'} ${g.rot}`).join(' · ')} ` : (todos.length === 1 ? 'está aqui ' : 'todos aqui '),
      h('button', { class: 'mini', 'data-vertodos': tag, onclick: () => abrirEquip(tag) }, fora.length ? '→ ver todos' : '→ ver equipamento')));
  }
  for (const it of lst) det.append(linhaItem(it));
  return det;
}
function linhaItem(it, consulta = false) {
  const e = est(it.id); const nx = proxima(it);
  const row = h('div', { class: 'it' + (nx === 5 ? ' done' : '') + (e.fora ? ' fora' : '') + (e.diverg ? ' diverg' : '') + (consulta ? ' consulta' : ''), 'data-id': it.id });
  // CF-ID, peso e dimensões ficam ocultos; aparecem em "Detalhes" (no item, ou no botão do painel, que vale para a sala toda)
  const det = S.det || S.detIt.has(it.id);
  const troca = () => { if (S.eqSel) renderVista(); else row.replaceWith(linhaItem(it, consulta)); };
  const info = h('div', { class: 'info', onclick: () => ficha(it) },
    h('div', { class: 'l1' }, h('span', { class: 'vol' }, it.vol || '—'), diferenca(it) ? h('span', { class: 'dif', 'data-dif': it.id }, diferenca(it)) : null,
      it.crate ? h('span', { class: 'meta' }, ` · crate ${it.crate}`) : null, it.nvol ? h('span', { class: 'meta' }, ` · vol ${it.nvol}`) : null,
      !S.det ? h('button', { class: 'lnk', 'data-det': it.id, 'aria-expanded': String(det), onclick: ev => { ev.stopPropagation(); S.detIt.has(it.id) ? S.detIt.delete(it.id) : S.detIt.add(it.id); troca(); } }, det ? 'ocultar ▴' : 'Detalhes ▾') : null),
    e.fora ? h('div', { class: 'tag-fora' }, `⊘ Fora do escopo: ${e.fora}${e.fora_obs ? ' – ' + e.fora_obs : ''}`) : null,
    e.diverg ? h('div', { class: 'tag-div' }, `⚠ Divergência: ${e.diverg}${e.diverg_obs ? ' – ' + e.diverg_obs : ''}`) : null,
    e.c[4] && !e.cr && !e.fora && !e.diverg ? h('div', { class: 'tag-div aviso-cr', 'data-avisocr': it.id }, '⚠ Embarcado sem crated – marque Crated ou "não se aplica"') : null,
    det ? h('div', { class: 'meta det' }, [it.id, it.peso ? `${it.peso} kg` : null, it.dim].filter(Boolean).join(' · ')) : null,  // o CF-ID (chave interna) fica aqui
    h('div', { class: 'meta' }, [e.onde ? `📍 ${rotuloSala(salaPorId(e.onde)) || e.onde}` : (prevista(it) ? '📍 posição prevista (2016)' : it.pos_informada ? `📍 ${it.pos_fonte}` : null),
      encDe(e) ? `Encontrado: ${encDe(e)}` : null, e.estado || null, e.fotos.length ? `📷 ${e.fotos.length}` : null].filter(Boolean).join(' · ') || ' '));
  if (e.fora || e.diverg) { // fora do escopo / divergência: sem etapas, só o desfazer
    row.append(info, h('div', { class: 'etapas' }, h('button', { class: 'mini volta', onclick: async () => {
      if (e.fora) await marcarFora([it], ''); if (e.diverg) await marcarDiverg([it], ''); refrescar(); toast(`${it.tag} · ${it.vol || 'item'} de volta ao escopo`); } },
      e.diverg && !e.fora ? '↺ Foi encontrado' : '↺ Voltar ao escopo')));
    return row;
  }
  if (desmontado(it.id) || caixaDe(it.id)) {   // ciclo 22d: anda pelas peças / pela caixa – as etapas do volume não são marcadas aqui
    const cx = caixaDe(it.id);
    row.append(info, h('div', { class: 'etapas um-anda', 'data-umanda': it.id }, h('button', { class: 'mini', onclick: () => (cx ? fichaUM(cx) : ficha(it)) }, cx ? `📦 na ${cx}` : `🔧 ${desmTxt(it.id)}`)));
    return row;
  }
  const bts = h('div', { class: 'etapas' });
  ETAPAS.forEach((nm, k) => {
    const na = k === 2 && !it.elev;
    bts.append(h('button', { class: 'et' + (e.c[k] ? ' on' : '') + (na ? ' na' : ''), disabled: na || consulta, title: ROT_ETAPAS[k], 'data-k': k,
      onclick: async () => { const antes = !!est(it.id).c[0]; await toggleEtapa(it, k); troca();
        if (k === 0 && !antes && est(it.id).c[0] && c20('ficha')) ficha(it, true); } }, h('i', {}, k + 1), h('span', {}, ROT_CURTO[k])));   // ciclo 20: tocou "Conferido" → abre o detalhe
  });
  // crated: do mesmo tamanho dos botões de etapa, mas à parte (não é etapa). Vale depois de "Conferido"; cada toque: não → sim → não se aplica
  const cr = e.cr || '';
  bts.append(h('button', { class: 'et cr' + (cr === 'S' ? ' on' : cr === 'NA' ? ' nap' : ''), disabled: consulta || (!e.c[0] && !cr), 'data-cr': cr || 'N',
    title: !e.c[0] && !cr ? 'Crated: só depois de conferido' : 'Crated: cada toque troca – não → sim → não se aplica', 'aria-label': `Crated: ${cr === 'S' ? 'sim' : cr === 'NA' ? 'não se aplica' : 'não'}`,
    onclick: async () => { await setCrated(it, cr === '' ? 'S' : cr === 'S' ? 'NA' : ''); troca(); } }, h('i', {}, cr === 'S' ? '✓' : cr === 'NA' ? '–' : 'C'), h('span', {}, cr === 'NA' ? 'Crated n/a' : 'Crated')));
  row.append(info, bts);
  return row;
}
async function conferirTodos(lst) {
  podeRegistrar();
  lst = ativos(lst);
  const faltam = lst.filter(it => !est(it.id).c[0] && partesFaltam(it)); lst = lst.filter(it => !faltam.includes(it));   // v1.11.0: "conferir todos" não confere volume com parte não vista
  if (!lst.length) { toast(`${faltam.length} volume(s) com partes não vistas: confira um a um`); return; }
  for (const it of lst) { const c = [...est(it.id).c]; if (!c[0]) { c[0] = 1; const e = { ...est(it.id), c, ...(est(it.id).enc ? {} : { enc: 'S' }), ts: Date.now() }; S.estado.set(it.id, e); await DB.put('estado', e); } }
  await log('lote', lst[0].tag, 'Conferido (todos)', lst.length);
  refrescar(); toast(`${lst.length} itens conferidos${faltam.length ? ` · ${faltam.length} com partes não vistas ficaram de fora` : ''}`);
}

// ---------- ficha do item ----------
function modal(content, aoFechar) {
  const m = $('#modal'); const novo = !m.classList.contains('on');
  m.innerHTML = ''; m.append(h('div', { class: 'mbox' }, content)); m.classList.add('on'); m._aoFechar = aoFechar || null;
  m.onclick = e => { if (e.target === m) fecharModal(); };
  if (novo) empilhar('modal', fecharModalJa);
}
function fecharModalJa() {
  const m = $('#modal'); const f = m._aoFechar; m._aoFechar = null;
  m.classList.remove('on'); m.innerHTML = ''; if (f) f(); if (S.seed) refrescar();
}
function fecharModal() { if (!desempilhar('modal')) fecharModalJa(); }
// ciclo 20 – "Onde está agora": quem fica fora da lista e a ordem por distância
const foraDaTroca = x => { const m = (S.seed.salas_fora_da_troca || {})[x.id]; return m == null ? '' : String(m || 'fora da lista'); };
const naTroca = (x, busca) => { const m = c20('troca') ? foraDaTroca(x) : ''; return !m || (!!busca && !/^fora do escopo/i.test(m)); };
const centroSala = x => x.label || centroide(x.poly || [[0, 0]]);
function porDistancia(lista, ref) {
  const [rx, ry] = centroSala(ref); const d = x => { const [cx, cy] = centroSala(x); return Math.hypot(cx - rx, cy - ry); };
  return lista.map(x => [d(x), x]).sort((a, b) => a[0] - b[0]).map(p => p[1]);
}
async function ficha(it, conferiu) {   // conferiu (ciclo 20): aberta pelo toque em "Conferido"
  if (it && it.um) return fichaUM(it.id);   // ciclo 22d: peça / caixa tem ficha própria
  const e = est(it.id);
  const HF = c22('etapa') ? await horasEtapas() : null;
  const sel = (nome, ops, val) => h('select', { name: nome }, h('option', { value: '' }, '—'), ops.map(o => h('option', { value: o, selected: o === val }, o)));
  const fotosBox = h('div', { class: 'thumbs' });
  for (const fid of e.fotos) { const f = await DB.get('fotos', fid); if (f && !f.desc) fotosBox.append(thumb(f, true)); }
  // "Onde está agora": se a ficha foi aberta fora da sala de origem do item, já vem com a sala atual (a confirmar ao salvar).
  // Lista: sala atual → salas recentes → locais do move-out → todas as salas; a busca filtra por código ou nome.
  const atual = idAtual() ? salaPorId(idAtual()) : null;
  const sug = atual && atual.tipo !== 'bloco' && !origemNa(it, atual) && e.onde !== atual.id && !e.fora && !e.diverg ? atual.id : '';
  const selOnde = h('select', { name: 'onde', id: 'selOnde' });
  const montaOnde = filtro => {
    const val = selOnde.options.length ? selOnde.value : (sug || e.onde || ''); const t = (filtro || '').trim().toLowerCase();
    const passa = rot => !t || rot.toLowerCase().includes(t); const usados = new Set();
    const ops = (lista, deSala) => lista.map(x => deSala ? [x.id, rotuloSala(x)] : [x, x]).filter(([v, rot]) => (passa(rot) || v === val) && !usados.has(v) && usados.add(v))
      .map(([v, rot]) => h('option', { value: v, selected: v === val }, rot));
    const grupo = (label, o) => (o.length ? h('optgroup', { label }, o) : null);
    // ciclo 20: salas da lista do escritório (seed.salas_fora_da_troca: escritório, sanitário…) saem da lista; com texto na busca voltam,
    // menos as marcadas "fora do escopo", que não aparecem nunca. O valor já escolhido sempre fica.
    const validas = pl => salasDe(pl).filter(x => x.tipo !== 'bloco' && (x.codigo !== '?' || x.tipo !== 'sala' || x.nome) && naTroca(x, t));
    const rec = (S.meta.recentes || []).filter(id => !atual || id !== atual.id).map(salaPorId).filter(x => x && x.tipo !== 'bloco' && naTroca(x, t));
    // ciclo 20: primeiro as salas do mesmo andar da sala atual, da mais perto para a mais longe; depois as demais, por andar
    const plRef = atual && c20('troca') ? (atual.planta || S.planta) : null;
    const perto = plRef ? porDistancia(validas(plRef).filter(x => x.id !== atual.id), atual) : [];
    selOnde.innerHTML = '';
    selOnde.append(...[h('option', { value: '', selected: !val }, '— na sala de origem —'),
      grupo('Você está aqui', atual ? ops([atual], true) : []), grupo('Salas recentes', ops(rec, true)),
      grupo('Locais do move-out', ops(S.seed.locais, false)),
      plRef ? grupo(`Neste andar (${S.seed.plantas[plRef] ? S.seed.plantas[plRef].titulo || plRef : plRef}) – mais perto primeiro`, ops(perto, true)) : null,
      ...Object.keys(S.seed.plantas).filter(pl => pl !== plRef).map(pl => grupo(S.seed.plantas[pl].nome, ops(validas(pl), true)))].filter(Boolean));
    if (val && ![...selOnde.options].some(o => o.value === val)) selOnde.append(h('option', { value: val, selected: true }, val));
    selOnde.value = val;
  };
  montaOnde('');
  const form = h('form', { class: 'ficha', onsubmit: async ev => {
    ev.preventDefault(); const fd = new FormData(form);
    const foraOn = !!fd.get('foraOn'); const motivo = foraOn ? (fd.get('motivo') || '') : ''; const fobs = foraOn ? (fd.get('fora_obs') || '') : '';
    if (foraOn && !motivo) { toast('Escolha o motivo de "fora do escopo"'); return; }
    // um só campo de comentário: na divergência ele é obrigatório e vale também como o comentário da divergência
    const divOn = !!fd.get('divOn'); const dmot = divOn ? (fd.get('dmotivo') || '') : ''; const dobs = divOn ? (fd.get('com') || '').trim() : '';
    if (divOn && (!dmot || !dobs || !(est(it.id).fotos || []).length)) { alert('Divergência exige motivo, comentário e pelo menos uma foto.'); return; }
    const patch = { estado: fd.get('estado') || '', onde: fd.get('onde') || '', com: fd.get('com') || '' };
    const ch = Object.keys(patch).filter(k => patch[k] !== (e[k] || ''));
    const nPartes = partesM(it) ? +fd.get('partes_n') || 0 : 0;
    if (partesM(it) && nPartes !== (+e.partes_n || 0)) { patch.partes_n = nPartes; ch.push('partes_n'); }
    if (ch.length || patch.c) await setEstado(it.id, patch, ch.join(',') || 'Conferido', ch.map(k => patch[k]).join(' | '));
    if (motivo !== (e.fora || '') || fobs !== (e.fora_obs || '')) await marcarFora([it], motivo, fobs);
    if (dmot !== (e.diverg || '') || dobs !== (e.diverg_obs || '')) await marcarDiverg([it], dmot, dobs);
    fecharModal(); toast(dmot && !e.diverg ? 'Divergência registrada' : motivo && !e.fora ? 'Item marcado fora do escopo' : (!motivo && e.fora) || (!dmot && e.diverg) ? 'Item de volta ao escopo' : 'Salvo');
  } },
    h('h2', {}, `${it.tag}${it.equip ? ' · ' + it.equip : ''}`),
    h('p', { class: 'vol-ficha', id: 'fichaVol' }, it.vol || '—', diferenca(it) ? h('span', { class: 'dif' }, diferenca(it)) : null),
    h('p', { class: 'sub', id: 'fichaSub' }, `${it.crate ? 'crate ' + it.crate + ' · ' : ''}origem ${it.sala}${it.peso ? ' · ' + it.peso + ' kg' : ''}${it.dim ? ' · ' + it.dim : ''} · ${it.id}`),
    it.pos_fonte ? (it.pos_informada
      ? h('p', { class: 'aviso-pos', id: 'avisoPos' }, `📍 ${it.pos_fonte}. Este item ainda não foi conferido: confirme na vistoria (toque em "Conferido") ou informe onde está.`)
      : prevista(it)
      ? h('p', { class: 'aviso-pos', id: 'avisoPos' }, '⚠ Posição prevista (layout 2016): nenhuma marcação de campo confirma onde este item está. Se achar em outro lugar, informe em "Onde está agora"; se não estiver no site, marque abaixo.')
      : h('p', { class: 'sub', id: 'avisoPos' }, `📍 Posição na planta: ${it.pos_fonte}`)) : null,
    h('div', { class: 'grid' },
      // ciclo 20: some a pergunta "Encontrado"; "Conferido" é o encontrado. Um "Não"/"Parcial" de versão antiga continua aparecendo como estava.
      h('div', { class: 'fl full', id: 'fichaConf', 'data-conf': est(it.id).c[0] ? '1' : '0' }, est(it.id).c[0]
        ? h('b', { class: 'ok-conf' }, `✓ Conferido – encontrado${e.enc && e.enc !== 'S' ? ` (registro antigo: ${{ N: 'Não', P: 'Parcial' }[e.enc] || e.enc})` : ''}`, conferiu ? h('span', { class: 'sub' }, ' · volume, fotos e observação abaixo (opcional)') : null)
        : h('span', { class: 'sub' }, 'Ainda não conferido – toque em "Conferido" no item para registrar que ele foi encontrado.')),
      h('label', {}, 'Estado', sel('estado', S.seed.estados, e.estado)),
      partesM(it) ? h('label', { id: 'campoPartes' }, 'Partes vistas', h('span', { class: 'partes-l' }, h('select', { name: 'partes_n', id: 'fichaPartes' }, Array.from({ length: partesM(it) + 1 }, (_, n) => h('option', { value: n, selected: n === partesN(it) }, String(n)))), ` de ${partesM(it)}`)) : null,
      h('div', { class: 'fl full', id: 'campoOnde' }, 'Onde está agora',
        sug ? h('div', { class: 'aviso-onde', id: 'avisoOnde' }, h('b', {}, `Você está em ${rotuloSala(atual)} – confirmar?`), ' Ao salvar, o item fica registrado nesta sala. ',
          h('button', { type: 'button', class: 'mini', id: 'btnOndeOrigem', onclick: ev => { selOnde.value = ''; ev.target.closest('.aviso-onde').remove(); } }, 'Não: está na sala de origem')) : null,
        h('input', { type: 'search', id: 'buscaOnde', placeholder: 'Buscar sala (código ou nome)…', autocomplete: 'off', oninput: ev => montaOnde(ev.target.value) }), selOnde),
      h('label', { class: 'full', id: 'campoCom' }, 'Comentário', h('textarea', { name: 'com', id: 'fichaCom', rows: 3, placeholder: e.diverg ? `onde procurou, quem confirmou… (${DITAR})` : DITAR }, e.com || e.diverg_obs || ''))),
    h('fieldset', { class: 'escopo' + (e.fora ? ' on' : ''), id: 'escopo' },
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', name: 'foraOn', id: 'foraOn', checked: !!e.fora,
        onchange: ev => ev.target.closest('fieldset').classList.toggle('on', ev.target.checked) }), h('b', {}, '⊘ ' + ESC().rotulo_fora)),
      h('div', { class: 'grid escopo-det' },
        h('label', {}, 'Motivo', h('select', { name: 'motivo' }, h('option', { value: '' }, '—'), ESC().motivos_fora.map(m => h('option', { value: m, selected: m === e.fora }, m)))),
        h('label', {}, 'Documento / detalhe', h('input', { name: 'fora_obs', value: e.fora_obs || '', placeholder: 'ex.: retirado no lote 1 (NF 123)' }))),
      h('p', { class: 'sub' }, 'Só com motivo documentado. O item sai da planta e das pendências, mas fica na Lista, no histórico e no pacote do dia. Para desfazer, desmarque.')),
    h('fieldset', { class: 'escopo diverg' + (e.diverg ? ' on' : ''), id: 'divergencia' },
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', name: 'divOn', id: 'divOn', checked: !!e.diverg,
        onchange: ev => ev.target.closest('fieldset').classList.toggle('on', ev.target.checked) }), h('b', {}, '⚠ ' + ESC().rotulo_diverg + ' (divergência)')),
      h('div', { class: 'grid escopo-det' },
        h('label', {}, 'Motivo', h('select', { name: 'dmotivo', id: 'divMotivo' }, h('option', { value: '' }, '—'), ESC().motivos_diverg.map(m => h('option', { value: m, selected: m === e.diverg }, m))))),
      h('p', { class: 'sub' }, 'Exige o comentário (campo "Comentário" acima: onde procurou, quem confirmou) e pelo menos uma foto (abaixo). Conta como divergência no Resumo, no dashboard e na coluna Obs. da planilha.')),
    c22('etapa') ? h('p', { class: 'sub', id: 'fichaEtapas' }, 'Etapas: ', etapasTxt(it, HF)) : null,
    c22('unid') ? secUnidades(it, () => ficha(it)) : null,
    h('div', { class: 'fotos' }, h('b', {}, 'Fotos'), fotosBox,
      h('label', { class: 'btn' }, c20('galeria') ? '📷 Câmera' : '📷 Tirar / escolher foto', h('input', { type: 'file', accept: 'image/*', capture: 'environment', multiple: true, hidden: true, name: 'foto',
        onchange: async ev => { for (const f of ev.target.files) { const fo = await addFoto(f, it); fotosBox.append(thumb(fo, true)); } ev.target.value = ''; } })),
      c20('galeria') ? btnGaleria('inFotoItemGal', async (f, gx) => { const fo = await addFoto(f, it, null, gx); fotosBox.append(thumb(fo, true)); }) : null,
      h('button', { type: 'button', id: 'btnRecItem', title: 'Foto que chegou de outra pessoa', onclick: () => telaRecebidas({ tipo: 'item', it }) }, '📥 Foto recebida'), ...(it.tag && eqDe(it.tag) ? plaquetaNaFicha(it) : [])),
    h('div', { class: 'acts' }, h('button', { type: 'button', onclick: fecharModal }, 'Cancelar'), h('button', { type: 'submit', class: 'primary' }, 'Salvar')));
  modal(form);
}
// miniatura de foto de item; apagar = true: com o botão "Apagar" (galeria da ficha)
function thumb(f, apagar) { const u = URL.createObjectURL(f.blob); const fg = h('figure', { 'data-foto': f.id }, h('img', { src: u, alt: f.nome }), h('figcaption', {}, f.id), f.recebida ? h('div', { class: 'reg-rec', 'data-rec': f.id }, `📥 recebida${f.de ? ' de ' + f.de : ''}`) : null); if (apagar) fg.append(acoesFoto(f.id, () => fg.remove())); return fg; }
// Safari (iPad): versões que não aceitam a opção de orientação, ou não leem arquivo com createImageBitmap, usam um <img>
async function bitmapDe(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* tenta sem a opção */ }
    try { return await createImageBitmap(file); } catch { /* tenta pelo <img> */ }
  }
  const u = URL.createObjectURL(file);
  try { const im = new Image(); im.src = u; await im.decode(); return im; } finally { setTimeout(() => URL.revokeObjectURL(u), 5000); }
}
export async function comprimir(file, max = 1600, q = 0.75) {
  const bmp = await bitmapDe(file); const bw = bmp.naturalWidth || bmp.width, bh = bmp.naturalHeight || bmp.height;
  const k = Math.min(1, max / Math.max(bw, bh));
  const w = Math.round(bw * k), hh = Math.round(bh * k);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = hh;
  cv.getContext('2d').drawImage(bmp, 0, 0, w, hh);
  const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', q));
  return { blob, w, h: hh };
}
// ciclo 20 (v1.13.0) – foto escolhida da GALERIA (não tirada pela câmera agora): leva a hora da foto – EXIF DateTimeOriginal; sem EXIF, a data do
// arquivo, com aviso – e a marca "galeria" no pacote. No PC é foto do app como as outras. A cópia é regravada pelo app (sem GPS), como sempre.
async function extraGaleria(file) {
  if (!c20('galeria')) return {};
  let t = 0; try { t = dataExif(await file.arrayBuffer()); } catch { t = 0; }
  const lm = +file.lastModified || 0, ts = t || (lm && lm <= Date.now() + 864e5 ? lm : Date.now());
  // o seletor do aparelho também oferece a câmera: foto tirada agora (hora a menos de 2 min) é foto nova, do app – sem a marca "galeria"
  if (Math.abs(Date.now() - ts) < 120000) return {};
  if (!t) toast(`Foto da galeria sem a data original (EXIF): vale a data do arquivo, ${fmtD(ts)}`);
  return { origem: 'galeria', galeria: 1, ts, ts_anexo: Date.now(), ts_fonte: t ? 'exif' : lm ? 'arquivo' : 'anexo' };
}
const btnGaleria = (id, aoEscolher, multiplo = true) => h('label', { class: 'btn mini galeria', title: 'Escolher uma foto já tirada (galeria do aparelho)' }, '🖼 Galeria',
  h('input', { type: 'file', accept: 'image/*', multiple: multiplo, hidden: true, id, onchange: async ev => { const fs = [...ev.target.files]; ev.target.value = ''; for (const f of fs) await aoEscolher(f, await extraGaleria(f)); } }));
async function addFoto(file, it, salaOverride, extra) {
  podeRegistrar();
  // ciclo 21a: presença não leva foto (regra de dados pessoais: nunca documento) – nem o Entrou / Saiu antigo
  const rd = extra && extra.diario ? diReg()[extra.diario] : null;
  if ((extra && extra.pres) || (rd && (rd.k === 'pres' || (rd.k === 'fato' && (rd.tipo === 'entrou' || rd.tipo === 'saiu')))) || /^pres-/.test(String((extra && extra.diario) || ''))) {
    toast('Presença não leva foto (dados pessoais)'); const x = new Error('presença não aceita foto'); x.presenca = true; throw x; }
  if (/^eq117-/.test(String((extra && extra.diario) || '')) && !regL117(extra.diario.slice(6))) await setL117(extra.diario.slice(6), {}, 'ficha L117', '');   // ciclo 22l: a foto precisa do registro do equipamento
  const seq = (S.meta.ftSeq || 0) + 1; S.meta.ftSeq = seq; await DB.put('meta', seq, 'ftSeq');
  const { blob, w, h: hh } = await comprimir(file);
  const o = it && est(it.id).onde; const so = o && salaPorId(o);
  const sala = salaOverride || (it ? (so ? (so.codigo !== '?' ? so.codigo : so.id) : (o || it.sala)) : 'GERAL');
  const id = `FT-${String(seq).padStart(4, '0')}`;
  const deSala = it && String(it.id).startsWith('SALA:');
  const nome = nomeArq(extra && extra.diario ? `${hoje()}_DIARIO_${id}.jpg` : extra && extra.prep ? `${hoje()}_PREP_${slug(extra.prep)}_${id}.jpg` : extra && extra.plaqueta ? `${hoje()}_${slug(sala)}_PLAQUETA_${slug(extra.tag)}_${id}.jpg` : deSala ? `${hoje()}_${slug(sala)}_SALA_${id}.jpg` : `${hoje()}_${slug(sala)}_${it ? it.id : 'SEMITEM'}_${it ? slug(it.tag) : 'GERAL'}_${id}.jpg`);
  const f = { id, item: it ? it.id : null, sala, nome, blob, w, h: hh, ts: Date.now(), exportado: 0, orig: file.name || '', ...(extra || {}) };
  await DB.put('fotos', f);
  if (f.reg) { const { blob: _b, ...m } = f; if (!S.fotosSala.has(f.sala_id)) S.fotosSala.set(f.sala_id, []); S.fotosSala.get(f.sala_id).push(m); }
  if (f.recebida) {
    // v1.8.0 – foto recebida de terceiros: entra na lista de fotos do item / da sala, mas o evento é de um tipo à parte ("recebida"), que não
    // conta como ação na sala (não abre nem estica janela) nem como atividade do dia. O estado do item não ganha data nova.
    if (it) { const e = { ...est(it.id) }; e.fotos = [...e.fotos, id]; S.estado.set(it.id, e); await DB.put('estado', e); }
    await log('recebida', it ? it.id : null, 'foto recebida', id, { sala, de: f.de || '', ...(f.prep ? { prep: f.prep } : {}) });
  } else if (it) { const e = est(it.id); await setEstado(it.id, { fotos: [...e.fotos, id] }, 'foto', id);
    if (!deSala && it.tag && !(extra && (extra.prep || extra.plaqueta))) fazParte(it.tag, { fotos: [{ id, vol: it.id, nome: f.nome }], op: 'foto' });   // ciclo 22g (item 1c): a foto fica no volume
    if (!deSala && it.tag && !f.galeria) ofereceLocal(it); }   // ciclo 22l (item C)
  else if (f.diario) await log('diario', f.diario, 'foto', id, { k: 'fato' });   // v1.10.0 – foto de um fato do Diário: não é ação em sala nenhuma
  else if (f.plaqueta) {   // v1.9.0 – foto da plaqueta: é do equipamento (tag), não de um volume nem da sala
    if (!S.fotosPlaq.has(f.tag)) S.fotosPlaq.set(f.tag, []); S.fotosPlaq.get(f.tag).push(id);
    await log('foto', null, 'foto da plaqueta', id, { sala, tag: f.tag, ...(f.vol ? { vol: f.vol } : {}) });
  } else await log('foto', null, 'foto', id, { sala });
  return f;
}

// ---------- v1.8.0 – fotos recebidas de terceiros (WhatsApp, e-mail): escolhidas da galeria do aparelho ----------
// Regra: a foto recebida NUNCA prova presença na sala. Entra marcada "recebida", com "de quem" (opcional) e a data original da foto quando
// o arquivo traz (EXIF); senão vale a data em que foi anexada, dita como tal. A sala ou o item é o que se escolhe ao anexar – não se usa QR
// nem horário para localizar. Sigilo: a foto é regravada pelo app (a mesma redução das outras), e a cópia regravada não leva GPS nem nenhum
// outro dado do arquivo original. A mesma foto (mesmo conteúdo) não entra duas vezes.
export function dataExif(buf) {   // data original (EXIF DateTimeOriginal; na falta, DateTime) em ms, hora local; 0 se o arquivo não traz
  try {
    const v = new DataView(buf); if (v.byteLength < 12 || v.getUint16(0) !== 0xFFD8) return 0;
    let p = 2;
    while (p + 4 <= v.byteLength) {
      const m = v.getUint16(p), tam = v.getUint16(p + 2);
      if (m === 0xFFE1 && v.getUint32(p + 4) === 0x45786966) {   // APP1 "Exif"
        const t0 = p + 10, le = v.getUint16(t0) === 0x4949, u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le);
        const txt = o => { let s = ''; for (let i = 0; i < 19; i++) s += String.fromCharCode(v.getUint8(o + i)); return s; };
        const ifd = (o, tags) => { const n = u16(o), out = {}; for (let i = 0; i < n; i++) { const e = o + 2 + i * 12, t = u16(e); if (tags.includes(t)) out[t] = t === 0x8769 ? t0 + u32(e + 8) : t0 + u32(e + 8); } return out; };
        const i0 = ifd(t0 + u32(t0 + 4), [0x8769, 0x0132]); const ex = i0[0x8769] ? ifd(i0[0x8769], [0x9003, 0x9004]) : {};
        const onde = ex[0x9003] || ex[0x9004] || i0[0x0132]; if (!onde) return 0;
        const r = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(txt(onde)); if (!r) return 0;
        const d = new Date(+r[1], +r[2] - 1, +r[3], +r[4], +r[5], +r[6]).getTime(); return d > 0 && d <= Date.now() + 864e5 ? d : 0;
      }
      if ((m & 0xFF00) !== 0xFF00 || m === 0xFFDA) break;
      p += 2 + tam;
    }
  } catch { }
  return 0;
}
async function hashDe(buf) {   // identidade do conteúdo do arquivo recebido (para não entrar duas vezes)
  if (window.crypto && crypto.subtle) { const d = await crypto.subtle.digest('SHA-1', buf); return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join(''); }
  const b = new Uint8Array(buf); let h1 = 0x811c9dc5, h2 = 0x1b873593; for (let i = 0; i < b.length; i++) { h1 = Math.imul(h1 ^ b[i], 16777619); h2 = Math.imul(h2 + b[i], 0x85ebca6b) ^ (h2 >>> 13); }
  return `x${b.length}-${(h1 >>> 0).toString(16)}${(h2 >>> 0).toString(16)}`;
}
// alvo: { tipo: 'sala', s } | { tipo: 'item', it } | { tipo: 'prep', b }. Devolve { novas: [fotos], repetidas: n, erros: n }
async function anexarRecebidas(files, alvo, de) {
  podeRegistrar();
  const r = { novas: [], repetidas: 0, erros: 0 }; const ja = new Set((await DB.all('fotos')).filter(f => f.hash && !f.desc).map(f => f.hash));
  for (const file of files) {
    try {
      const buf = await file.arrayBuffer(), hash = await hashDe(buf);
      if (ja.has(hash)) { r.repetidas++; continue; }
      const extra = { origem: 'recebida', recebida: 1, de: (de || '').trim(), ts_orig: dataExif(buf), hash };
      let fo;
      if (alvo.tipo === 'sala') { const o = oficialDe(alvo.s);
        fo = await addFoto(file, { id: 'SALA:' + o.id, tag: 'SALA' }, o.codigo && o.codigo !== '?' ? o.codigo : o.id, { sala_id: o.id, planta: o.planta || alvo.s.planta || S.planta, com: '', equip: '', ponto: null, reg: 1, ...extra }); }
      else if (alvo.tipo === 'item') fo = await addFoto(file, alvo.it, null, extra);
      else { fo = await addFoto(file, null, 'PREP', { prep: alvo.b.id, ...extra }); await setPrep(alvo.b, { fotos: [...prepFotos(S.meta.prep[alvo.b.id]), fo.id] }, 'foto recebida', fo.id); }
      ja.add(hash); r.novas.push(fo);
    } catch (x) { if (x && x.inativo) throw x; r.erros++; }
  }
  window.__RECEBIDAS__ = { novas: r.novas.map(f => f.id), repetidas: r.repetidas, erros: r.erros };
  return r;
}
const rotuloRecebida = f => `recebida${f.de ? ' de ' + f.de : ''} · ${f.ts_orig ? 'foto de ' + fmtD(f.ts_orig) : 'anexada em ' + fmtD(f.ts) + ' (o arquivo não traz a data original)'}`;
// janela "Anexar fotos recebidas": destino (se não veio escolhido), de quem, e as fotos da galeria (várias de uma vez)
function telaRecebidas(alvo) {
  const fixo = !!alvo; let tipo = alvo ? alvo.tipo : 'sala';
  const salas = todasSalas().filter(s => s.tipo !== 'bloco' && s.tipo !== 'marca'), preps = prepItens();
  const rotS = s => { const c = codSala(s), r = rotuloSala(s) || ''; return `${r.startsWith(c) ? r : c + (r ? ' · ' + r : '')} [${s.planta || ''}]`; }, rotI = i => `${i.id} · ${i.tag} · ${i.vol || ''}`;
  const lista = h('datalist', { id: 'recLista' }), busca = h('input', { type: 'search', id: 'recDestino', list: 'recLista', placeholder: 'digite o código ou o nome…', autocomplete: 'off' });
  const monta = () => { lista.innerHTML = ''; const ops = tipo === 'sala' ? salas.map(rotS) : tipo === 'item' ? S.itens.map(rotI) : preps.map(b => b.nome); for (const o of ops) lista.append(h('option', { value: o })); busca.value = ''; };
  const acha = () => { const v = busca.value.trim(); if (!v) return null;
    if (tipo === 'sala') { const s = salas.find(x => rotS(x) === v) || salas.find(x => codSala(x).toLowerCase() === v.toLowerCase()); return s ? { tipo, s } : null; }
    if (tipo === 'item') { const it = S.itens.find(x => rotI(x) === v) || S.itens.find(x => String(x.id).toLowerCase() === v.toLowerCase()); return it ? { tipo, it } : null; }
    const b = preps.find(x => x.nome === v); return b ? { tipo, b } : null; };
  const de = h('input', { type: 'text', id: 'recDe', maxlength: 60, placeholder: 'de quem (opcional) – ex.: João, fornecedor', value: S.recDe || '' });
  const res = h('p', { class: 'sub', id: 'recRes' }, 'Nenhuma foto anexada ainda.');
  const onde = fixo ? h('p', { id: 'recAlvo' }, h('b', {}, 'Destino: '), alvo.tipo === 'sala' ? rotS(alvo.s) : alvo.tipo === 'item' ? rotI(alvo.it) : alvo.b.nome)
    : h('div', { class: 'grid' },
      h('label', {}, 'Anexar a', h('select', { id: 'recTipo', onchange: ev => { tipo = ev.target.value; monta(); } }, h('option', { value: 'sala' }, 'uma sala'), h('option', { value: 'item' }, 'um item (volume)'), h('option', { value: 'prep' }, 'Preparação do site'))),
      h('label', { class: 'full' }, 'Qual', busca, lista));
  const arq = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, id: 'inRecebidas', onchange: async ev => {
    const fs = [...ev.target.files]; ev.target.value = ''; if (!fs.length) return;
    const dst = fixo ? alvo : acha(); if (!dst) { toast('Escolha o destino na lista antes de anexar'); return; }
    S.recDe = de.value; res.textContent = `Anexando ${fs.length} foto(s)…`;
    const r = await anexarRecebidas(fs, dst, de.value);
    res.textContent = `${r.novas.length} foto(s) anexada(s) como "recebida"${de.value.trim() ? ' de ' + de.value.trim() : ''}` + (r.repetidas ? ` · ${r.repetidas} repetida(s) – já estava(m) no aparelho, não entrou de novo` : '') + (r.erros ? ` · ${r.erros} arquivo(s) que não é(são) imagem` : '')
      + (r.novas.length ? ` · ${r.novas.filter(f => f.ts_orig).length} com a data original` : '');
    render(); if (S.painel) renderPainel(); } });
  if (!fixo) monta();
  modal(h('div', { class: 'ficha', id: 'telaRecebidas' }, h('h2', {}, '📥 Anexar fotos recebidas'),
    h('p', { class: 'sub' }, 'Para fotos que chegaram de outra pessoa (WhatsApp, e-mail). Ficam marcadas como "recebida": não contam como foto tirada na sala nem abrem janela de inspeção. A localização do arquivo original (GPS) não é guardada.'),
    onde, h('div', { class: 'grid' }, h('label', { class: 'full' }, 'De quem', de)),
    h('label', { class: 'btn primary big', id: 'btnRecEscolher' }, '🖼 Escolher fotos da galeria', arq), res,
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnRecFechar', onclick: fecharModal }, 'Fechar'))));
}

// ---------- item novo ----------
function novoItem(sl) {
  const pl = sl.planta || S.planta;
  const nivel = pl === 'SL' ? 'L2' : (pl || '?');
  const form = h('form', { class: 'ficha', onsubmit: async ev => {
    ev.preventDefault(); const fd = new FormData(form);
    if (!fd.get('vol')) { toast('Descreva o item'); return; }
    const seq = (S.meta.novoSeq || 0) + 1; S.meta.novoSeq = seq; await DB.put('meta', seq, 'novoSeq');
    const id = `NOVO-${hoje()}-${String(seq).padStart(2, '0')}`;
    const tag = fd.get('tag') || 'NOVO';
    const eq = S.seed.equips.find(e => e.tag === tag);
    const it = { id, lote: eq ? eq.lote : '?', tag, equip: eq ? eq.nome : 'Não previsto', vol: fd.get('vol'), nvol: null, crate: null,
                 peso: null, dim: fd.get('dim') || null, nivel, sala: pl === 'SL' ? 'SALA LIMPA' : (sl.codigo !== '?' ? sl.codigo : sl.id),
                 rota: null, elev: nivel === 'L1' || nivel === 'L2' ? 1 : 0, novo: 1, planta_novo: pl };
    if (pl === 'SL') { if (sl.tipo === 'area') it.area = sl.id; else if (sl.tipo === 'marca') it.sub = sl.id; }
    else it.local = sl.id;
    await DB.put('novos', it); S.itens.push(it); S.byId.set(id, it);
    await setEstado(id, { enc: 'S', c: [1, 0, 0, 0, 0], com: fd.get('com') || '' }, 'novo', it.vol);
    const files = form.querySelector('input[type=file]').files;
    for (const f of files) await addFoto(f, it);
    fecharModal(); toast(`${id} criado`);
  } },
    h('h2', {}, `Item não previsto · ${rotuloSala(sl)}`),
    h('div', { class: 'grid' },
      h('label', {}, 'Equipamento (se souber)', h('select', { name: 'tag' }, h('option', { value: '' }, '— não sei —'), S.seed.equips.map(e => h('option', { value: e.tag }, `${e.tag} · ${e.nome}`)))),
      h('label', {}, 'Descrição do volume', h('input', { name: 'vol', placeholder: 'ex.: caixa de madeira sem identificação' })),
      h('label', {}, 'Dimensões / peso aprox.', h('input', { name: 'dim' })),
      h('label', { class: 'full' }, 'Comentário', h('textarea', { name: 'com', rows: 2, placeholder: DITAR })),
      h('label', { class: 'btn full' }, '📷 Foto', h('input', { type: 'file', accept: 'image/*', capture: 'environment', multiple: true }))),
    h('div', { class: 'acts' }, h('button', { type: 'button', onclick: fecharModal }, 'Cancelar'), h('button', { type: 'submit', class: 'primary' }, 'Criar item')));
  modal(form);
}

// ---------- lista / busca ----------
function telaLista() {
  const box = h('div', { class: 'lista' });
  const q = h('input', { type: 'search', placeholder: 'Buscar CF-ID, tag, equipamento, volume…', value: S.q || '', id: 'busca' });
  const chips = h('div', { class: 'chips' });
  const salaSel = h('select', { id: 'fsala' }, h('option', { value: '' }, 'Todas as salas'), S.seed.salas.map(s => h('option', { value: s.id, selected: S.fs === s.id }, s.id)));
  const res = h('div', { class: 'res' });
  const go = () => {
    S.q = q.value; S.fs = salaSel.value; res.innerHTML = '';
    const t = S.q.trim().toLowerCase();
    const passa = i => S.fe == null ? true : S.fe === 'fora' ? foraEsc(i) : S.fe === 'div' ? divEsc(i) : S.fe === 'prev' ? prevista(i) && ativos([i]).length : S.fe === 'crp' ? crPend(i) : ativos([i]).length && proxima(i) === S.fe;
    let l = S.itens.filter(i => (!S.fs || i.sala === S.fs) && passa(i) &&
      (!t || [i.id, i.tag, i.equip, i.vol, i.lote].some(v => String(v || '').toLowerCase().includes(t)) || snCasa(i.tag, t)));   // v1.9.0: a busca aceita o nº de série do equipamento
    res.append(h('div', { class: 'sub', id: 'nres' }, `${l.length} itens`));
    for (const b of agrupar(grupoPorEquip(l.slice(0, 400)), x => x[0])) res.append(b.g ? blocoGrupo(b.g, b.xs, (t, v) => blocoEquip(t, v)) : blocoEquip(b.x[0], b.x[1]));
    if (S._rol) { $('#main').scrollTop = S._rol; S._rol = 0; }
  };
  const nFora = S.itens.filter(foraEsc).length, nDiv = S.itens.filter(divEsc).length, nPrev = ativos(S.itens).filter(prevista).length;
  [['Todas', null], ...PROX.map((p, k) => [p, k]), [`⚠ Divergências (${nDiv})`, 'div'], [`⊘ Fora do escopo (${nFora})`, 'fora'], [`Posição prevista 2016 (${nPrev})`, 'prev'], [`📦 Crating pendente (${S.itens.filter(crPend).length})`, 'crp']]
    .forEach(([nm, k]) => chips.append(h('button', { class: 'chip' + (S.fe === k ? ' on' : ''), 'data-fe': k ?? 'todas', onclick: () => { S.fe = k; render(); } }, nm)));
  q.oninput = go; salaSel.onchange = go;
  box.append(h('div', { class: 'filtros' }, q, salaSel), chips, res); setTimeout(go);
  return box;
}

// ---------- equipamentos (ciclo 7): o equipamento inteiro, em qualquer sala ----------
function situacaoEquip(its) {
  const at = ativos(its); const nd = its.filter(divEsc).length;
  if (!at.length) return nd ? 'Com divergência' : 'Fora do escopo';
  if (at.every(i => proxima(i) === 5)) return 'Embarcado';   // só com TODOS os volumes ativos embarcados (regra de saída)
  if (at.some(i => proxima(i) > 1)) return 'Em movimento';
  if (at.every(i => est(i.id).c[0])) return 'Conferido';
  return at.some(i => est(i.id).c[0]) ? 'Conferência parcial' : 'A conferir';
}
// v1.8.0 – regra de saída: "Parcial, 13 de 14" enquanto falta volume ativo embarcar; '' se ninguém embarcou ou se todos embarcaram
function saidaParcial(its) { const at = ativos(its), n = at.filter(i => est(i.id).c[4]).length; return n && n < at.length ? `Parcial, ${n} de ${at.length} embarcados` : ''; }
function barraEtapas(its) {  // 5 etapas: fração dos volumes ativos com a etapa feita ("Movimentação vertical" só conta para quem a tem – it.elev)
  const at = ativos(its);
  return h('span', { class: 'etbar' }, ROT_ETAPAS.map((nm, k) => {
    const ap = at.filter(i => k !== 2 || i.elev); const ok = ap.filter(i => est(i.id).c[k]).length; const p = ap.length ? ok / ap.length : 0;
    return h('i', { title: `${nm}: ${ok}/${ap.length}`, class: ap.length ? '' : 'na', style: `--p:${Math.round(p * 100)}%;--c:${cor(p)}` }, k + 1);
  }));
}
function listaEquips() {
  const m = new Map(S.seed.equips.map(e => [e.tag, { ...e, its: [] }]));
  for (const it of S.itens) { if (!m.has(it.tag)) m.set(it.tag, { tag: it.tag, lote: it.lote, nome: it.equip, porte: '', its: [] }); m.get(it.tag).its.push(it); }
  return [...m.values()].filter(e => e.its.length).map(e => ({ ...e, loc: resumoLocais(e.its), sit: situacaoEquip(e.its), nd: e.its.filter(divEsc).length }));
}
function telaEquip() {
  const f = S.fq; const eqs = listaEquips();
  const box = h('div', { class: 'lista equips' });
  const uniq = l => [...new Set(l.filter(Boolean))].sort();
  const sel = (id, k, rot, ops) => h('select', { id, onchange: ev => { f[k] = ev.target.value; go(); } }, h('option', { value: '' }, rot), ops.map(o => h('option', { value: o, selected: f[k] === o }, o)));
  const q = h('input', { type: 'search', id: 'buscaEquip', placeholder: 'Buscar tag, equipamento ou nº de série…', value: f.q || '', oninput: ev => { f.q = ev.target.value; go(); } });
  const res = h('div', { class: 'res', id: 'resEquip' });
  const go = () => {
    res.innerHTML = ''; const t = (f.q || '').trim().toLowerCase();
    const l = eqs.filter(e => (!t || [e.tag, e.nome, e.lote].some(v => String(v || '').toLowerCase().includes(t)) || snCasa(e.tag, t)) && (!f.lote || e.lote === f.lote) && (!f.porte || e.porte === f.porte)
      && (!f.sn || SN_TXT[snVerif(e.tag)] === f.sn)
      && (!f.sit || e.sit === f.sit || (f.sit === 'Com divergência' && e.nd)) && (!f.sala || e.loc.some(g => g.rot === f.sala)) && (!f.grupo || ((grupoPorId(f.grupo) || {}).tags || []).includes(e.tag)))
      .sort((a, b) => String(a.lote + a.tag).localeCompare(String(b.lote + b.tag)));
    res.append(h('div', { class: 'sub', id: 'nEquip' }, `${l.length} equipamento${l.length === 1 ? '' : 's'}${nGruposTxt(l.map(e => e.tag))}`));
    const linhaEq = e => {
      const at = ativos(e.its);
      return h('button', { class: 'eqrow', 'data-eq': e.tag, onclick: () => abrirEquip(e.tag) },
        h('span', { class: 'eq-id' }, h('b', {}, e.tag), h('span', { class: 'nm' }, ` ${e.nome || ''}`), h('small', {}, `${e.lote || ''}${e.porte ? ' · ' + e.porte : ''}`)),
        h('span', { class: 'eq-n' }, h('b', {}, `${conferidos(e.its)}/${at.length}`), h('small', {}, `conf. · ${e.its.length} vol.`)),
        barraEtapas(e.its),
        saidaParcial(e.its) ? h('span', { class: 'tag-parcial', 'data-parcial': e.tag }, saidaParcial(e.its)) : null,
        e.nd ? h('span', { class: 'tag-div' }, `⚠ ${e.nd}`) : null,
        snVerif(e.tag) ? h('span', { class: 'eq-sn', 'data-eqsn': e.tag }, h('small', {}, `S/N ${(eqDe(e.tag) || {}).sn_doc || 'não consta nos documentos'}`), h('span', { class: 'snv ' + snVerif(e.tag) }, snTxt(e.tag))) : null,
        ((eqDe(e.tag) || {}).cod_vend || []).length ? h('span', { class: 'eq-cv', 'data-codvend': e.tag }, h('small', {}, `cód. vendedor ${eqDe(e.tag).cod_vend.join(', ')}`)) : null,   // v1.16.1: etiqueta do vendedor
        h('span', { class: 'eq-salas' }, e.loc.map(g => h('span', { class: 'chipsala' }, `${g.rot}${e.loc.length > 1 ? ' ×' + g.n : ''}`))));
    };
    const ab = S.grAb || (S.grAb = new Set());   // ciclo 22l: uma linha por grupo; o toque abre os equipamentos dele que passam no filtro
    for (const b of agrupar(l, e => e.tag)) {
      if (!b.g) { res.append(linhaEq(b.x)); continue; }
      const pares = b.xs.map(e => [e.tag, e.its]), c = contaGrupo(pares), on = ab.has(b.g.id);
      res.append(h('button', { class: 'eqrow eq-grupo', 'data-grupoeq': b.g.id, 'aria-expanded': String(on), onclick: () => { on ? ab.delete(b.g.id) : ab.add(b.g.id); go(); } }, h('span', { class: 'eq-id' }, h('b', {}, grupoTxt(b.g, c)), h('small', {}, grupoEtTxt(c))), h('span', {}, on ? '▴' : '▾')));
      if (on) res.append(h('div', { class: 'eq-grupo-l', 'data-grupol': b.g.id }, btnVarios(() => ({ titulo: `Grupo ${b.g.nome}`, pares }), 'grupo:' + b.g.id), ...b.xs.map(linhaEq)));
    }
  };
  box.append(h('div', { class: 'filtros' }, q), h('div', { class: 'filtros sel' },
    sel('feLote', 'lote', 'Todos os lotes', uniq(eqs.map(e => e.lote))), sel('feSala', 'sala', 'Todas as salas', uniq(eqs.flatMap(e => e.loc.map(g => g.rot)))),
    sel('fePorte', 'porte', 'Todos os portes', uniq(eqs.map(e => e.porte))),
    sel('feSit', 'sit', 'Todas as situações', ['A conferir', 'Conferência parcial', 'Conferido', 'Em movimento', 'Embarcado', 'Com divergência', 'Fora do escopo']),
    snTem() ? sel('feSN', 'sn', 'S/N: todos', Object.values(SN_TXT)) : null, selGrupo('feGrupo', f.grupo || '', 'Todos os grupos', ev => { f.grupo = ev.target.value; go(); })), res, secL117() || '');
  go();
  return box;
}
// ---------- ciclo 22l (v1.22.0) – grupos de equipamentos iguais, marcação em lote, foto que grava o local, Lote 117 como equipamento ----------
// Nos testes antigos (window.__TEST__) ficam desligados só a pergunta da saída tarde da noite e a oferta de local da foto (window.__C22L__ = { hora, foto });
// o resto depende de dado novo (equips[].grupo, equips_l117) ou de botão novo.
const c22lEm = (k, host) => !(hostTeste(host) && window.__TEST__) || !!(window.__C22L__ && window.__C22L__[k]);
const c22l = k => c22lEm(k, location.hostname);
// --- A. grupo (equips[].grupo / grupo_nome, do pacote de dados). Não é o "Grupo" salvo no Diário (registro k 'grupo').
const grupoDe = tag => { const e = eqDe(tag); return e && e.grupo ? { id: e.grupo, nome: e.grupo_nome || e.grupo } : null; };
const eqTem = (its, f) => { const at = ativos(its); return at.length > 0 && at.every(f); };
// pares: [[tag, volumes]] → quantos equipamentos no escopo e quantos com cada etapa em todos os volumes
function contaGrupo(pares) {
  const v = pares.filter(([, l]) => ativos(l).length), n = f => v.filter(([, l]) => eqTem(l, f)).length;
  return { n: v.length, conf: n(i => est(i.id).c[0]), et: ROT_CURTO.map((r, k) => [r, n(i => (k === 2 && !i.elev ? est(i.id).c[1] : est(i.id).c[k]))]), cr: n(i => crDe(i.id) === 'S') };
}
const grupoTxt = (g, c) => `Grupo ${g.nome}: ${c.conf} de ${c.n} conferidos`;
const grupoEtTxt = c => [...c.et.slice(1).filter(([, n]) => n).map(([r, n]) => `${r} ${n}`), c.cr ? `Crated ${c.cr}` : ''].filter(Boolean).join(' · ');
const nGruposTxt = tags => { const l = tags.map(grupoDe).filter(Boolean), m = new Set(l.map(g => g.id)).size; return l.length ? ` (${l.length} em ${m} grupo${m === 1 ? '' : 's'})` : ''; };
// junta, na ordem da lista, os do mesmo grupo no lugar do primeiro: [{ x } | { g, xs }]. Sem grupo nos dados, a lista sai igual.
function agrupar(lista, tagDe) {
  const out = [], gs = new Map();
  for (const x of lista) { const g = grupoDe(tagDe(x)); if (!g) { out.push({ x }); continue; } if (!gs.has(g.id)) { const n = { g, xs: [] }; gs.set(g.id, n); out.push(n); } gs.get(g.id).xs.push(x); }
  return out;
}
const btnVarios = (o, id) => h('button', { type: 'button', class: 'mini', 'data-lotesel': id, title: 'Marcar uma etapa ou o "onde está agora" em vários de uma vez', onclick: ev => { ev.preventDefault(); ev.stopPropagation(); telaLote(o()); } }, '☑ Selecionar vários');
// o grupo numa lista de volumes (sala, Lista): uma linha; o toque abre os equipamentos, cada um com o cartão de sempre
function blocoGrupo(g, pares, corpo, abrir = false) {
  const k = 'grupo:' + g.id, c = contaGrupo(pares), p = c.n ? c.conf / c.n : 0, et = grupoEtTxt(c); let cheio = false;
  const det = h('details', { class: 'eq eq-grupo', 'data-grupoeq': g.id, open: S.abertos[k] ?? abrir, ontoggle: () => { S.abertos[k] = det.open; if (det.open) enche(); } });
  const enche = () => { if (cheio) return; cheio = true; det.append(h('div', { class: 'eq-acoes' }, btnVarios(() => ({ titulo: `Grupo ${g.nome}`, pares }), k)), ...pares.map(([t, l]) => corpo(t, l))); };
  det.append(h('summary', {}, h('span', { class: 'bar', style: `--p:${Math.round(p * 100)}%;--c:${cor(p)}` }), h('b', {}, grupoTxt(g, c)), et ? h('span', { class: 'nm' }, ' ' + et) : null));
  if (det.open) enche();
  return det;
}
// --- B. marcação em lote. Um evento por volume, todos com o mesmo `lote` (o id do registro k 'lote' do Diário, que guarda como cada volume estava).
// "Conferido" é presença física: só volume que está na sala aberta. As outras etapas e o local valem de qualquer tela, mesmo em salas diferentes.
const LT_OPC = [['0', 'Conferido'], ['1', 'Preparado'], ['2', 'Movimentação vertical'], ['3', 'Na doca'], ['cr', 'Crated'], ['4', 'Embarcado']];
const volsDe = l => (l.length === 1 ? '1 volume' : `${l.length} volumes`);
// o que anda sozinho destes volumes: volume inteiro ou peça / volume de embalagem, fora de caixa. Devolve também quantos ficaram de fora, e por quê.
function unidsLote(its) {
  const l = [], r = { cx: 0, fora: its.length - ativos(its).length };
  for (const it of ativos(its)) { if (caixaDe(it.id)) { r.cx++; continue; } if (!desmontado(it.id)) { l.push(it); continue; } for (const p of pecasDe(it.id)) if (caixaDe(p.id)) r.cx++; else l.push(unIt(p)); }
  return { l, r };
}
const volDeUm = it => (it.um ? S.byId.get((unDe(it.id) || {}).pai) || it : it);
const naSalaAberta = it => { const a = idAtual(), o = ondeEsta(volDeUm(it)), s = a && salaPorId(a); return !!a && (o.k === a || (a === '__SL__' && o.s && o.s.planta === 'SL') || (!!s && !est(it.id).onde && origemNa(volDeUm(it), s))); };
// quais dos escolhidos a marcação muda: { alvo: [it], avisos: ['…'] }
function alvoLote(modo, val, its) {
  const av = [], tira = (f, txt) => { const n = L.filter(f).length; if (n) av.push(`${n} ${txt}`); L = L.filter(x => !f(x)); }; let L, r;
  if (modo === 'onde') { its = [...new Set(its.map(volDeUm))]; r = { cx: its.filter(i => caixaDe(i.id)).length, fora: its.length - ativos(its).length }; L = ativos(its).filter(i => !caixaDe(i.id)); }
  else ({ l: L, r } = unidsLote(its));
  if (r.cx) av.push(`${r.cx} dentro de caixa (anda pela caixa)`); if (r.fora) av.push(`${r.fora} fora do escopo ou em divergência`);
  if (modo === 'onde') { tira(i => est(i.id).onde === val, 'já está lá'); return { alvo: L, avisos: av }; }
  const k = val === 'cr' ? 'cr' : +val;
  tira(x => !aplicaK(x, k), 'não usa esta etapa'); tira(x => (k === 'cr' ? !!crDe(x.id) : !!est(x.id).c[k]), 'já tem a etapa');
  if (k === 0) { tira(x => !naSalaAberta(x), 'não está na sala aberta (conferir é presença física)'); tira(partesFaltam, 'com partes não vistas: confira um a um'); }
  if (k === 'cr') tira(x => !x.um && volAberto(x.id), 'de equipamento aberto: crated é volume a volume');
  return { alvo: L, avisos: av };
}
async function marcarLote(modo, val, alvo, extra = {}) {
  podeRegistrar(); if (!alvo.length) return null;
  const lid = diId('lote'), k = modo === 'onde' ? null : val === 'cr' ? 'cr' : +val, antes = {}, junto = [], tags = [...new Set(alvo.map(x => x.tag))];
  for (const x of alvo) { const e = est(x.id); antes[x.id] = { c: [...e.c], cr: e.cr || '', enc: e.enc || '', onde: e.onde || '' }; }
  const s = modo === 'onde' ? salaPorId(val) : null, rot = modo === 'onde' ? `onde está agora: ${s ? rotuloSala(s) : val}` : nomeK(k), t = Date.now();
  for (const x of alvo) {
    if (modo === 'onde') { await setEstado(x.id, { onde: val }, 'onde', s ? rotuloSala(s) : val, { lote: lid }); continue; }
    if (extra.junto) for (const j of pularia(x, k)) { junto.push([x.id, j]); await etapaUM(x.id, j, 1, { origem: 'lancada_junto', lote: lid, h_ref: t }); }
    await etapaUM(x.id, k, k === 'cr' ? 'S' : 1, { origem: 'lote', lote: lid, h_ref: t });
  }
  const r = await setDiario('lote', lid, { modo, valor: String(val), rot, ids: alvo.map(x => x.id), tags, antes, junto, desfeito: 0 }, 'marcação em lote', `${rot}: ${volsDe(alvo)}`);
  if (modo !== 'onde') await fazParteLote(tags, { unid: alvo.map(x => x.id), etapa: k, op: 'etapa', lote: lid, ...(junto.length ? { junto: 1 } : {}) }, `${nomeK(k)} em ${volsDe(alvo)}`);
  return r;
}
// "faz parte de" – uma pergunta para o lote inteiro (na faixa de sempre), não uma por equipamento
async function fazParteLote(tags, l, rot) {
  if (tags.length === 1) return fazParte(tags[0], l);
  const M = fpMem(), abertas = tags.filter(t => M.tag[t] !== 'nao'), L = [...new Map(abertas.flatMap(t => fpCompat(t)).map(a => [a.id, a])).values()]; if (!L.length) return null;
  const mem = new Set(tags.map(t => M.tag[t])), um = mem.size === 1 && [...mem][0];
  if (um && diReg()[um] && atAndamento(diReg()[um])) { await addLanc(diReg()[um], isoDia(), l); toast(`→ registro do dia: ${atRot(diReg()[um])}`); return um; }
  M.fila.push({ tag: l.lote, l, L, tags, rot }); fpBarra(); return null;
}
// desfazer: cada volume volta ao que era; o que mudou DEPOIS do lote (etapa seguinte feita, outro local informado) fica como está, e a tela diz quantos
async function desfazerLote(r) {
  podeRegistrar(); r = diReg()[r.id]; if (!r || r.desfeito) return null;
  const k = r.modo === 'onde' ? null : r.valor === 'cr' ? 'cr' : +r.valor, ex = { origem: 'lote_desfeito', lote: r.id }; let n = 0; const fica = [];
  for (const id of r.ids || []) {
    const a = (r.antes || {})[id] || {}, e = est(id);
    if (caixaDe(id)) { fica.push(id); continue; }
    if (r.modo === 'onde') { if ((e.onde || '') !== r.valor) { fica.push(id); continue; } await setEstado(id, { onde: a.onde || '' }, 'onde', a.onde || '', { lote: r.id, origem: 'lote_desfeito' }); n++; continue; }
    const feita = k === 'cr' ? e.cr === 'S' : !!e.c[k], a0 = a.c || [], js = (r.junto || []).filter(x => x[0] === id).map(x => x[1]), meus = [...js, k].filter(j => j !== 'cr');
    const depois = [0, 1, 2, 3, 4].some(j => e.c[j] && !a0[j] && !meus.includes(j)) || (k !== 'cr' && (e.cr || '') !== (a.cr || ''));
    if (!feita || depois) { fica.push(id); continue; }
    await etapaUM(id, k, k === 'cr' ? a.cr || '' : 0, ex);
    for (const j of [...js].reverse()) await etapaUM(id, j, 0, ex);
    if (meus.includes(0) && est(id).enc !== (a.enc || '')) { const e2 = { ...est(id), enc: a.enc || '' }; S.estado.set(id, e2); await DB.put('estado', e2); }
    n++;
  }
  await setDiario('lote', r.id, { desfeito: 1, desfeito_ts: Date.now(), ficaram: fica }, 'lote desfeito', `${r.rot}: ${n} de ${(r.ids || []).length}`);
  const M = fpMem(); M.fila = M.fila.filter(x => x.l.lote !== r.id); fpBarra();   // a pergunta que ainda estava na faixa, e o lançamento na atividade
  for (const d of diLista('ativd', x => (x.lanc || []).some(l => l.lote === r.id && !l.apagado))) await setDiario('ativd', d.id, { lanc: d.lanc.map(l => (l.lote === r.id ? { ...l, apagado: 1, ts_edit: Date.now() } : l)) }, 'lançamento desfeito', r.rot);
  refrescar(); toast(`Desfeito em ${n} de ${(r.ids || []).length}${fica.length ? ` · ${fica.length} mudaram depois do lote e ficaram como estão: ${fica.slice(0, 5).join(', ')}${fica.length > 5 ? '…' : ''}` : ''}`);
  return { n, fica };
}
const lotesDe = dia => diLista('lote', r => r.dia === dia).sort((a, b) => b.ts - a.ts);
const listaLotes = (dia, re) => lotesDe(dia).map(r => h('div', { class: 'di-l' + (r.desfeito ? ' res' : ''), 'data-loteid': r.id }, h('div', { class: 'di-txt' }, h('b', {}, `☑ ${r.rot}`),
  h('small', {}, `${diHora(r.ts)} · ${(r.ids || []).length} volume(s) de ${(r.tags || []).length} equipamento(s)${r.desfeito ? ' · desfeito' : ''}`)),
r.desfeito ? null : h('button', { type: 'button', class: 'mini', 'data-lotedesf': r.id, onclick: async () => { if (!confirm(`Desfazer "${r.rot}" em ${(r.ids || []).length} volume(s)?`)) return; await desfazerLote(r); re(); } }, '↩ Desfazer')));
// o: { titulo, pares: [[tag, volumes]] (a seleção é por equipamento) } ou { titulo, its: [volumes] } (por volume)
function telaLote(o) {
  const porEq = !!o.pares, linhas = porEq ? o.pares.map(([t, l]) => ({ k: t, rot: `${t}${(l[0] || {}).equip ? ' · ' + l[0].equip : ''}`, its: l })) : o.its.map(i => ({ k: i.id, rot: `${i.tag} · ${i.vol || i.id}${diferenca(i) ? ' · ' + diferenca(i) : ''}`, its: [i] }));
  const marc = new Set(), aqui = idAtual() ? salaPorId(idAtual()) : null;
  const selE = h('select', { id: 'ltEtapa' }, h('option', { value: '' }, '— escolha a etapa —'), LT_OPC.map(([v, t]) => h('option', { value: v }, t)));
  const busca = h('input', { type: 'search', id: 'ltBusca', placeholder: 'Buscar sala (código ou nome)…', autocomplete: 'off' }), selO = h('select', { id: 'ltOnde' });
  const montaO = () => { const t = busca.value.trim().toLowerCase(), v = selO.value, usados = new Set(), op = l => l.filter(([a, b]) => (!t || b.toLowerCase().includes(t) || a === v) && !usados.has(a) && usados.add(a)).map(([a, b]) => h('option', { value: a }, b));
    const sl = pl => salasDe(pl).filter(x => x.tipo !== 'bloco' && (x.codigo !== '?' || x.tipo !== 'sala' || x.nome) && naTroca(x, t)).map(x => [x.id, rotuloSala(x)]);
    selO.innerHTML = ''; selO.append(h('option', { value: '' }, '— escolha o local —'));
    for (const [rot, l] of [['Você está aqui', aqui && aqui.tipo !== 'bloco' ? [[aqui.id, rotuloSala(aqui)]] : []], ['Salas recentes', (S.meta.recentes || []).map(salaPorId).filter(x => x && x.tipo !== 'bloco' && naTroca(x, t)).map(x => [x.id, rotuloSala(x)])], ['Locais do move-out', (S.seed.locais || []).map(x => [x, x])],
      ...Object.keys(S.seed.plantas).map(pl => [S.seed.plantas[pl].nome, sl(pl)])]) { const l2 = op(l); if (l2.length) selO.append(h('optgroup', { label: rot }, l2)); }
    selO.value = [...selO.options].some(x => x.value === v) ? v : ''; };
  montaO(); busca.oninput = montaO;
  let modo = 'etapa'; const bxE = h('div', { class: 'di-form' }, selE), bxO = h('div', { class: 'di-form', hidden: true }, busca, selO);
  const seg = h('div', { class: 'di-seg', id: 'ltModo' }, [['etapa', 'Etapa'], ['onde', 'Onde está agora']].map(([v, t]) => h('button', { type: 'button', class: 'chip' + (v === modo ? ' on' : ''), 'data-ltmodo': v, onclick: () => { modo = v; for (const b of seg.children) b.classList.toggle('on', b.dataset.ltmodo === v); bxE.hidden = v !== 'etapa'; bxO.hidden = v !== 'onde'; conta(); } }, t)));
  const res = h('p', { class: 'sub', id: 'ltResumo' }), bt = h('button', { type: 'button', class: 'primary', id: 'btnLtOk', onclick: () => ok() });
  const val = () => (modo === 'onde' ? selO.value : selE.value), esc = () => linhas.filter(l => marc.has(l.k)).flatMap(l => l.its);
  const conta = () => { const v = val(), A = v && marc.size ? alvoLote(modo, v, esc()) : null;
    res.textContent = A ? [`Muda ${volsDe(A.alvo)}`, A.avisos.length ? `ficam como estão: ${A.avisos.join(' · ')}` : ''].filter(Boolean).join(' · ') : `${marc.size} de ${linhas.length} ${porEq ? 'equipamento(s)' : 'volume(s)'} escolhido(s)`;
    bt.disabled = !A || !A.alvo.length; bt.textContent = A && A.alvo.length ? `✔ Marcar ${volsDe(A.alvo)}` : '✔ Marcar'; };
  selE.onchange = conta; selO.onchange = conta;
  const lst = h('div', { class: 'di-lista lt-lista', id: 'ltLista' }, linhas.map(l => h('label', { class: 'chk full', 'data-ltl': l.k }, h('input', { type: 'checkbox', 'data-ltchk': l.k, onchange: ev => { ev.target.checked ? marc.add(l.k) : marc.delete(l.k); conta(); } }), ` ${l.rot}`,
    h('small', { class: 'sub' }, ` · ${[...new Set(l.its.map(i => (ativos([i]).length ? PROX[proxima(i)] : 'fora do escopo')))].join(' / ')} · ${[...new Set(l.its.map(i => ondeEsta(i).rot))].slice(0, 2).join(', ')}`))));
  const todos = v => { marc.clear(); if (v) for (const l of linhas) marc.add(l.k); lst.querySelectorAll('input').forEach(i => { i.checked = v; }); conta(); };
  const ok = async () => {
    const v = val(), { alvo } = alvoLote(modo, v, esc()), ntag = new Set(alvo.map(x => x.tag)).size; if (!alvo.length) return;
    const rot = modo === 'onde' ? `Onde está agora = ${selO.options[selO.selectedIndex].textContent}` : nomeK(v === 'cr' ? 'cr' : +v);
    if (!confirm(`${rot}\n\n${volsDe(alvo)} de ${ntag} equipamento${ntag === 1 ? '' : 's'}. Confirma?`)) return;
    let junto = false;
    if (modo === 'etapa') { const k = v === 'cr' ? 'cr' : +v, pul = alvo.filter(x => pularia(x, k).length); if (pul.length) junto = perguntaPula(pul, k); }
    bt.disabled = true; const r = await marcarLote(modo, v, alvo, { junto });
    fecharModal(); refrescar();
    if (r) toastAcao(`${rot}: ${volsDe(alvo)}${modo === 'etapa' && v === '4' && alvo.some(x => !crDe(x.id)) ? ' · ⚠ embarcado sem crated' : ''}`, '↩ Desfazer', async () => { await desfazerLote(r); }, 12000);
  };
  const re = () => telaLote(o), L = listaLotes(isoDia(), re);
  modal(h('div', { class: 'ficha', id: 'telaLote', 'data-por': porEq ? 'eq' : 'vol' }, h('h2', {}, `☑ Selecionar vários · ${o.titulo}`), seg, bxE, bxO,
    h('div', { class: 'di-ac' }, h('button', { type: 'button', class: 'mini', id: 'ltTodos', onclick: () => todos(true) }, `Todos (${linhas.length})`), h('button', { type: 'button', class: 'mini', id: 'ltNenhum', onclick: () => todos(false) }, 'Nenhum')), lst, res,
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnLtVoltar', onclick: fecharModal }, 'Cancelar'), bt),
    L.length ? h('details', { id: 'ltHoje' }, h('summary', {}, `Lotes de hoje (${L.length})`), ...L) : null)); conta();
}
const perguntaPula = (pul, k) => confirm(`${pul.length} unidade(s) pulariam etapa ao marcar "${nomeK(k)}":\n${pul.slice(0, 8).map(x => `· ${x.tag} ${x.vol || x.id}: falta ${pularia(x, k).map(j => ROT_ETAPAS[j]).join(', ')}`).join('\n')}${pul.length > 8 ? '\n…' : ''}\n\nOK = marcar as anteriores juntas, com a mesma hora (origem "lançada junto": não observadas)\nCancelar = marcar só "${nomeK(k)}"`);
// --- C. foto tirada com a sala aberta: equipamento "A LOCALIZAR" ou em outra sala → oferece gravar o local. Só grava no toque.
const semLocal = it => !it.um && !est(it.id).onde && !it.local && !it.area && !it.sub && !(S.seed.plantas.SL && (it.sala === (S.seed.plantas.SL.sala_itens || 'SALA LIMPA') || it.planta_novo === 'SL'));
function ofereceLocal(it) {
  const old = document.getElementById('ofereceLocal'); if (old) old.remove();
  if (!c22l('foto') || !it) return; it = volDeUm(it); if (!S.byId.has(it.id) || !ativos([it]).length) return;
  const a = idAtual() ? salaPorId(idAtual()) : null; if (!a || a.tipo === 'bloco' || naSalaAberta(it)) return;
  const onde = semLocal(it) ? 'A LOCALIZAR' : `em ${ondeEsta(it).rot}`, fecha = () => { const b = document.getElementById('ofereceLocal'); if (b) b.remove(); };
  document.body.append(h('div', { id: 'ofereceLocal', class: 'faz-parte oferece-local', role: 'dialog', 'data-vol': it.id, 'data-sala': a.id }, h('b', {}, `📍 ${it.tag} · ${it.vol || it.id} está ${onde} no app.`),
    h('div', { class: 'di-ac' }, h('button', { type: 'button', class: 'mini primary', id: 'btnOfLocal', onclick: async () => { fecha(); await setEstado(it.id, { onde: a.id }, 'onde', `${rotuloSala(a)} (pela foto)`, { origem: 'foto' }); const s = $('#selOnde'); if (s && [...s.options].some(x => x.value === a.id)) s.value = a.id; toast(`${it.tag}: onde está agora = ${rotuloSala(a)}`); if (!$('#modal').classList.contains('on')) refrescar(); } }, `Onde está agora = ${rotuloSala(a)}`),
      h('button', { type: 'button', class: 'mini', id: 'btnOfNao', onclick: fecha }, 'não'))));
}
// a plaqueta é de um volume: o único; senão o que está na sala aberta; senão o 1º do equipamento (a lista na tela deixa trocar)
const volDaPlaqueta = tag => { const l = ativos(itensDoEquip(tag)); return l.length < 2 ? l[0] || null : l.find(naSalaAberta) || l[0]; };
const salaDoVol = it => { const o = it && ondeEsta(it), s = o && o.s; return s ? (s.codigo && s.codigo !== '?' ? s.codigo : s.id) : it ? est(it.id).onde || it.sala || 'GERAL' : 'GERAL'; };
async function fotoPlaqueta(files, tag, it) {
  const sala = idAtual() ? salaDoEquip(tag) : it ? salaDoVol(it) : salaDoEquip(tag);
  for (const f of files) await addFoto(f, null, sala, { plaqueta: 1, tag, ...(it ? { vol: it.id } : {}) });
  ofereceLocal(it);
}
// "📷 plaqueta" na ficha do volume: a foto e, em seguida, o campo para ler o S/N (o que está na plaqueta, sem corrigir nada)
function plaquetaNaFicha(it) {
  const box = h('div', { id: 'fichaPlaq', class: 'sn-l' }), tag = it.tag;
  const ler = () => { box.innerHTML = ''; const inp = h('input', { type: 'text', id: 'fichaSN', value: snReg(tag).sn || '', placeholder: 'S/N que está na plaqueta', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 80 }), n = h('small', { id: 'fichaSNVer' }, snTxt(tag));
    box.append(h('b', {}, `${(S.fotosPlaq.get(tag) || []).length} foto(s) da plaqueta · ler o S/N: `), inp, h('button', { type: 'button', class: 'mini primary', id: 'btnFichaSN', onclick: async () => { const v = inp.value.trim(); if (v === (snReg(tag).sn || '')) { toast('S/N da plaqueta sem mudança'); return; } await setSN(tag, v); n.textContent = snTxt(tag); toast(v ? `S/N da plaqueta gravado – ${snTxt(tag)}` : 'S/N da plaqueta apagado'); } }, 'Gravar S/N'), n); };
  const bt = h('label', { class: 'btn', id: 'btnFichaPlaq' }, '📷 plaqueta', h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, id: 'inFichaPlaq', onchange: async ev => { const fl = [...ev.target.files]; ev.target.value = ''; if (!fl.length) return; await fotoPlaqueta(fl, tag, it); ler(); toast('Foto da plaqueta guardada'); } }));
  return [bt, box];
}
// --- E. Lote 117 (seed.equips_l117): equipamento com ficha e etapas próprias (as do pacote de dados), fora de tudo o que é da MD.
// Etapas e local num registro do Diário (k 'eq117', frente L117, interno) por equipamento; as fotos da ficha são fotos desse registro.
const eqsL117 = () => (S.seed && S.seed.equips_l117) || [];
const eqL117 = tag => eqsL117().find(e => e.tag.toLowerCase() === String(tag || '').trim().toLowerCase()) || null;
const regL117 = tag => { const r = diReg()['eq117-' + tag]; return r && !r.apagado ? r : null; };
const setL117 = (tag, patch, campo, valor) => setDiario('eq117', 'eq117-' + tag, { tag, frente: 'L117', interno: 1, apagado: 0, ...patch }, campo, valor);
function fichaL117(tag, depois) {
  const e = eqL117(tag); if (!e) return; const r = regL117(e.tag) || {}, et = r.etapas || {}, re = () => fichaL117(tag, depois), volta = depois || fecharModal;
  const lc = campoLocal('l117Sala', r.sala || e.sala || '', r.sala_det || ''), at = diLista('ativ', a => (a.tags || []).includes(e.tag));
  modal(h('div', { class: 'ficha', id: 'fichaL117', 'data-tag': e.tag }, h('h2', {}, `${e.tag}${e.nome ? ' · ' + e.nome : ''}`), h('p', { class: 'sub' }, 'Lote 117 – fora do RDA, do quadro e das contagens da MD'),
    h('b', {}, 'Etapas'), (e.etapas || []).length ? h('div', { class: 'di-seg', id: 'l117Etapas' }, e.etapas.map(n => { const x = et[n]; return h('button', { type: 'button', class: 'chip' + (x ? ' on' : ''), 'data-l117et': n, 'aria-pressed': String(!!x), onclick: async () => {
      if (x && !confirm(`Desmarcar "${n}" em ${e.tag}?`)) return; const novo = { ...et }; if (x) delete novo[n]; else novo[n] = { ts: Date.now(), por: S.meta.conferente || '' }; await setL117(e.tag, { etapas: novo }, 'etapa L117', `${n}${x ? ' (desmarcada)' : ''}`); re(); } }, `${x ? '✔ ' : ''}${n}${x ? ' · ' + fmtD(x.ts) : ''}`); })) : h('p', { class: 'sub' }, 'O pacote de dados não traz etapas para este equipamento.'),
    h('label', {}, 'Onde está', lc.el), h('button', { type: 'button', class: 'mini', id: 'btnL117Sala', onclick: async () => { await setL117(e.tag, lc.valor(), 'onde está (L117)', lc.valor().sala); toast('Local gravado'); re(); } }, 'Gravar local'),
    blocoFotos('eq117-' + e.tag, '', 0, 'Fotos').el,
    at.length ? h('div', { id: 'l117Ativ' }, h('b', {}, `Atividades (${at.length})`), at.slice(-8).reverse().map(a => h('div', { class: 'di-l' }, h('small', {}, `${diBr(a.dia).slice(0, 5)} · ${atRot(a)} · ${atSit(a)}`)))) : null, salasDl(),
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnL117Ativ', onclick: () => formAtividade(null, { pre: { tags: [e.tag], frente: 'L117', interno: 1 }, depois: re }) }, '+ Atividade'), h('button', { type: 'button', class: 'primary', id: 'btnL117Fechar', onclick: volta }, 'Fechar'))));
}
function secL117() {
  const l = eqsL117(); if (!l.length) return null;
  return h('section', { class: 'grupo-sala', id: 'secL117' }, h('div', { class: 'gs-head' }, h('b', {}, `Lote 117 (${l.length})`), h('span', { class: 'sub' }, ' fora das contagens da MD')),
    l.map(e => { const n = Object.keys((regL117(e.tag) || {}).etapas || {}), ult = (e.etapas || []).filter(x => n.includes(x)).pop(); return h('button', { class: 'eqrow', 'data-eq117': e.tag, onclick: () => fichaL117(e.tag) }, h('span', { class: 'eq-id' }, h('b', {}, e.tag), h('span', { class: 'nm' }, ` ${e.nome || ''}`)), h('small', {}, `${ult || 'sem etapa'} · ${n.length}/${(e.etapas || []).length}`)); }));
}
// ---------- quadro (v1.6.0): só leitura – uma caixa por equipamento, um quadrado por volume, colorido pela etapa atual ----------
const Q_NOME = ['A conferir', ...ROT_CURTO], Q_COR = ['#d3d6dc', '#a9cdf6', '#2a78d6', '#7b3fa0', '#f0a030', '#0ca30c'], Q_X = { '-1': ['Divergência', '#d03b3b'], '-2': ['Fora do escopo', '#8a8f99'] };
const etAtual = it => (foraEsc(it) ? -2 : divEsc(it) ? -1 : est(it.id).c.reduce((m, v, k) => (v ? k + 1 : m), 0));  // a última etapa feita
const crPend = it => etAtual(it) === 4 && !crDe(it.id);  // crating pendente: na doca, sem crated
// v1.6.2 – horas de cada etapa de cada volume, pelo histórico guardado no aparelho (para o kanban: "concluído em DD/MM HH:MM")
async function horasEtapas() {
  const m = new Map(), de = id => { if (!m.has(id)) m.set(id, [0, 0, 0, 0, 0]); return m.get(id); };
  const evs = (await DB.all('eventos')).filter(e => e.tipo === 'item' || e.tipo === 'lote').sort((a, b) => a.ts - b.ts);
  for (const e of evs) {
    const campo = String(e.campo || ''), id = idReal(e.id);   // ciclo 22d: caixa provisória renumerada → o id definitivo
    if (e.tipo === 'item') {
      const k = ETAPAS.indexOf(campo);
      if (k >= 0) de(id)[k] = e.valor ? (e.origem === 'herdada' && e.de ? (de(e.de)[k] || e.ts) : e.ts) : 0;   // peça: a hora da etapa herdada é a do volume
      else if (campo === 'novo' || (/(^|,)enc(,|$)/.test(campo) && String(e.valor || '').startsWith('S'))) { if (!de(id)[0]) de(id)[0] = e.ts; }
    } else if (campo === 'Conferido (todos)') for (const it of itensDoEquip(e.id)) { if (est(it.id).c[0] && !de(it.id)[0]) de(it.id)[0] = e.ts; }
  }
  return m;
}
function volumesKanban() {
  const H = S._horas || new Map(), quem = S.meta.conferente || '', n = {}, k = {}, G = new Map(S.seed.equips.filter(e => e.grupo).map(e => [e.tag, { grupo: e.grupo, grupo_nome: e.grupo_nome || e.grupo }]));
  for (const it of S.itens) n[it.tag] = (n[it.tag] || 0) + 1;
  const vk = (it, xy, caixa = '') => {
    const e = est(it.id), t = (H.get(it.id) || [0, 0, 0, 0, 0]).map((x, j) => (e.c[j] ? x : 0));
    return { ...(G.get(it.tag) || {}), id: it.id, tag: it.tag, equip: it.equip || '', lote: it.lote || '', nivel: it.nivel || '', sala: it.sala || '', vol: it.vol || '', xy, caixa,
      c: e.c, elev: it.elev ? 1 : 0, cr: e.cr || '', esc: e.fora ? 'fora' : e.diverg ? 'diverg' : 'ativo', motivo: e.fora || e.diverg || '', reg: !!e.ts, t, q: t.map(x => (x ? quem : '')),
      cr_t: e.cr === 'S' ? (e.cr_ts || 0) : 0, cr_q: e.cr === 'S' ? (e.cr_por || '') : '', foto: (e.fotos || [])[e.fotos.length - 1] || '', nf: (e.fotos || []).length, onde: e.onde || '',
      aloc: semLocal(it) ? 1 : 0 };
  };
  const base = S.itens.map(it => {
    k[it.tag] = (k[it.tag] || 0) + 1;
    const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(String(it.crate || '')) || /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(String(it.nvol || ''));
    return vk(it, m ? [+m[1], +m[2]] : [k[it.tag], n[it.tag]]);
  });
  if (!unMapa().m.size) return base;
  // ciclo 22d (item 8): o kanban anda pelas UNIDADES DE MOVIMENTAÇÃO – volume desmontado dá lugar às peças; o que está em caixa para (anda a
  // caixa, cartão próprio com o id dela); o volume do edital continua contado nas outras telas
  const out = [];
  for (const v of base) {
    const un = v.esc === 'ativo' && desmontado(v.id) ? { id: v.id, ...embResumo([v]) } : null;
    if (un && un.ab) { out.push({ ...v, um: un, caixa: kbUMTxt(un) }); continue; }   // ciclo 22j: aberto – fica o volume do edital (que não avança), com o texto do cartão
    if (un) { for (const p of pecasDe(v.id)) if (!caixaDe(p.id)) out.push({ ...vk(unIt(p), [p.n, p.N], ehVolEmb(p) ? EMB_ROT[embDe(p)] : `peça de ${v.vol || v.id}${p.cod_md ? ' · MD ' + p.cod_md : ''}`), um: un, ...(ehVolEmb(p) ? { rot: rotV(p) } : {}) }); continue; }
    if (v.esc === 'ativo' && caixaDe(v.id)) continue;
    out.push(v);
  }
  // ciclo 22l: equipamento de um grupo inteiro dentro de caixa continua no cartão do grupo (v.cx), com a etapa dele – a soma das colunas dá o total
  if (G.size) { const tem = new Set(out.map(v => v.tag)); for (const v of base) if (v.grupo && v.esc === 'ativo' && !tem.has(v.tag)) { const c = caixaDe(v.id) || pecasDe(v.id).map(p => caixaDe(p.id)).find(Boolean) || ''; out.push({ ...v, cx: c || 1, caixa: c ? `na ${c}` : '' }); } }
  for (const u of caixasAtivas()) { const it = unIt(u); out.push(vk(it, [1, 1], `${(u.filhos || []).length || !nItens(u) ? `${(u.filhos || []).length} unid.` : nItensTxt(u)}${u.rotulo ? ' · ' + u.rotulo : ''}`)); }
  return out;
}
function telaKanban(box) {
  if (!document.getElementById('kbCss')) document.head.append(h('style', { id: 'kbCss' }, KB_CSS));
  const f = S.fkb || (S.fkb = { lote: '', nivel: '', sala: '', et: '', pend: false }); S.kbAb = S.kbAb || new Set();
  if (!S._horas || S._horasN !== (S.meta.pendentes || 0)) { const n = S.meta.pendentes || 0; horasEtapas().then(m => { S._horas = m; S._horasN = n; if (S.view === 'quadro' && S.qModo !== 'quad') render(); }); }
  const vols = volumesKanban(), m = kbModelo(vols, f);
  const sel = (id, k, rot, ops, nomes) => h('select', { id, onchange: ev => { f[k] = ev.target.value; render(); } }, h('option', { value: '' }, rot), ops.map((o, i) => h('option', { value: o, selected: String(f[k]) === String(o) }, nomes ? nomes[i] : o)));
  box.append(h('div', { class: 'filtros sel', id: 'kbFiltros' }, sel('kbLote', 'lote', 'Todos os lotes', m.lotes), sel('kbNivel', 'nivel', 'Todos os andares', m.niveis), sel('kbSala', 'sala', 'Todas as salas de origem', m.salas),
    sel('kbEtapa', 'et', 'Todas as etapas', KB_COLS.map((_, k) => k), KB_COLS),
    h('label', { class: 'chk', id: 'kbPendL' }, h('input', { type: 'checkbox', id: 'kbPend', checked: !!f.pend, onchange: ev => { f.pend = ev.target.checked; render(); } }), ' só pendentes (etapa incompleta ou alerta)')),
    h('p', { class: 'sub', id: 'kbN' }, `${kbEdital(m).txt} no escopo · cada cartão fica na coluna da etapa em andamento · toque no cartão para ver os volumes`));
  const area = h('div', { id: 'kbArea', html: kbHtml(m, S.kbAb) });
  area.addEventListener('click', ev => {
    const x = ev.target.closest('[data-kbx]'), v = ev.target.closest('[data-kbv]');
    if (v) { const id = v.dataset.kbv; if (unDe(id)) { fichaUM(id); return; } const it = S.byId.get(id); if (it) ficha(it); return; }
    if (x) { const k = x.dataset.kbx, abriu = !S.kbAb.has(k); abriu ? S.kbAb.add(k) : S.kbAb.delete(k); render();
      if (abriu) requestAnimationFrame(() => { const d = document.querySelector(`.kb-det[data-kbdet="${CSS.escape(k)}"]`); if (d && d.offsetParent) d.scrollIntoView({ block: 'start' }); }); }
  });
  area.querySelectorAll('img[data-kbfoto]').forEach(im => urlFoto(im.dataset.kbfoto).then(u => { if (u) im.src = u; }));
  box.append(area);
}
function telaQuadro() {
  const modo = S.qModo === 'quad' ? 'quad' : 'kanban';
  const troca = h('div', { class: 'q-modo', id: 'qModo' },
    h('button', { class: 'chip' + (modo === 'kanban' ? ' on' : ''), id: 'qModoKanban', onclick: () => { S.qModo = 'kanban'; render(); } }, 'Por atividade (kanban)'),
    h('button', { class: 'chip' + (modo === 'quad' ? ' on' : ''), id: 'qModoQuad', onclick: () => { S.qModo = 'quad'; render(); } }, 'Por volume (quadrados)'));
  if (modo === 'kanban') { const bx = h('div', { class: 'quadro kanban', id: 'kanban' }, troca); telaKanban(bx); return bx; }
  const f = S.fqd || (S.fqd = { nivel: '', sala: '', et: '', crp: false });
  const uniq = l => [...new Set(l.filter(Boolean))].sort();
  const conta = k => S.itens.filter(i => etAtual(i) === k).length;
  const chip = (k, nome, cor) => h('button', { class: 'q-chip' + (f.et === String(k) ? ' on' : ''), 'data-qet': k, onclick: () => { f.et = f.et === String(k) ? '' : String(k); render(); } },
    h('b', {}, conta(k)), h('span', {}, h('i', { class: k === -2 ? 'fora' : '', style: `background-color:${cor}` }), nome));
  const sel = (id, k, rot, ops) => h('select', { id, onchange: ev => { f[k] = ev.target.value; render(); } }, h('option', { value: '' }, rot), ops.map(o => h('option', { value: o, selected: f[k] === o }, o)));
  const l = S.itens.filter(i => (!f.nivel || i.nivel === f.nivel) && (!f.sala || i.sala === f.sala) && (f.et === '' || etAtual(i) === +f.et) && (!f.crp || crPend(i)));
  const nCr = S.itens.filter(i => crDe(i.id) === 'S' && etAtual(i) >= 0).length, nCrp = S.itens.filter(crPend).length;
  const box = h('div', { class: 'quadro', id: 'quadro' }, troca,
    h('div', { class: 'q-resumo', id: 'qResumo' }, Q_NOME.map((n, k) => chip(k, n, Q_COR[k])), chip(-1, Q_X[-1][0], Q_X[-1][1]), chip(-2, Q_X[-2][0], Q_X[-2][1]),
      h('button', { class: 'q-chip' + (f.crp ? ' on' : ''), id: 'qCrp', onclick: () => { f.crp = !f.crp; render(); } }, h('b', {}, nCrp), h('span', {}, 'crating pendente'))),
    h('div', { class: 'filtros sel', id: 'qFiltros' }, sel('qNivel', 'nivel', 'Todos os andares', uniq(S.itens.map(i => i.nivel))), sel('qSala', 'sala', 'Todas as salas de origem', uniq(S.itens.map(i => i.sala)))),
    h('p', { class: 'sub', id: 'qN' }, `${l.length} de ${S.itens.length} volumes · ${nCr} crated (selo C) · só leitura: toque num quadrado para abrir o item`));
  const lotes = new Map();
  for (const it of l) { const lt = it.lote || '—'; if (!lotes.has(lt)) lotes.set(lt, new Map()); const m = lotes.get(lt); if (!m.has(it.tag)) m.set(it.tag, []); m.get(it.tag).push(it); }
  for (const lt of [...lotes.keys()].sort()) {
    const m = lotes.get(lt);
    box.append(h('section', { class: 'q-lote', 'data-lote': lt }, h('h3', {}, `Lote ${lt} `, h('span', { class: 'sub' }, `· ${m.size} equipamento${m.size === 1 ? '' : 's'} · ${[...m.values()].reduce((a, x) => a + x.length, 0)} volumes`)),
      h('div', { class: 'q-caixas' }, agrupar([...m.entries()].sort((a, b) => a[0].localeCompare(b[0])), x => x[0]).map(b => { const ab = S.qgAb || (S.qgAb = new Set()), kg = b.g && `${lt}:${b.g.id}`;
        return b.g ? h('div', { class: 'q-eq q-grupo', 'data-qgrupo': b.g.id }, h('button', { type: 'button', class: 'mini', 'data-qgx': b.g.id, 'aria-expanded': String(ab.has(kg)), onclick: () => { ab.has(kg) ? ab.delete(kg) : ab.add(kg); render(); } }, `${grupoTxt(b.g, contaGrupo(b.xs))} ${ab.has(kg) ? '▴' : '▾'}`), ab.has(kg) ? b.xs.map(qEq) : null) : qEq(b.x); }))));
    function qEq([tag, vs]) { return h('div', { class: 'q-eq', 'data-qeq': tag },
        h('div', { class: 't' }, h('b', {}, tag), h('span', {}, ` ${vs[0].equip || ''}`)),
        h('div', { class: 'q-v' }, vs.map(it => { const e = etAtual(it), cr = crDe(it.id), nome = e >= 0 ? Q_NOME[e] : Q_X[e][0];
          return h('button', { class: `q${cr === 'S' ? ' cr' : cr === 'NA' ? ' crna' : ''}${e === -2 ? ' fora' : ''}`, 'data-q': it.id, 'data-et': e, style: `--c:${e >= 0 ? Q_COR[e] : Q_X[e][1]}`,
            title: `${it.vol || it.id} – ${nome}${cr === 'S' ? ' · crated' : ''}`, 'aria-label': `${tag} ${it.vol || ''}: ${nome}${cr === 'S' ? ', crated' : ''}`, onclick: () => ficha(it) }); }))); }
  }
  if (!l.length) box.append(h('p', { class: 'vazio' }, 'Nenhum volume passa no filtro.'));
  return box;
}
// ---------- ciclo 22d (v1.17.0) – unidades de movimentação (item 8), atividade conclui etapa (item 5), andamento de um volume só (item 7) ----------
// VOLUME DO EDITAL (CF-ID: o que o edital / packing list lista – a conta com o edital não muda) × UNIDADE DE MOVIMENTAÇÃO (o que anda no kanban,
// recebe etiqueta e embarca). Até o ciclo 22d eram a mesma coisa. Agora:
//   · peça de desmontagem "<CF-ID>-P<n>": herda as etapas já feitas do volume e daí anda sozinha. O volume fica "desmontado em N" e as etapas
//     dele passam a ser as que TODAS as peças têm (gravadas no estado do volume, eventos com origem "pecas") – só fica embarcado quando todas embarcarem.
//   · caixa: id PROVISÓRIO "CX-T-<aparelho>-<seq>" – só o PC numera CX-nnn (tools/converter_unidades.py); o pacote de dados traz o definitivo com o
//     provisório em "alias" e o app troca o id (migrarCaixasProvisorias). Pode misturar equipamentos. As unidades de dentro param no kanban e a
//     etapa da caixa vale para elas (gravada nelas, origem "caixa"). O "Crated" da caixa também vale para o conteúdo; ao criar, o app pergunta se a
//     caixa já é a embalagem final (Crated = sim).
//   · abrir a caixa: o conteúdo volta a andar sozinho, com as etapas que a caixa tinha. Juntar peças: o volume volta a andar inteiro.
// Nada se apaga (sit "juntada" / "aberta"); toda operação é uma Atividade (quem, quando) ligada às unidades (unid_op). Registros: meta "unidades"
// (os criados / mudados no aparelho), sobre seed.unidades; vão inteiros no pacote (unidades.json). Estado de cada unidade (etapas, crated, fotos,
// notas): no mesmo "estado" dos volumes.
// Comportamentos novos de tela: nos testes antigos (window.__TEST__) ficam desligados, a não ser que o teste peça (window.__C22D__ = { vol, etapa, unid }).
const c22Em = (k, host) => !(hostTeste(host) && window.__TEST__) || !!(window.__C22D__ && window.__C22D__[k]);   // ciclo 22f (item 9): só no servidor local
const c22 = k => c22Em(k, location.hostname);
// ciclo 22e: idem para a pergunta da chuva no "Saí" e o aviso antes de importar pacote de dados (window.__C22E__ = { chuva, dados })
// __TEST__ / __TESTE_ANTIGO__ (tests/_util.sem_qr) só desligam os comportamentos do 22e no ambiente de teste (servidor local); no app publicado
// (qualquer outro endereço) as marcas não valem: a conferência do "Importar pacote de dados", a pergunta da chuva etc. ficam sempre ligadas
const hostTeste = (h = location.hostname) => /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/.test(String(h || '')) || /\.(localhost|test)$/.test(String(h || ''));
const c22eEm = (k, host) => !(hostTeste(host) && (window.__TEST__ || window.__TESTE_ANTIGO__)) || !!(window.__C22E__ && window.__C22E__[k]);
const c22e = k => c22eEm(k, location.hostname);
const UN_FORA = ['juntada', 'aberta', 'cancelada'];
const unLocal = () => S.meta.unidades || {};
function unMapa() {
  const v = S.unVer || 0;
  if (S._unM && S._unM.v === v && S._unM.seed === S.seed && S._unM.loc === S.meta.unidades) return S._unM;
  const m = new Map(), alias = new Map();
  for (const u of (S.seed && S.seed.unidades) || []) if (u && u.id) { m.set(u.id, { ...u }); for (const a of u.alias || []) alias.set(a, u.id); }
  for (const u of Object.values(unLocal())) {
    if (!u || !u.id) continue; const id = alias.get(u.id) || u.id, a = m.get(id);
    if (a && a.conv_para && !u.conv_para) continue;   // ciclo 22j: caixa que o escritório converteu em volume não volta pelo registro antigo do aparelho
    if (!a || (u.ts || 0) >= (a.ts || 0)) m.set(id, { ...(a || {}), ...u, id });
  }
  const dentro = new Map(), pecas = new Map();
  for (const u of m.values()) {
    if (u.tipo === 'caixa' && !UN_FORA.includes(u.sit)) for (const f of u.filhos || []) dentro.set(alias.get(f) || f, u.id);
    if (u.tipo === 'peca' && !UN_FORA.includes(u.sit)) { if (!pecas.has(u.pai)) pecas.set(u.pai, []); pecas.get(u.pai).push(u); }
  }
  for (const l of pecas.values()) l.sort((a, b) => (a.n || 0) - (b.n || 0));
  S._unM = { v, seed: S.seed, loc: S.meta.unidades, m, alias, dentro, pecas }; return S._unM;
}
const unDe = id => (S.seed ? unMapa().m.get(id) || null : null);
const caixaDe = id => (S.seed ? unMapa().dentro.get(id) || '' : '');
const pecasDe = id => (S.seed ? unMapa().pecas.get(id) || [] : []);
const desmontado = id => pecasDe(id).length > 0;
const idReal = id => (S.seed ? unMapa().alias.get(id) || id : id);
const caixasAtivas = () => [...unMapa().m.values()].filter(u => u.tipo === 'caixa' && !UN_FORA.includes(u.sit));
async function salvarUnid(u, campo, valor) {
  podeRegistrar();
  const r = { ...u, ts: Date.now() };
  S.meta.unidades = { ...unLocal(), [u.id]: r }; await DB.put('meta', S.meta.unidades, 'unidades'); S.unVer = (S.unVer || 0) + 1;
  if (campo) await log('unid', u.id, campo, valor == null ? '' : String(valor).slice(0, 200), { tipo_un: u.tipo });
  return r;
}
// ---------- ciclo 22j (v1.21.0) – equipamento aberto, volumes de embalagem com itens ----------
// No crating, um volume do edital sai em N embalagens e o N só se sabe no fim. "＋ Volume" cria UMA peça por vez ("<CF-ID>-P<n>", a mesma do 22d) com
// o total (N) VAZIO: N vazio = equipamento ABERTO; "Fechar equipamento" grava N em todas = FECHADO (a peça da 1.20.1 já nasce com N: abre fechada).
//   · cod_md = nº do cliente (ex.: "3-1") – é o rótulo em toda tela; sem ele, "volume n". O número do id (P<n>) nunca é reaproveitado.
//   · itens [{ d, q, pn }]; emb "prep" | "embalado" | "fechada"; hist [{ a, v, ts, por }] (criado, sit, fechar, reabrir): dá a situação ao fim de cada dia.
//   · Crated = caixa fechada: a verdade é o "cr" do estado; "emb" acompanha (embDe). Filme, palete e cinta (embalado) não marcam.
//   · ABERTO: o volume do edital não avança de etapa pelas peças (sincVolume) – senão a 1ª caixa fechada marcaria o equipamento inteiro.
//   · caixa também tem "itens", e pode existir só com itens soltos (filhos vazio).
const EMB_ROT = { prep: 'em preparação', embalado: 'embalado', fechada: 'caixa fechada' };
const EMB_AJ = { prep: 'ainda montando', embalado: 'filme, palete, cinta – não marca "Crated"', fechada: 'marca "Crated"' };
const ehVolEmb = u => !!u && u.tipo === 'peca' && (!!u.emb || !u.N);
const rotV = u => (u.cod_md ? u.cod_md : `volume ${u.n}`);
const embDe = u => (est(u.id).cr === 'S' ? 'fechada' : u.emb === 'fechada' ? 'embalado' : u.emb || 'prep');
const volAberto = id => pecasDe(id).some(p => !p.N);
const nItens = u => (u.itens || []).length;
const nItensTxt = u => { const n = nItens(u); return n === 1 ? '1 item' : `${n} itens`; };
// as contas do equipamento (ou de uma linha do edital): { n, k, ab } – só conta volume de embalagem / peça que existe
function embResumo(its) {
  const ps = its.flatMap(i => pecasDe(i.id)); return { n: ps.length, k: ps.filter(p => embDe(p) === 'fechada').length, ab: ps.some(p => !p.N) };
}
// o Quadro conta pelo EDITAL: a peça / volume de embalagem vale o volume dela, e a caixa, o conteúdo – os 407 volumes e 88 equipamentos não mudam com o crating
function kbEdital(m) {
  const vs = new Set(), por = i => { const u = unDe(i); if (!u) vs.add(i); else if (u.tipo === 'peca') vs.add(u.pai); else for (const f of u.filhos || []) por(idReal(f)); };
  for (const c of m.cols) for (const k of c.cards) for (const v of k.at) por(v.id);
  const eq = new Set([...vs].map(i => (S.byId.get(i) || {}).tag));
  return { nv: vs.size, ne: eq.size, txt: `${eq.size} equipamentos · ${vs.size} volumes` + (vs.size !== m.nVol ? ` (${m.nVol} unidades de movimentação)` : '') };
}
const embTxt = r => kbUMTxt(r);   // o mesmo texto do cartão do quadro (kanban.js) e do painel do escritório
// "2 x parafuso" → { d: 'parafuso', q: 2 }; sem "n x", quantidade 1. "10 x 20 cm" é medida, não quantidade
function lerItem(t) {
  t = String(t || '').trim().replace(/\s+/g, ' ').replace(/[.;]+$/, ''); if (!t) return null;
  const m = /^(\d{1,5})\s*[x×*]\s*(?=[^\d\s])(.+)$/i.exec(t); return m && +m[1] > 0 ? { d: m[2].trim(), q: +m[1], pn: '' } : { d: t, q: 1, pn: '' };
}
const lerItens = t => String(t || '').split(/[;\n]+/).map(lerItem).filter(Boolean);
const itemTxt = i => `${i.q} x ${i.d}${i.pn ? ` (PN ${i.pn})` : ''}`;
// a lista de itens na tela (volume e caixa): acrescentar, editar e apagar linha; devolve { el, valor() }
function listaItens(ini) {
  const L = (ini || []).map(i => ({ ...i })), box = h('div', { class: 'it-lista', id: 'itLista' });
  const rap = h('input', { type: 'text', id: 'itRapido', maxlength: 200, placeholder: '2 x descrição', autocomplete: 'off' });
  const desenha = () => { box.innerHTML = ''; if (!L.length) box.append(h('small', { class: 'sub' }, 'nenhum item ainda'));
    L.forEach((i, k) => box.append(h('div', { class: 'it-l', 'data-itl': k },
      h('input', { type: 'number', class: 'itQ', min: 1, max: 99999, value: i.q, title: 'quantidade', 'aria-label': 'quantidade', onchange: ev => { i.q = Math.max(1, Math.round(+ev.target.value) || 1); ev.target.value = i.q; } }),
      h('input', { type: 'text', class: 'itD', maxlength: 160, value: i.d, title: 'descrição', 'aria-label': 'descrição', onchange: ev => { i.d = ev.target.value.trim(); } }),
      h('input', { type: 'text', class: 'itP', maxlength: 60, value: i.pn || '', placeholder: 'Part No.', title: 'Part No. (opcional)', onchange: ev => { i.pn = ev.target.value.trim(); } }),
      h('button', { type: 'button', class: 'mini', 'data-itdel': k, title: 'Apagar a linha', onclick: () => { L.splice(k, 1); desenha(); } }, '✕')))); };
  const por = () => { const n = lerItens(rap.value); if (!n.length) return; L.push(...n); rap.value = ''; desenha(); };
  rap.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); por(); rap.focus(); } });
  desenha();
  return { el: h('div', { class: 'it-ed full' }, h('b', {}, 'Itens (quantidade, descrição, Part No.)'), box, h('div', { class: 'di-form' }, rap, h('button', { type: 'button', id: 'btnItAdd', onclick: () => { por(); rap.focus(); } }, '＋ item'))),
    valor: () => { por(); return L.filter(i => i.d).map(i => ({ d: i.d, q: i.q || 1, pn: i.pn || '' })); } };   // o que ficou digitado e não foi posto entra também
}
const histUn = (u, a, v) => [...(u.hist || []), { a, v: v == null ? '' : v, ts: Date.now(), por: S.meta.conferente || '' }];
const podeVolume = it => {   // motivo para não criar volume (ou '')
  if (!S.byId.has(it.id)) return '＋ Volume é no volume do edital';
  if (caixaDe(it.id)) return `${it.vol || it.id} está na ${caixaDe(it.id)}: abra a caixa antes`;
  if (foraEsc(it) || divEsc(it)) return 'Volume fora do escopo ou em divergência';
  if (desmontado(it.id) && !volAberto(it.id)) return 'Equipamento fechado: use "Reabrir" antes de acrescentar volume';
  return est(it.id).c[4] ? 'Já embarcado: não dá para acrescentar volume' : '';
};
// ＋ Volume: cria um volume de embalagem no volume do edital "it". o = { cod_md, desc, itens, peso, dim, emb }. Devolve o id.
async function criarVolume(it, o = {}) {
  podeRegistrar();
  const nao = podeVolume(it); if (nao) { toast(nao); return null; }
  const ps = pecasDe(it.id), e = est(it.id), cod = String(o.cod_md || '').trim();
  if (cod && ps.some(p => (p.cod_md || '').toLowerCase() === cod.toLowerCase())) { toast(`Já existe o volume ${cod} neste equipamento`); return null; }
  const n = 1 + Math.max(0, ...[...unMapa().m.values()].filter(u => u.tipo === 'peca' && u.pai === it.id).map(u => +u.n || 0));   // também as canceladas: o número não volta
  const id = `${it.id}-P${n}`, t = Date.now(), emb = o.emb === 'embalado' ? 'embalado' : 'prep', c0 = [...e.c];
  const u = await salvarUnid({ id, tipo: 'peca', pai: it.id, n, N: null, desc: String(o.desc || '').trim(), cod_md: cod, itens: o.itens || [], peso: +o.peso || null, dim: String(o.dim || '').trim(), emb,
    hist: histUn({}, 'criado', emb), sit: 'ativa', criado: t, por: S.meta.conferente || '', ativ: '', c0, cr0: '' }, 'volume criado', `${cod || `volume ${n}`} de ${it.id}`);
  const ne = { ...novoEstado(id), c: c0, enc: e.enc || '', onde: e.onde || '', ts: t }; S.estado.set(id, ne); await DB.put('estado', ne);
  for (let j = 0; j < 5; j++) if (c0[j]) await log('item', id, ETAPAS[j], 1, { origem: 'herdada', de: it.id });
  if (!ps.length) await setEstado(it.id, { desm: 0 }, 'equipamento aberto', 'volumes de embalagem');
  await sincVolume(it.id);
  // entra no registro do dia da atividade de crating em andamento (sem criar atividade nova)
  await fazParte(it.tag, { unid: [id], op: 'volume', vol: rotV(u) }, async aid => { const x = unDe(id); if (x && !x.ativ) await salvarUnid({ ...x, ativ: aid }, 'volume: faz parte de', aid); });
  if (o.emb === 'fechada') await sitVolume(id, 'fechada');
  return id;
}
// situação: em preparação → embalado → caixa fechada (só esta marca "Crated")
async function sitVolume(id, v) {
  const u = unDe(id); if (!u || u.tipo !== 'peca' || UN_FORA.includes(u.sit) || !EMB_ROT[v]) return false;
  const era = embDe(u); if (era === v) return false;
  if (caixaDe(id)) { toast(`Está na ${caixaDe(id)}: anda com a caixa`); return false; }
  if (v === 'fechada') { await etapaUM(id, 'cr', 'S', { origem: 'caixa_fechada' }); return true; }   // gravaEtapa acerta o "emb" e o histórico
  if (era === 'fechada') {   // sai de "caixa fechada": o histórico leva só a situação escolhida
    await salvarUnid({ ...u, emb: v, hist: histUn(u, 'sit', v) }, 'situação do volume', EMB_ROT[v]); await etapaUM(id, 'cr', '', { origem: 'caixa_fechada' }); return true; }
  await salvarUnid({ ...u, emb: v, hist: histUn(u, 'sit', v) }, 'situação do volume', EMB_ROT[v]);
  return true;
}
async function editarVolume(id, o) {
  const u = unDe(id); if (!u || u.N) { toast('Equipamento fechado: use "Reabrir" para editar o volume'); return false; }
  const cod = String(o.cod_md || '').trim();
  if (cod && pecasDe(u.pai).some(p => p.id !== id && (p.cod_md || '').toLowerCase() === cod.toLowerCase())) { toast(`Já existe o volume ${cod} neste equipamento`); return false; }
  await salvarUnid({ ...u, cod_md: cod, desc: String(o.desc || '').trim(), itens: o.itens || [], peso: +o.peso || null, dim: String(o.dim || '').trim(), emb: u.emb || embDe(u) }, 'volume editado', `${cod || rotV(u)} · ${(o.itens || []).length} item(ns)`);
  return true;
}
async function cancelarVolume(id, sem = false) {   // volume criado por engano: nada se apaga (sit "cancelada"); o número não volta
  const u = unDe(id); if (!u || u.N || caixaDe(id)) { toast(u && caixaDe(id) ? `Está na ${caixaDe(id)}: abra a caixa antes` : 'Só com o equipamento aberto'); return false; }
  if (!sem && !confirm(`Cancelar o volume ${rotV(u)}?\nEle sai da conta; as fotos e o histórico ficam.`)) return false;
  await salvarUnid({ ...u, sit: 'cancelada', hist: histUn(u, 'cancelado') }, 'volume cancelado', rotV(u)); await sincVolume(u.pai); return true;
}
// fechar: N = volumes que existem, em cada linha aberta do equipamento; a partir daí o volume do edital volta a andar pela regra do 22d
async function fecharEquip(tag) {
  podeRegistrar(); let n = 0;
  for (const it of itensDoEquip(tag).filter(i => volAberto(i.id))) {
    const ps = pecasDe(it.id); n += ps.length;
    for (const p of ps) await salvarUnid({ ...p, N: ps.length, emb: p.emb || embDe(p), hist: histUn(p, 'fechar', ps.length) }, 'equipamento fechado', `${ps.length} volume(s)`);
    await setEstado(it.id, { desm: ps.length }, 'equipamento fechado', `${ps.length} volume(s)`); await sincVolume(it.id);
  }
  return n;
}
async function reabrirEquip(it, sem = false) {
  const ps = pecasDe(it.id); if (!ps.length || volAberto(it.id)) return false;
  if (est(it.id).c[4] || ps.some(p => est(p.id).c[4])) { toast('Já há volume embarcado: não dá para reabrir'); return false; }
  if (!sem && !confirm(`Reabrir ${it.tag}?\nOs ${ps.length} volume(s) continuam; o total deixa de valer até fechar de novo. Fica registrado quem reabriu e quando.`)) return false;
  for (const p of ps) await salvarUnid({ ...p, N: null, emb: p.emb || embDe(p), hist: histUn(p.hist ? p : { hist: [{ a: 'fechar', v: p.N, ts: p.criado || 0, por: p.por || '' }] }, 'reabrir') }, 'equipamento reaberto', it.id);
  await setEstado(it.id, { desm: 0 }, 'equipamento reaberto', `${ps.length} volume(s)`); await sincVolume(it.id);
  return true;
}
// a unidade como "item" (as telas, as fotos e as etapas usam o mesmo formato do volume)
function unIt(u) {
  if (!u) return null;
  if (u.tipo === 'peca') {
    const p = S.byId.get(u.pai) || {};
    return { id: u.id, tag: p.tag || '', equip: p.equip || '', lote: p.lote || '', nivel: p.nivel || '', sala: p.sala || '', local: p.local, area: p.area, sub: p.sub, peso: u.peso || null, dim: u.dim || '',
      vol: ehVolEmb(u) ? `${rotV(u)}${u.desc ? ' – ' + u.desc : ''}` : `${p.vol || u.pai} · peça ${u.n}/${u.N}${u.desc ? ' – ' + u.desc : ''}`, elev: p.elev ? 1 : 0, um: 'peca', pai: u.pai, u };
  }
  const fs = (u.filhos || []).map(f => itOuUn(f)).filter(Boolean);
  const b = fs[0] || itensDoEquip((u.tags || [])[0])[0] || {};   // caixa só com itens soltos: lote e sala do equipamento escolhido, se houver
  return { id: u.id, tag: u.id, equip: `caixa${u.rotulo ? ' ' + u.rotulo : ''}: ${(fs.length ? [...new Set(fs.map(x => x.tag))] : u.tags || []).join(', ') || 'itens soltos'}`, lote: b.lote || '', nivel: b.nivel || '',
    sala: b.sala || '', vol: `caixa${u.rotulo ? ' ' + u.rotulo : ''} · ${fs.length || !nItens(u) ? `${fs.length} unid.` : nItensTxt(u)}`, elev: fs.some(x => x.elev) ? 1 : 0, um: 'caixa', u };
}
const itOuUn = id => S.byId.get(id) || unIt(unDe(id));
const rotUn = u => (ehVolEmb(u) ? `${rotV(u)}${u.desc ? ' – ' + u.desc : ''}` : u.tipo === 'peca' ? `${u.id} · peça ${u.n}/${u.N}${u.desc ? ' – ' + u.desc : ''}` : `${u.id}${u.rotulo ? ` "${u.rotulo}"` : ''}`) + (u.cod_md && !ehVolEmb(u) ? ` [MD ${u.cod_md}]` : '');
// unidade sem registro de estado ainda (veio do PC): as etapas herdadas na conversão (c0 / cr0) e as fotos da atividade
function estInicial(id) {
  const n = novoEstado(id); if (!S.seed || S.byId.has(id)) return n;
  const u = unDe(id); if (u) { if (u.c0) n.c = [...u.c0, 0, 0, 0, 0, 0].slice(0, 5); n.cr = u.cr0 || ''; if (u.cr_ts0) n.cr_ts = u.cr_ts0; n.fotos = [...(u.fotos || [])]; if ((u.notas || []).length) n.notas = [...u.notas]; }
  return n;
}
// o que anda sozinho, deste equipamento: volume inteiro fora de caixa, peça fora de caixa, e a caixa (uma vez) que tem algo dele
function umsDoEquip(tag) {
  const out = [], cx = [];
  for (const it of ativos(itensDoEquip(tag))) {
    if (desmontado(it.id)) { for (const p of pecasDe(it.id)) { const c = caixaDe(p.id); if (c) { if (!cx.includes(c)) cx.push(c); } else out.push(unIt(p)); } }
    else { const c = caixaDe(it.id); if (c) { if (!cx.includes(c)) cx.push(c); } else out.push(it); }
  }
  return [...out, ...cx.map(c => unIt(unDe(c))).filter(Boolean)];
}
const aplicaK = (it, k) => k === 'cr' || k !== 2 || !!it.elev;
// etapas anteriores (que se aplicam) ainda não feitas – o que "pularia" quem marcar a etapa k (Crated: depois de Conferido)
const pularia = (it, k) => (k === 'cr' ? (est(it.id).c[0] ? [] : [0]) : [0, 1, 2, 3, 4].filter(j => j < k && aplicaK(it, j) && !est(it.id).c[j]));
// grava UMA etapa (0..4) ou o crated ('cr') de um volume / unidade; origem "lancada_junto" fica marcada no estado (orig) – visível na ficha e no PC
async function gravaEtapa(id, k, v, extra = {}) {
  const e = est(id), orig = { ...(e.orig || {}) }, kk = String(k), por = { ...(e.por || {}) }, quem = S.meta.conferente || '';
  if (extra.origem === 'lancada_junto' && v) orig[kk] = 'lancada_junto'; else delete orig[kk];
  if (v) por[kk] = quem; else delete por[kk];   // quem marcou (ajuste 4): no estado e no evento
  extra = { por: quem, ...extra };
  if (k === 'cr') {
    if ((e.cr || '') === (v || '')) return false;
    await setEstado(id, { cr: v || '', cr_ts: v ? Date.now() : 0, cr_por: v ? quem : '', orig, por }, 'Crated', v || '', extra);
    const u = unDe(id);   // ciclo 22j: Crated = caixa fechada – a situação do volume acompanha, com quem e quando
    if (ehVolEmb(u)) { const s = v === 'S' ? 'fechada' : u.emb === 'fechada' ? 'embalado' : u.emb || 'prep'; if (s !== u.emb) await salvarUnid({ ...u, emb: s, hist: histUn(u, 'sit', s) }, 'situação do volume', EMB_ROT[s]); }
  } else {
    if (!!e.c[k] === !!v) return false;
    const c = [...e.c]; c[k] = v ? 1 : 0;
    await setEstado(id, { c, orig, por, ...(k === 0 && v && !e.enc && !e.fora && !e.diverg ? { enc: 'S' } : {}) }, ETAPAS[k], c[k], extra);
  }
  return true;
}
// marca a etapa e propaga: caixa → conteúdo; peça → volume do edital (as etapas que todas as peças têm)
async function etapaUM(id, k, v, extra = {}) {
  const mudou = await gravaEtapa(id, k, v, extra), u = unDe(id);
  if (u && u.tipo === 'caixa' && !UN_FORA.includes(u.sit)) for (const f of u.filhos || []) await etapaUM(idReal(f), k, v, { origem: 'caixa', caixa: id, ...(extra.ativ ? { ativ: extra.ativ } : {}) });
  if (u && u.tipo === 'peca') await sincVolume(u.pai);
  return mudou;
}
async function sincVolume(volId) {
  const ps = pecasDe(volId); if (!ps.length) return;
  if (volAberto(volId)) {   // ciclo 22j: equipamento aberto – o volume do edital não avança; só perde a etapa que algum volume não tem, e nunca é "Crated"
    for (let k = 0; k < 5; k++) if (est(volId).c[k] && !ps.every(p => est(p.id).c[k])) await gravaEtapa(volId, k, 0, { origem: 'pecas' });
    if (est(volId).cr) await gravaEtapa(volId, 'cr', '', { origem: 'pecas' });
    return;
  }
  for (let k = 0; k < 5; k++) { const v = ps.every(p => est(p.id).c[k]) ? 1 : 0; if (!!est(volId).c[k] !== !!v) await gravaEtapa(volId, k, v, { origem: 'pecas' }); }
  const crs = ps.map(p => est(p.id).cr || ''), cr = crs.every(x => x === 'S' || x === 'NA') ? (crs.includes('S') ? 'S' : 'NA') : '';
  if ((est(volId).cr || '') !== cr) await gravaEtapa(volId, 'cr', cr, { origem: 'pecas' });
}
// "desmontado em 3 · 1/3 na doca": a etapa mais adiantada que alguma peça já tem, e quantas a têm
function desmTxt(volId) {
  const ps = pecasDe(volId); if (!ps.length) return '';
  if (volAberto(volId)) return embTxt(embResumo([{ id: volId }]));   // ciclo 22j
  const k = [4, 3, 2, 1, 0].find(j => ps.some(p => est(p.id).c[j]));
  return (ps.every(ehVolEmb) ? embTxt({ n: ps.length }) : `desmontado em ${ps.length}`) + (k === undefined ? '' : ` · ${ps.filter(p => est(p.id).c[k]).length}/${ps.length} ${ROT_ETAPAS[k].toLowerCase()}`);
}
const apCod = () => (String((S.meta.aparelho || {}).id || '').replace(/^AP-/, '').replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'X');
// a operação vira uma Atividade concluída (quem: o conferente; quando: agora), ligada às unidades
async function opAtividade(tipo, txt, tags, ids, op) {
  const id = diId('ativ'), t = Date.now(), conf = S.meta.conferente || '';
  await setDiario('ativ', id, { tipo, txt, tags, grupo: null, sala: '', sala_det: '', sala_nome: '', quem_pessoa: '', quem_pessoas: [QUEM_CONF], quem_nomes: [conf], quem_livre: '', quem: conf,
    ini: t, fim: t, dia_fim: isoDia(), sit: 'concluida', feito_conf: 1, interno: 0, conclui_preparado: 0, unid_op: { op, unid: ids }, apagado: 0, dia: isoDia() }, 'atividade concluída', txt);
  return id;
}
// desmontar: pecas = [{ desc, cod_md, peso, dim }] (N ≥ 2). Devolve os ids das peças.
async function desmontar(it, pecas) {
  podeRegistrar();
  if (unDe(it.id)) { toast('Só um volume do edital pode ser desmontado'); return null; }
  if (caixaDe(it.id)) { toast(`${it.vol || it.id} está na ${caixaDe(it.id)}: abra a caixa antes`); return null; }
  if (desmontado(it.id)) { toast(volAberto(it.id) ? 'Equipamento aberto: use "＋ Volume"' : 'Este volume já está desmontado'); return null; }
  const N = pecas.length; if (N < 2) { toast('Desmontar: pelo menos 2 peças'); return null; }
  const e = est(it.id), ids = pecas.map((_, k) => `${it.id}-P${k + 1}`), t = Date.now(), por = S.meta.conferente || '';
  const aid = await opAtividade('separar', `Desmontagem de ${it.tag} · ${it.vol || it.id} (${it.id}) em ${N} peças: ${pecas.map((p, k) => `peça ${k + 1}${p.desc ? ' – ' + p.desc.trim() : ''}`).join('; ')}`, [it.tag], ids, 'desmontar');
  for (let k = 0; k < N; k++) {
    const p = pecas[k];
    await salvarUnid({ id: ids[k], tipo: 'peca', pai: it.id, n: k + 1, N, desc: (p.desc || '').trim(), cod_md: (p.cod_md || '').trim(), peso: +p.peso || null, dim: (p.dim || '').trim(),
      sit: 'ativa', criado: t, por, ativ: aid, c0: [...e.c], cr0: e.cr || '' }, 'peça criada', `${k + 1} de ${N} de ${it.id}`);
    // herda as etapas já feitas; a hora de cada uma é a do volume (horasEtapas: origem "herdada")
    const ne = { ...novoEstado(ids[k]), c: [...e.c], cr: e.cr || '', cr_ts: e.cr_ts || 0, cr_por: e.cr_por || '', enc: e.enc || '', onde: e.onde || '', ts: t };
    S.estado.set(ids[k], ne); await DB.put('estado', ne);
    for (let j = 0; j < 5; j++) if (e.c[j]) await log('item', ids[k], ETAPAS[j], 1, { origem: 'herdada', de: it.id });
  }
  await setEstado(it.id, { desm: N }, 'desmontado', `${N} peças`, { ativ: aid });
  return ids;
}
async function juntarPecas(it, sem = false) {
  const ps = pecasDe(it.id); if (!ps.length) return false;
  const presas = ps.filter(p => caixaDe(p.id));
  if (presas.length) { toast(`${presas.map(p => `${p.id} (na ${caixaDe(p.id)})`).join(', ')}: abra a caixa antes`); return false; }
  if (!sem && !confirm(`Juntar as ${ps.length} peças de volta em ${it.vol || it.id}?\nO volume volta a andar inteiro, com as etapas que TODAS as peças têm.`)) return false;
  await sincVolume(it.id);
  const aid = await opAtividade('organizar', `Peças ${ps.map(p => p.id).join(', ')} juntadas de volta em ${it.tag} · ${it.vol || it.id} (${it.id})`, [it.tag], ps.map(p => p.id), 'juntar');
  for (const p of ps) await salvarUnid({ ...p, sit: 'juntada', juntada_em: Date.now(), ativ_juntar: aid }, 'peça juntada', it.id);
  await setEstado(it.id, { desm: 0 }, 'juntado', `${ps.length} peças`, { ativ: aid });
  return true;
}
// caixa: ids = volumes inteiros e / ou peças (de um ou mais equipamentos). o = { rotulo, cod_md, final (já é a embalagem final: Crated = sim) }
async function criarCaixa(ids, o = {}) {
  podeRegistrar();
  ids = [...new Set((ids || []).filter(Boolean))];
  if (!ids.length && !(o.itens || []).length) { toast('Escolha o que entra na caixa, ou escreva os itens'); return null; }
  const ruins = ids.filter(i => !itOuUn(i) || caixaDe(i) || desmontado(i) || (unDe(i) && unDe(i).tipo === 'caixa'));
  if (ruins.length) { toast(`Não entram: ${ruins.join(', ')} (já em caixa, desmontado ou é caixa)`); return null; }
  const seq = await proxSeq('cxSeq'), id = `CX-T-${apCod()}-${p2(seq)}`, its = ids.map(itOuUn), tags = [...new Set(its.length ? its.map(x => x.tag) : o.tags || [])].sort();
  // a caixa começa com as etapas que TODO o conteúdo já tem (a que não se aplica a ninguém fica de fora)
  const c = [0, 1, 2, 3, 4].map(k => { const ap = its.filter(x => aplicaK(x, k)); return ap.length && ap.every(x => est(x.id).c[k]) ? 1 : 0; });
  if (!ids.length) c[0] = 1;   // ciclo 22j: só itens soltos – quem cria está com eles na mão
  // ciclo 22g (item 1c): já respondido "faz parte de" para o equipamento hoje → a caixa entra no registro do dia da atividade, sem atividade nova do conferente
  const txtCx = `Caixa ${id}${o.rotulo ? ` "${o.rotulo.trim()}"` : ''}: contém ${[...ids, ...(o.itens || []).map(itemTxt)].join(', ')}`, M = fpMem(), memA = tags.length === 1 && M.tag[tags[0]] && M.tag[tags[0]] !== 'nao' && atAndamento(diReg()[M.tag[tags[0]]] || {}) ? diReg()[M.tag[tags[0]]] : null;
  const aid = memA ? memA.id : await opAtividade('embalar', txtCx, tags, [id, ...ids], 'caixa');
  const lCx = { txt: txtCx, unid: [id, ...ids], op: 'caixa', caixa: id };
  if (memA) { await addLanc(memA, isoDia(), lCx); toast(`→ registro do dia: ${atRot(memA)}`); }
  else if (tags.length === 1) fazParte(tags[0], lCx, async aid2 => { const u = unDe(id); if (u) await salvarUnid({ ...u, ativ: aid2 }, 'caixa: faz parte de', aid2); await setDiario('ativ', aid, { apagado: 1, faz_parte: aid2 }, 'faz parte de', aid2); });
  await salvarUnid({ id, tipo: 'caixa', rotulo: (o.rotulo || '').trim(), cod_md: (o.cod_md || '').trim(), filhos: ids, tags, itens: o.itens || [], sit: 'fechada', criado: Date.now(), por: S.meta.conferente || '', ativ: aid }, 'caixa criada', ids.join(', ') || `${(o.itens || []).length} item(ns)`);
  const ne = { ...novoEstado(id), c, ts: Date.now() }; S.estado.set(id, ne); await DB.put('estado', ne);
  for (let k = 0; k < 5; k++) if (c[k]) await log('item', id, ETAPAS[k], 1, { origem: 'caixa_criada', ativ: aid });
  if (o.final) await etapaUM(id, 'cr', 'S', { origem: 'caixa_criada', ativ: aid });
  return id;
}
async function abrirCaixa(id, sem = false) {
  const u = unDe(id); if (!u || u.tipo !== 'caixa' || UN_FORA.includes(u.sit)) return false;
  if (!sem && !confirm(`Abrir a ${rotUn(u)}?\nO conteúdo (${(u.filhos || []).length}) volta a andar sozinho, com as etapas que a caixa tem.`)) return false;
  const e = est(id);
  for (const f0 of u.filhos || []) {
    const f = idReal(f0);
    for (let k = 0; k < 5; k++) if (e.c[k] && !est(f).c[k]) await etapaUM(f, k, 1, { origem: 'caixa', caixa: id });
    if (e.cr && !est(f).cr) await etapaUM(f, 'cr', e.cr, { origem: 'caixa', caixa: id });
  }
  const aid = await opAtividade('organizar', `Caixa ${rotUn(u)} aberta: ${(u.filhos || []).join(', ')} voltam a andar sozinhos`, u.tags || [], [id, ...(u.filhos || [])], 'abrir');
  await salvarUnid({ ...u, sit: 'aberta', aberta_em: Date.now(), ativ_abrir: aid }, 'caixa aberta', (u.filhos || []).length);
  return true;
}
// pacote de dados com caixa numerada no PC (alias = o id provisório deste aparelho): o estado e o registro passam para o id definitivo
async function migrarCaixasProvisorias() {
  if (espelho() || !S.seed) return 0; let n = 0;
  for (const u of S.seed.unidades || []) for (const a of u.alias || []) {
    const loc = unLocal()[a], e = S.estado.get(a);
    if (!loc && !e) continue;
    if (e) { if (!S.estado.get(u.id)) { const ne = { ...e, id: u.id }; S.estado.set(u.id, ne); await DB.put('estado', ne); } S.estado.delete(a); await DB.del('estado', a); }
    if (loc) { const L = { ...unLocal() }; delete L[a]; L[u.id] = { ...(L[u.id] || {}), ...loc, id: u.id, alias: [...new Set([...(u.alias || []), a])] }; S.meta.unidades = L; await DB.put('meta', L, 'unidades'); }
    await DB.put('eventos', { ts: Date.now(), tipo: 'sistema', id: u.id, campo: 'caixa renumerada', valor: `${a} → ${u.id}`, exportado: 0 }); n++;
  }
  if (n) S.unVer = (S.unVer || 0) + 1;
  return n;
}
// nota curta num volume / unidade (item 7): fica no estado (notas), com hora e quem
async function notaUM(it, txt) {
  if (txt == null) txt = prompt(`Nota curta – ${it.tag} · ${it.vol || it.id}`, '');
  txt = String(txt || '').trim(); if (!txt) return false;
  const e = est(it.id); await setEstado(it.id, { notas: [...(e.notas || []), { ts: Date.now(), txt: txt.slice(0, 300), por: S.meta.conferente || '' }] }, 'nota', txt.slice(0, 200));
  toast('Nota registrada'); return true;
}
// ---- telas
const ET_OPC = [['', 'nenhuma'], ['1', 'Preparado'], ['2', 'Movimentação vertical'], ['3', 'Na doca'], ['cr', 'Crated']];
const nomeK = k => (k === 'cr' ? 'Crated' : ROT_ETAPAS[k]);
// ciclo 22e (item 11): o mesmo texto do RDA (tools/rda.py junto_txt)
const juntoTxt = n => (n === 1 ? '1 volume lançado junto – não observado' : `${n} volumes lançados juntos – não observados`);
function etapasTxt(it, H) {   // "Conferido 03/12 10:02 · Preparado 04/12 09:15 (lançada junto)"
  const e = est(it.id), t = (H && H.get(it.id)) || [0, 0, 0, 0, 0], quem = k => (e.por || {})[k] || '';
  const l = [0, 1, 2, 3, 4].filter(k => e.c[k]).map(k => `${ROT_ETAPAS[k]}${t[k] ? ' ' + kbDataApp(t[k]) : ''}${quem(k) ? ' (' + quem(k) + ')' : ''}${(e.orig || {})[k] === 'lancada_junto' ? ' (lançada junto – não observada)' : ''}`);
  if (e.cr === 'S') l.push(`Crated${e.cr_ts ? ' ' + kbDataApp(e.cr_ts) : ''}${(e.orig || {}).cr === 'lancada_junto' ? ' (lançada junto – não observada)' : ''}`);
  return l.join(' · ') || 'nenhuma etapa registrada';
}
const kbDataApp = ts => { const d = new Date(ts); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
function secUnidades(it, redesenha) {   // na ficha do volume do edital
  const cx = caixaDe(it.id), ps = pecasDe(it.id), e = est(it.id);
  const box = h('fieldset', { class: 'um-sec', id: 'secUnid', 'data-unid': it.id }, h('legend', {}, 'Unidades de movimentação'));
  if (cx) box.append(h('p', {}, `📦 Este volume está na ${rotUn(unDe(cx))} – anda com a caixa. `, h('button', { type: 'button', class: 'mini', id: 'btnVerCaixa', onclick: () => fichaUM(cx) }, 'ver a caixa')));
  else if (ps.length) {
    box.append(h('p', { id: 'umDesm', 'data-desm': ps.length }, `🔧 ${desmTxt(it.id)} – ${volAberto(it.id) ? 'enquanto aberto, o volume do edital não avança de etapa.' : 'as etapas do volume são as que todas as peças têm.'}`),
      h('div', { class: 'um-lista' }, ps.map(p => h('button', { type: 'button', class: 'chip', 'data-umpeca': p.id, onclick: () => fichaUM(p.id) }, `${rotUn(p)} · ${ehVolEmb(p) ? EMB_ROT[embDe(p)] : Q_NOME[etAtual(unIt(p))] || ''}`))),
      volAberto(it.id) ? h('button', { type: 'button', class: 'mini primary', id: 'btnAddVol', onclick: () => formVolume(it) }, '＋ Volume') : null,
      h('button', { type: 'button', class: 'mini', id: 'btnJuntar', onclick: async () => { if (await juntarPecas(it)) { toast('Peças juntadas: o volume volta a andar inteiro'); redesenha(); } } }, '↺ Juntar as peças de volta'));
  } else if (!e.fora && !e.diverg) box.append(h('div', { class: 'di-form' },
    h('button', { type: 'button', class: 'mini primary', id: 'btnAddVol', onclick: () => formVolume(it) }, '＋ Volume'),
    h('button', { type: 'button', class: 'mini', id: 'btnDesmontar', onclick: () => formDesmontar(it) }, '🔧 Desmontar em peças'),
    h('button', { type: 'button', class: 'mini', id: 'btnPorCaixa', onclick: () => formCaixa([it.id], [it.tag]) }, '📦 Pôr numa caixa')));
  const nt = e.notas || []; if (nt.length) box.append(h('div', { class: 'um-notas', id: 'umNotas' }, nt.map(n => h('div', {}, `📝 ${diHora(n.ts)} ${n.txt}${n.por ? ' – ' + n.por : ''}`))));
  return box;
}
async function fichaUM(id) {
  const u = unDe(idReal(id)); if (!u) return;
  const it = unIt(u), e = est(u.id), H = await horasEtapas(), fotosBox = h('div', { class: 'thumbs' }), fora = UN_FORA.includes(u.sit), cx = caixaDe(u.id);
  for (const fid of e.fotos || []) { const f = await DB.get('fotos', fid); if (f && !f.desc) fotosBox.append(thumb(f, true)); }
  const volta = () => fichaUM(u.id);
  const corpo = h('div', { class: 'ficha', id: 'fichaUM', 'data-um': u.id },
    h('h2', {}, u.tipo === 'caixa' ? `📦 ${rotUn(u)}` : ehVolEmb(u) ? `📦 ${it.tag} · ${rotUn(u)}` : `🔧 ${rotUn(u)}`),
    h('p', { class: 'sub' }, [u.tipo === 'peca' ? `${ehVolEmb(u) ? `${u.id} · ${u.N ? `equipamento fechado em ${u.N}` : 'equipamento aberto'} · do volume` : 'peça do volume'} ${u.pai} (${it.tag} · ${(S.byId.get(u.pai) || {}).vol || ''})` : `equipamentos: ${(u.tags || []).join(', ')}`,
      u.alias && u.alias.length ? `id provisório: ${u.alias.join(', ')}` : '', u.criado ? `criada ${kbDataApp(u.criado)}${u.por ? ' · ' + u.por : ''}` : '', fora ? `situação: ${u.sit}` : ''].filter(Boolean).join(' · ')),
    ehVolEmb(u) && !fora ? h('div', { class: 'di-seg', id: 'umSit', 'data-sit': embDe(u) }, Object.keys(EMB_ROT).map(k => h('button', { type: 'button', class: 'chip' + (embDe(u) === k ? ' on' : ''), 'data-sitvol': k, title: EMB_AJ[k], disabled: !!cx, 'aria-pressed': String(embDe(u) === k),
      onclick: async () => { if (await sitVolume(u.id, k)) { toast(`${rotV(u)}: ${EMB_ROT[k]}`); volta(); } } }, EMB_ROT[k]))) : null,
    ehVolEmb(u) || u.tipo === 'caixa' ? h('div', { id: 'umItens', 'data-n': nItens(u) }, h('b', {}, `Itens (${nItens(u)})`), nItens(u) ? h('ul', {}, u.itens.map(i => h('li', {}, itemTxt(i)))) : h('small', { class: 'sub' }, ' nenhum item')) : null,
    ehVolEmb(u) && (u.peso || u.dim) ? h('p', { class: 'sub' }, [u.peso ? `${u.peso} kg` : '', u.dim].filter(Boolean).join(' · ')) : null,
    (u.hist || []).length ? h('details', {}, h('summary', {}, 'Histórico'), h('div', { id: 'umHist' }, u.hist.map(x => h('div', { class: 'sub' }, `${kbDataApp(x.ts)} ${({ criado: 'criado', sit: 'situação', fechar: 'equipamento fechado', reabrir: 'equipamento reaberto', cancelado: 'cancelado' })[x.a] || x.a}${x.v ? `: ${EMB_ROT[x.v] || x.v}` : ''}${x.por ? ' – ' + x.por : ''}`)))) : null,
    h('p', { class: 'sub', id: 'umEtapas' }, etapasTxt(it, H)),
    cx ? h('p', {}, `📦 Na ${rotUn(unDe(cx))} – anda com a caixa. `, h('button', { type: 'button', class: 'mini', onclick: () => fichaUM(cx) }, 'ver a caixa')) : null,
    u.tipo === 'caixa' ? h('div', { class: 'um-lista', id: 'umConteudo' }, h('b', {}, `Conteúdo (${(u.filhos || []).length})`), (u.filhos || []).map(f0 => { const f = idReal(f0), x = itOuUn(f);
      return h('button', { type: 'button', class: 'chip', 'data-umfilho': f, onclick: () => (unDe(f) ? fichaUM(f) : x && ficha(x)) }, `${f}${x ? ' · ' + x.tag + ' · ' + (x.vol || '') : ''}`); })) : null,
    !fora && !cx ? linhaItem(it) : null,
    h('div', { class: 'fotos' }, h('b', {}, 'Fotos (etiqueta visível)'), fotosBox,
      fora ? null : h('label', { class: 'btn' }, '📷 Foto', h('input', { type: 'file', accept: 'image/*', capture: 'environment', multiple: true, hidden: true, id: 'umFotoIn',
        onchange: async ev => { for (const f of ev.target.files) { const fo = await addFoto(f, it); fotosBox.append(thumb(fo, true)); } ev.target.value = ''; } }))),
    (e.notas || []).length ? h('div', { class: 'um-notas' }, e.notas.map(n => h('div', {}, `📝 ${diHora(n.ts)} ${n.txt}${n.por ? ' – ' + n.por : ''}`))) : null,
    h('div', { class: 'acts' },
      ehVolEmb(u) && !fora && !u.N ? h('button', { type: 'button', id: 'btnUmEditar', onclick: () => formVolume(S.byId.get(u.pai), u) }, '✎ Editar volume e itens') : null,
      ehVolEmb(u) && !fora && !u.N && !cx ? h('button', { type: 'button', id: 'btnUmCancelar', onclick: async () => { if (await cancelarVolume(u.id)) { toast('Volume cancelado'); fecharModal(); refrescar(); } } }, '🚫 Cancelar volume') : null,
      u.tipo === 'caixa' && !fora ? h('button', { type: 'button', id: 'btnUmItens', onclick: () => formItensCaixa(u, volta) }, '✎ Itens da caixa') : null,
      fora ? null : h('button', { type: 'button', id: 'btnUmNota', onclick: async () => { if (await notaUM(it)) volta(); } }, '📝 Nota'),
      u.tipo === 'caixa' && !fora ? h('button', { type: 'button', id: 'btnAbrirCaixa', onclick: async () => { if (await abrirCaixa(u.id)) { toast('Caixa aberta: o conteúdo volta a andar sozinho'); volta(); } } }, '📭 Abrir a caixa') : null,
      u.tipo === 'peca' && !fora && !cx ? h('button', { type: 'button', id: 'btnUmCaixa', onclick: () => formCaixa([u.id], [it.tag]) }, '📦 Pôr numa caixa') : null,
      h('button', { type: 'button', class: 'primary', id: 'btnUmFechar', onclick: () => { fecharModal(); refrescar(); } }, 'Fechar')));
  modal(corpo);
}
function formDesmontar(it) {
  const nIn = h('input', { type: 'number', id: 'dmN', min: 2, max: 40, value: 2 }), linhas = h('div', { id: 'dmPecas' });
  const desenha = () => { const n = Math.max(2, Math.min(40, +nIn.value || 2)), ant = [...linhas.querySelectorAll('[data-dmp]')].map(d => ({ desc: d.querySelector('.dmDesc').value, md: d.querySelector('.dmMd').value, peso: d.querySelector('.dmPeso').value, dim: d.querySelector('.dmDim').value, f: d.querySelector('.dmFoto').files }));
    linhas.innerHTML = '';
    for (let k = 0; k < n; k++) { const a = ant[k] || {};
      const foto = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'dmFoto', 'data-dmfoto': k + 1 });
      linhas.append(h('div', { class: 'di-l', 'data-dmp': k + 1 }, h('b', {}, `Peça ${k + 1} de ${n}`),
        h('input', { type: 'text', class: 'dmDesc', maxlength: 80, placeholder: 'descrição curta', value: a.desc || '' }),
        h('input', { type: 'text', class: 'dmMd', maxlength: 20, placeholder: 'nº MD (ex.: 4-1)', value: a.md || '' }),
        h('input', { type: 'number', class: 'dmPeso', min: 0, placeholder: 'kg (opcional)', value: a.peso || '' }),
        h('input', { type: 'text', class: 'dmDim', maxlength: 40, placeholder: 'dimensões (opcional)', value: a.dim || '' }),
        h('label', { class: 'mini' }, '📷 etiqueta ', foto))); } };
  nIn.oninput = desenha;
  const ok = async () => {
    const ds = [...linhas.querySelectorAll('[data-dmp]')], sem = ds.filter(d => !d.querySelector('.dmFoto').files.length).length;
    if (sem && !confirm(`${sem} peça(s) sem foto da etiqueta. Desmontar assim mesmo? (dá para pôr a foto depois, na peça)`)) return;
    const ids = await desmontar(it, ds.map(d => ({ desc: d.querySelector('.dmDesc').value, cod_md: d.querySelector('.dmMd').value, peso: d.querySelector('.dmPeso').value, dim: d.querySelector('.dmDim').value })));
    if (!ids) return;
    for (let k = 0; k < ids.length; k++) for (const f of ds[k].querySelector('.dmFoto').files) await addFoto(f, unIt(unDe(ids[k])));
    toast(`${it.vol || it.id}: desmontado em ${ids.length} peças`); fecharModal(); refrescar();
  };
  modal(h('div', { class: 'ficha', id: 'formDesmontar', 'data-vol': it.id }, h('h2', {}, `🔧 Desmontar · ${it.tag} · ${it.vol || it.id}`),
    h('p', { class: 'sub' }, `Cada peça vira uma unidade de movimentação (${it.id}-P1, -P2…), herda as etapas já feitas (${etapasTxt(it)}) e daí anda sozinha. O volume do edital continua um só: fica "desmontado em N" e só embarca quando todas as peças embarcarem.`),
    h('label', {}, 'Nº de peças ', nIn), linhas,
    h('div', { class: 'acts' }, h('button', { type: 'button', onclick: fecharModal }, 'Cancelar'), h('button', { type: 'button', class: 'primary', id: 'btnDmOk', onclick: ok }, '🔧 Desmontar'))));
  desenha();
}
// ciclo 22j – ＋ Volume (criar) e editar volume. pre = { cod_md, desc, itens, fotos (arquivos), emb }
function formVolume(it, u = null, pre = {}) {
  const nao = u ? '' : podeVolume(it); if (nao) { toast(nao); return; }
  const v = u || pre, L = listaItens(v.itens), cod = h('input', { type: 'text', id: 'vlCod', maxlength: 20, placeholder: 'ex.: 3-1', value: v.cod_md || '', autocomplete: 'off' }), desc = h('input', { type: 'text', id: 'vlDesc', maxlength: 80, placeholder: 'descrição curta', value: v.desc || '' });
  const peso = h('input', { type: 'number', id: 'vlPeso', min: 0, placeholder: 'kg (opcional)', value: v.peso || '' }), dim = h('input', { type: 'text', id: 'vlDim', maxlength: 40, placeholder: 'dimensões (opcional)', value: v.dim || '' });
  let sit = u ? embDe(u) : pre.emb || 'prep', indo = false; const pend = [...(pre.fotos || [])], nF = h('span', { id: 'vlNFotos' }, ''), conta = () => { nF.textContent = pend.length ? ` ${pend.length} foto(s) a guardar` : ''; };
  const seg = h('div', { class: 'di-seg', id: 'vlSit' }), dSeg = () => { seg.innerHTML = ''; for (const k of Object.keys(EMB_ROT)) seg.append(h('button', { type: 'button', class: 'chip' + (sit === k ? ' on' : ''), 'data-vlsit': k, title: EMB_AJ[k], onclick: () => { sit = k; dSeg(); } }, EMB_ROT[k])); };
  const foto = (id, rot) => h('label', { class: 'btn mini' }, rot, h('input', { type: 'file', accept: 'image/*', capture: 'environment', multiple: true, hidden: true, id, onchange: ev => { pend.push(...ev.target.files); ev.target.value = ''; conta(); } }));
  dSeg(); conta();
  const ok = async () => {
    if (indo) return; indo = true;
    try {
      const o = { cod_md: cod.value, desc: desc.value, itens: L.valor(), peso: peso.value, dim: dim.value }; let id = u && u.id;
      if (u) { if (!await editarVolume(u.id, o)) return; await sitVolume(u.id, sit); } else { id = await criarVolume(it, { ...o, emb: sit }); if (!id) return; }
      for (const f of pend) await addFoto(f, unIt(unDe(id)));
      toast(`${it.tag} · ${rotV(unDe(id))}: ${u ? 'guardado' : 'volume criado'}`); fecharModal(); refrescar();
    } finally { indo = false; }
  };
  modal(h('div', { class: 'ficha', id: 'formVolume', 'data-vol': it.id, 'data-un': u ? u.id : '' }, h('h2', {}, `${u ? '✎' : '＋'} Volume · ${it.tag}${u ? ' · ' + rotV(u) : ''}`),
    h('p', { class: 'sub' }, 'Um volume de embalagem por vez, sem dizer o total: o equipamento fica aberto até "Fechar equipamento". O volume do edital continua um só.'),
    h('div', { class: 'grid' }, h('label', {}, 'Nº do cliente ', cod), h('label', {}, 'Descrição ', desc), h('label', {}, 'Peso ', peso), h('label', {}, 'Dimensões ', dim)),
    L.el, h('b', {}, 'Situação'), seg, h('p', { class: 'sub' }, 'Só "caixa fechada" marca Crated. Filme, palete e cinta são "embalado".'),
    h('div', { class: 'fotos' }, h('b', {}, 'Fotos'), foto('vlFotoVol', '📷 Volume'), foto('vlFotoEtq', '📷 Etiqueta do cliente'), foto('vlFotoPlq', '📷 Plaqueta'), nF),
    h('div', { class: 'acts' }, h('button', { type: 'button', onclick: () => (u ? fichaUM(u.id) : fecharModal()) }, 'Cancelar'), h('button', { type: 'button', class: 'primary', id: 'btnVlOk', onclick: ok }, u ? 'Guardar' : '＋ Criar volume'))));
}
function formItensCaixa(u, volta) {
  const L = listaItens(u.itens);
  modal(h('div', { class: 'ficha', id: 'formItensCaixa' }, h('h2', {}, `✎ Itens da ${rotUn(u)}`), L.el,
    h('div', { class: 'acts' }, h('button', { type: 'button', onclick: volta }, 'Cancelar'), h('button', { type: 'button', class: 'primary', id: 'btnItOk', onclick: async () => {
      const v = L.valor(); if (!v.length && !(u.filhos || []).length) { toast('Caixa sem unidade dentro precisa de pelo menos um item'); return; }
      await salvarUnid({ ...unDe(u.id), itens: v }, 'itens da caixa', `${v.length} item(ns)`); toast('Itens guardados'); volta(); } }, 'Guardar'))));
}
// "Fechar equipamento": mostra os volumes, avisa os que não estão com caixa fechada e fixa o total
function formFecharEquip(tag) {
  const ps = itensDoEquip(tag).filter(i => volAberto(i.id)).flatMap(i => pecasDe(i.id)), falta = ps.filter(p => embDe(p) !== 'fechada'); if (!ps.length) { toast('Equipamento sem volume aberto'); return; }
  modal(h('div', { class: 'ficha', id: 'formFechar', 'data-tag': tag }, h('h2', {}, `🔒 Fechar equipamento · ${tag}`), h('p', {}, 'O total fica fixo em ', h('b', { id: 'fcN' }, String(ps.length)), ps.length === 1 ? ' volume:' : ' volumes:'),
    h('div', { class: 'um-lista-v', id: 'fcLista' }, ps.map(p => h('div', { class: 'di-l', 'data-fcvol': p.id }, h('b', {}, rotUn(p)), ` · ${EMB_ROT[embDe(p)]} · ${nItensTxt(p)}`))),
    falta.length ? h('p', { class: 'aviso-pula', id: 'fcAviso' }, `⚠ ${falta.length} sem caixa fechada: ${falta.map(p => `${rotV(p)} (${EMB_ROT[embDe(p)]})`).join(', ')}. Dá para fechar assim mesmo; a situação deles continua editável.`) : null,
    h('div', { class: 'acts' }, h('button', { type: 'button', onclick: fecharModal }, 'Cancelar'), h('button', { type: 'button', class: 'primary', id: 'btnFcOk', onclick: async () => { const n = await fecharEquip(tag); toast(`${tag}: fechado em ${n} volume${n === 1 ? '' : 's'}`); fecharModal(); refrescar(); } }, '🔒 Fechar equipamento'))));
}
// trava (ciclo 22j, item 6): o volume do edital que é o equipamento inteiro ("1 de 1 – equipamento completo") não vira caixa sem perguntar
const ehCompleto = id => { const it = S.byId.get(id); return !!it && !desmontado(id) && (ativos(itensDoEquip(it.tag)).length === 1 || /equipamento completo/i.test(it.vol || '')); };
function perguntaCompleto(it, inteiro, primeiro, voltar) {
  modal(h('div', { class: 'ficha', id: 'perguntaCompleto', 'data-vol': it.id }, h('h2', {}, `📦 ${it.tag} · ${it.vol || it.id}`),
    h('p', {}, 'É o equipamento inteiro nesta caixa, ou o 1º volume de vários?'),
    h('div', { class: 'acts' }, h('button', { type: 'button', onclick: voltar }, 'Cancelar'), h('button', { type: 'button', id: 'btnPcInteiro', onclick: inteiro }, 'Equipamento inteiro'), h('button', { type: 'button', class: 'primary', id: 'btnPcPrimeiro', onclick: primeiro }, '1º volume de vários'))));
}
function formCaixa(pre = [], tags0 = []) {
  let tags = [...new Set(tags0.filter(Boolean))]; const marc = new Set(pre);
  const lista = h('div', { id: 'cxLista' }), addT = h('input', { type: 'text', id: 'cxTagAdd', list: 'dlTags', placeholder: '+ equipamento (tag)', autocomplete: 'off' });
  const desenha = () => { lista.innerHTML = '';
    const cand = [...new Map(tags.flatMap(t => umsDoEquip(t)).filter(x => x.um !== 'caixa').map(x => [x.id, x])).values()];
    for (const id of pre) if (!cand.some(x => x.id === id) && itOuUn(id)) cand.unshift(itOuUn(id));
    if (!cand.length) lista.append(h('small', { class: 'sub' }, 'nenhuma unidade livre (fora de caixa) nestes equipamentos'));
    for (const x of cand) lista.append(h('label', { class: 'chk full', 'data-cxum': x.id }, h('input', { type: 'checkbox', 'data-cxchk': x.id, checked: marc.has(x.id), onchange: ev => { ev.target.checked ? marc.add(x.id) : marc.delete(x.id); } }), ` ${x.tag} · ${x.vol || x.id} `, h('small', { class: 'sub' }, `(${Q_NOME[etAtual(x)] || ''})`))); };
  const rot = h('input', { type: 'text', id: 'cxRotulo', maxlength: 30, placeholder: 'rótulo escrito na caixa (ex.: A, 1 de 2)' }), md = h('input', { type: 'text', id: 'cxMd', maxlength: 20, placeholder: 'nº MD (opcional)' });
  const fin = h('input', { type: 'checkbox', id: 'cxFinal' }), foto = h('input', { type: 'file', accept: 'image/*', capture: 'environment', id: 'cxFoto' });
  const L = listaItens([]);
  const criar = async itens => {
    const id = await criarCaixa([...marc], { rotulo: rot.value, cod_md: md.value, final: fin.checked, itens, tags }); if (!id) return;
    for (const f of foto.files) await addFoto(f, unIt(unDe(id)));
    toast(`${id}: caixa criada com ${marc.size ? `${marc.size} unidade(s)` : `${itens.length} item(ns)`} – o número definitivo (CX-nnn) vem do escritório`); fecharModal(); refrescar();
  };
  const ok = async () => {
    const itens = L.valor(), comp = [...marc].find(ehCompleto);
    if (!comp) return criar(itens);
    const it = S.byId.get(comp), r0 = rot.value.trim(), cod = md.value.trim() || (/^\d+\s*-\s*\d+$/.test(r0) ? r0 : '');
    perguntaCompleto(it, () => criar(itens), () => formVolume(it, null, { cod_md: cod, desc: r0 !== cod ? r0 : '', itens, fotos: [...foto.files], emb: fin.checked ? 'fechada' : 'prep' }), () => modal(tela));
  };
  const tela = h('div', { class: 'ficha', id: 'formCaixa' }, h('h2', {}, '📦 Criar caixa'),
    h('p', { class: 'sub' }, 'O que entra para de andar sozinho e passa a andar com a caixa (a etapa da caixa vale para o conteúdo). Pode misturar equipamentos, e pode ser só de itens soltos (lista abaixo). A caixa começa com as etapas que todo o conteúdo já tem.'),
    h('div', { class: 'di-form' }, addT, h('button', { type: 'button', id: 'btnCxTag', onclick: () => { const t = tagOk(addT.value); if (!t) { toast('Tag não encontrada'); return; } if (!tags.includes(t)) tags.push(t); addT.value = ''; desenha(); } }, '+ pôr')),
    lista, L.el, h('div', { class: 'grid' }, h('label', {}, 'Rótulo ', rot), h('label', {}, 'Nº MD ', md)),
    h('label', { class: 'chk full' }, fin, ' já é a embalagem final (marca "Crated" na caixa e no conteúdo)'), h('label', {}, '📷 foto da caixa (etiqueta) ', foto), tagsDl(),
    h('div', { class: 'acts' }, h('button', { type: 'button', onclick: fecharModal }, 'Cancelar'), h('button', { type: 'button', class: 'primary', id: 'btnCxOk', onclick: ok }, '📦 Criar caixa')));
  modal(tela); desenha();
}
// item 7: uma linha compacta por volume / unidade – próxima etapa, foto, nota; a ficha completa só ao expandir (▾)
function btnProx(it, ehAqui, redesenha) {
  const k = proxima(it);
  if (k >= 5) return h('span', { class: 'um-ok', 'data-umprox': '' }, '✔ embarcado');
  const naSala = k === 0 && !ehAqui;
  return h('button', { class: 'mini primary um-prox', 'data-umprox': it.id, 'data-k': k, disabled: naSala, title: naSala ? 'Conferir é presença física: abra a sala do volume' : `Marcar "${ROT_ETAPAS[k]}"`,
    onclick: async () => {
      if (!confirm(`Marcar "${ROT_ETAPAS[k]}" em ${it.tag} · ${it.vol || it.id}?\nRegistra ${S.meta.conferente || 'o conferente'} e a hora de agora.`)) return;
      if (k === 0 && !unDe(it.id)) await toggleEtapa(it, 0); else await etapaUM(it.id, k, 1, { origem: 'andamento' });
      toast(`${it.vol || it.id}: ${ROT_ETAPAS[k]}`); redesenha(); } }, `→ ${ROT_CURTO[k]}`);
}
function linhaUM(it, ehAqui, redesenha, nivel = 0) {
  const e = est(it.id), u = it.u || null, cx = caixaDe(it.id), ps = u ? [] : pecasDe(it.id), ab = S.umAb || (S.umAb = new Set()), aberto = ab.has(it.id);
  const etq = foraEsc(it) ? 'fora do escopo' : divEsc(it) ? 'divergência' : Q_NOME[etAtual(it)] || '';
  const row = h('div', { class: 'um-l' + (nivel ? ' um-sub' : '') + (aberto ? ' on' : ''), 'data-um': it.id },
    h('span', { class: 'um-t', onclick: () => (u ? fichaUM(u.id) : ficha(it)) }, h('b', {}, it.vol || it.id), ' ', h('span', { class: 'pill um-et', 'data-umet': etq }, etq),
      ehVolEmb(u) ? [' ', h('span', { class: `pill um-emb ${embDe(u)}`, 'data-umemb': embDe(u) }, EMB_ROT[embDe(u)])] : null,
      u && (ehVolEmb(u) || nItens(u)) ? h('small', { class: 'sub', 'data-umnit': nItens(u) }, ` ${nItensTxt(u)}`) : null,
      (e.notas || []).length ? h('small', { class: 'sub' }, ` 📝${e.notas.length}`) : null, (e.fotos || []).length ? h('small', { class: 'sub' }, ` 📷${e.fotos.length}`) : null),
    foraEsc(it) || divEsc(it) ? h('span', {}) : cx ? h('span', { class: 'pill um-cx', 'data-umcx': cx }, `na ${cx}`) : ps.length ? h('span', { class: 'pill um-desm', 'data-umdesm': it.id }, desmTxt(it.id)) : btnProx(it, ehAqui, redesenha),
    h('label', { class: 'mini um-foto', title: 'Foto' }, '📷', h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, 'data-umfoto': it.id,
      onchange: async ev => { for (const f of ev.target.files) await addFoto(f, it); ev.target.value = ''; toast('Foto registrada'); redesenha(); } })),
    h('button', { class: 'mini um-nota', 'data-umnota': it.id, title: 'Nota curta', onclick: async () => { if (await notaUM(it)) redesenha(); } }, '📝'),
    h('button', { class: 'mini um-exp', 'data-umexp': it.id, 'aria-expanded': String(aberto), title: 'Ficha completa', onclick: () => { aberto ? ab.delete(it.id) : ab.add(it.id); redesenha(); } }, aberto ? '▴' : '▾'));
  const out = [row], emb = ps.length > 0 && ps.every(ehVolEmb);
  // ciclo 22j: os volumes de embalagem aparecem sempre (sem precisar do ▾), com ＋ Volume / Reabrir na linha do volume do edital
  if (!u && !cx && !foraEsc(it) && !divEsc(it) && !e.c[4]) {
    if (!ps.length || volAberto(it.id)) row.append(h('button', { class: 'mini um-addvol', 'data-addvol': it.id, title: 'Criar um volume de embalagem (sem pedir o total)', onclick: () => formVolume(it) }, '＋ Volume'));
    else row.append(h('button', { class: 'mini um-reabrir', 'data-reabreeq': it.id, title: 'Voltar o equipamento a aberto', onclick: async () => { if (await reabrirEquip(it)) { toast(`${it.tag}: reaberto`); redesenha(); } } }, '🔓 Reabrir'));
  }
  if (emb) for (const p of ps) out.push(...linhaUM(unIt(p), ehAqui, redesenha, nivel + 1));
  if (aberto) {
    if (!emb) for (const p of ps) out.push(...linhaUM(unIt(p), ehAqui, redesenha, nivel + 1));
    out.push(h('div', { class: 'um-det', 'data-umdet': it.id }, u ? h('button', { class: 'mini', onclick: () => fichaUM(u.id) }, 'abrir a ficha da unidade') : linhaItem(it, !ehAqui)));
  }
  return out;
}
// item 5: ao concluir uma atividade com equipamentos, qual etapa ela conclui e em quais unidades (a lista já marcada; desmarcar o que não foi)
function blocoConcluiEtapa(r, o = {}) {
  const v0 = r.conclui_etapa || (r.conclui_preparado ? '1' : '');   // nada é deduzido do tipo da atividade: o padrão é "nenhuma"
  const sel = h('select', { id: 'atConcluiEtapa' }, ET_OPC.map(([v, t]) => h('option', { value: v, selected: v === v0 }, t))), box = h('div', { id: 'atUMs' }), desm = new Set();
  const kDe = () => (sel.value === 'cr' ? 'cr' : sel.value === '' ? null : +sel.value);
  const cand = () => { const k = kDe(); if (k === null) return []; return [...new Map((r.tags || []).flatMap(t => umsDoEquip(t)).map(x => [x.id, x])).values()].filter(x => aplicaK(x, k)); };
  const desenha = () => { box.innerHTML = ''; const k = kDe(); if (k === null) return; const l = cand();
    box.append(h('b', {}, `${l.length} unidade(s) de movimentação – desmarque a que não foi`),
      ...l.map(x => { const ja = k === 'cr' ? est(x.id).cr === 'S' : !!est(x.id).c[k], pu = pularia(x, k);
        return h('label', { class: 'chk full', 'data-atum': x.id }, h('input', { type: 'checkbox', 'data-atumchk': x.id, checked: !desm.has(x.id), onchange: ev => { ev.target.checked ? desm.delete(x.id) : desm.add(x.id); } }),
          ` ${x.tag} · ${x.vol || x.id}`, h('small', { class: pu.length && !ja ? 'aviso-pula' : 'sub', 'data-atpula': pu.length && !ja ? pu.join(',') : '' }, ja ? ' (já feita)' : pu.length ? ` ⚠ pula: ${pu.map(j => ROT_ETAPAS[j]).join(', ')}` : '')); })); };
  sel.onchange = desenha; desenha();
  const el = h('fieldset', { class: 'at-etapa', id: 'atEtapaBox' }, h('legend', {}, o.regDia ? 'Volumes com a etapa alcançada hoje (opcional)' : 'Esta atividade conclui qual etapa?'), h('label', {}, 'Etapa ', sel),
    h('p', { class: 'sub' }, 'Escolha explícita (nada é deduzido do tipo). Embarcado fica fora: vem do registro da carga. Reabrir a atividade não desmarca etapa; desmarcar é na ficha.'), box);
  // aplica: devolve { k, ids, junto } ou null (nenhuma); false = cancelado
  const aplicar = async (r2, tFim) => {
    const k = kDe(); if (k === null) return null;
    const alvo = cand().filter(x => !desm.has(x.id)), pul = alvo.filter(x => !(k === 'cr' ? est(x.id).cr === 'S' : est(x.id).c[k]) && pularia(x, k).length);
    let junto = false;
    if (pul.length) junto = perguntaPula(pul, k);
    for (const x of alvo) {
      if (junto) for (const j of pularia(x, k)) await etapaUM(x.id, j, 1, { origem: 'lancada_junto', ativ: r2.id, h_ref: tFim });
      await etapaUM(x.id, k, k === 'cr' ? 'S' : 1, { origem: 'atividade', ativ: r2.id, h_ref: tFim });
    }
    if (!o.regDia) await setDiario('ativ', r2.id, { conclui_etapa: sel.value, conclui_unid: alvo.map(x => x.id), conclui_junto: junto ? 1 : 0 }, 'atividade conclui etapa', `${nomeK(k)}: ${alvo.length}`);
    return { k, ids: alvo.map(x => x.id), junto, nJunto: junto ? pul.length : 0 };
  };
  return { el, aplicar, sel };
}
// vista do equipamento: camada por cima do que estiver aberto (aba Equipamentos ou painel da sala)
function abrirEquip(tag) {
  const novo = !S.eqSel; S.eqSel = tag;
  if (novo) empilhar('vista', fecharVistaJa);
  renderVista();
}
function fecharVistaJa() { S.eqSel = null; const v = $('#vista'); v.classList.remove('on'); v.innerHTML = ''; if (S.painel) renderPainel(); else render(); }
function fecharVista() { if (!desempilhar('vista')) fecharVistaJa(); }
function renderVista() {
  const tag = S.eqSel; const v = $('#vista'); if (!tag) return;
  const ant = v.querySelector('.pbody'); const rol = ant && v.dataset.tag === tag ? ant.scrollTop : 0; v.dataset.tag = tag;
  v.innerHTML = '';
  const its = itensDoEquip(tag); const eq = S.seed.equips.find(e => e.tag === tag) || {}; const at = ativos(its);
  const aqui = idAtual(); const sAqui = aqui ? salaPorId(aqui) : null;
  const peso = its.reduce((a, i) => a + (Number(i.peso) || 0), 0); const semPeso = its.filter(i => !i.peso).length;
  const head = h('div', { class: 'phead' },
    h('div', {}, h('button', { class: 'voltar', id: 'btnVoltarVista', onclick: fecharVista }, '← Voltar'),
      h('h2', {}, `${tag} · ${eq.nome || (its[0] || {}).equip || ''}`),
      h('div', { class: 'sub', id: 'vistaSub' }, [eq.lote || (its[0] || {}).lote, eq.porte, `${its.length} volume${its.length === 1 ? '' : 's'}`, `${conferidos(its)}/${at.length} conferidos`,
        peso ? `peso total ${peso.toLocaleString('pt-BR')} kg${semPeso ? ` (${semPeso} sem peso)` : ''}` : null,
        eq.dia_caminhao ? `🚚 ${eq.dia_caminhao.split('-').reverse().join('/')}` : null, eq.book ? `book ${eq.book}` : null].filter(Boolean).join(' · ')),
      h('div', { class: 'sub' }, barraEtapas(its), ` ${situacaoEquip(its)}`, saidaParcial(its) ? h('span', { class: 'tag-parcial', id: 'vistaParcial' }, saidaParcial(its)) : null)),
    h('div', { class: 'pact' },
      h('button', { class: 'bt-diario', 'data-diario': '1', title: 'Diário de hoje', 'aria-label': 'Diário de hoje', onclick: abrirDiario }, '📓'),
      at.length > 1 || (at.length && pecasDe(at[0].id).length > 1) ? btnVarios(() => (its.some(i => desmontado(i.id)) ? { titulo: tag, its: [...its.filter(i => !desmontado(i.id)), ...its.filter(i => desmontado(i.id)).flatMap(i => pecasDe(i.id).map(p => unIt(p)))] } : { titulo: tag, its }), 'equip') : null,
      at.length ? h('button', { class: 'fora-btn', id: 'btnForaEquip', title: ESC().rotulo_fora, onclick: () => loteFora(tag, its) }, '⊘ Fora do escopo (equipamento inteiro)') : null,
      h('button', { class: 'x', onclick: fecharVista, 'aria-label': 'Fechar' }, '✕')));
  const body = h('div', { class: 'pbody' });
  body.append(secSN(tag));
  if (c22('vol')) {   // ciclo 22d (item 8): as caixas com unidades deste equipamento e o botão de criar caixa
    const cxs = caixasAtivas().filter(u => (u.filhos || []).some(f => { const x = itOuUn(idReal(f)); return x && x.tag === tag; }) || (!(u.filhos || []).length && (u.tags || []).includes(tag)));
    // ciclo 22j (itens 4 e 7): estado do equipamento no crating
    const rE = embResumo(at), estE = !rE.n ? 'nao' : rE.ab ? 'aberto' : 'fechado';
    body.append(h('section', { class: 'grupo-sala um-emb-sec', id: 'vistaEmb', 'data-estado': estE, 'data-n': rE.n, 'data-k': rE.k }, h('div', { class: 'gs-head' }, h('b', {}, 'Embalagem (crating) '),
      h('span', { class: `pill um-est ${estE}`, id: 'vistaEmbTxt' }, estE === 'nao' ? 'não iniciado' : estE === 'aberto' ? embTxt(rE) : `fechado · ${embTxt(rE)} (${rE.k} com caixa fechada)`),
      rE.ab ? h('button', { class: 'mini primary', id: 'btnFecharEquip', onclick: () => formFecharEquip(tag) }, '🔒 Fechar equipamento') : null)));
    body.append(h('section', { class: 'grupo-sala um-caixas', id: 'vistaCaixas' }, h('div', { class: 'gs-head' }, h('b', {}, 'Caixas'), h('span', { class: 'sub' }, ` ${cxs.length}`),
      h('button', { class: 'mini', id: 'btnCriarCaixa', onclick: () => formCaixa([], [tag]) }, '📦 Criar caixa')), ...cxs.flatMap(u => linhaUM(unIt(u), false, renderVista))));
  }
  body.append(h('p', { class: 'sub regra' }, sAqui ? `Você está em ${rotuloSala(sAqui)}: só os volumes desta sala podem ser marcados aqui. Os das outras salas aparecem para consulta.`
    : 'Conferência é presença física, sala a sala: os volumes aparecem para consulta. Abra a sala ("Ir para a sala") para marcar.'));
  for (const g of resumoLocais(its, aqui)) {
    const lst = its.filter(i => ondeEsta(i).k === g.k); const ehAqui = !!aqui && (g.k === aqui || (aqui === '__SL__' && g.s && g.s.planta === 'SL'));
    const sec = h('section', { class: 'grupo-sala' + (ehAqui ? ' aqui' : ''), 'data-local': g.k },
      h('div', { class: 'gs-head' }, h('b', {}, g.rot), h('span', { class: 'sub' }, ` ${lst.length} volume${lst.length === 1 ? '' : 's'}`),
        ehAqui ? h('span', { class: 'pill vist' }, 'você está aqui')
          : g.s ? h('button', { class: 'mini primary', 'data-ir': g.k, onclick: () => irParaSala(g.s, tag) }, 'Ir para a sala →') : h('span', { class: 'sub' }, ' (sem sala na planta)')));
    if (c22('vol')) { for (const it of lst) sec.append(...linhaUM(it, ehAqui, renderVista)); body.append(sec); continue; }   // ciclo 22d (item 7): linha compacta por volume
    for (const it of lst) {
      const row = linhaItem(it, !ehAqui); const e = est(it.id); const o = salaOrigem(it);
      row.querySelector('.info').append(h('div', { class: 'meta orig' }, `origem ${o ? nomeLocal(o) : (it.sala || '—')} · agora ${g.rot}${g.informado ? ' (informado)' : ''} · ${PROX[proxima(it)]}`));
      if (e.fotos.length) { const tb = h('div', { class: 'thumbs mini-th' }); row.append(tb); for (const fid of e.fotos) DB.get('fotos', fid).then(fo => { if (fo && !fo.desc) tb.append(thumb(fo)); }); }
      sec.append(row);
    }
    body.append(sec);
  }
  v.append(head, body); v.classList.add('on'); body.scrollTop = rol;
}
// v1.9.0 – bloco do S/N na vista do equipamento: o dos documentos, o campo da plaqueta, a foto da plaqueta e o selo confere / DIVERGE
function secSN(tag) {
  const e = eqDe(tag);
  if (!e || !('sn_doc' in e)) return h('section', { class: 'sn-sec', id: 'secSN', 'data-sn': '' }, h('b', {}, 'Nº de série (S/N)'), h('p', { class: 'sub' }, snTem() ? 'Este equipamento não está na lista de equipamentos do pacote de dados.' : 'O pacote de dados deste aparelho ainda não traz o nº de série dos documentos. Importe o pacote novo (Resumo → "Importar pacote de dados").'));
  const k = snVerif(tag), r = snReg(tag);
  const inp = h('input', { type: 'text', id: 'inSN', value: r.sn || '', placeholder: 'o que está na plaqueta', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 80 });
  const gravar = async () => { const v = inp.value.trim(); if (v === (r.sn || '')) { toast('S/N da plaqueta sem mudança'); return; } await setSN(tag, v); refrescar(); const n = snVerif(tag); toast(v ? `S/N da plaqueta gravado – ${snTxt(tag, n)}` : 'S/N da plaqueta apagado'); };
  inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); gravar(); } });
  const th = h('span', { class: 'prep-th', id: 'snFotos' });
  for (const fid of (S.fotosPlaq.get(tag) || [])) DB.get('fotos', fid).then(fo => { if (!fo || fo.desc) return; const im = h('img', { alt: fid }); urlFoto(fid).then(u => { if (u) im.src = u; }); th.append(h('figure', { 'data-foto': fid }, im, acoesFoto(fid, () => renderVista()))); });
  const vols = ativos(itensDoEquip(tag)), vP = volDaPlaqueta(tag), selV = vols.length > 1 ? h('select', { id: 'snVol', title: 'De qual volume é a plaqueta' }, vols.map(i => h('option', { value: i.id, selected: i === vP }, i.vol || i.id))) : null;   // ciclo 22l: a foto fica ligada ao volume
  const foto = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, id: 'inFotoSN', onchange: async ev => {
    const fl = [...ev.target.files]; ev.target.value = ''; if (!fl.length) return;
    await fotoPlaqueta(fl, tag, selV ? S.byId.get(selV.value) : vP);
    renderVista(); toast('Foto da plaqueta guardada'); } });
  return h('section', { class: 'sn-sec', id: 'secSN', 'data-sn': k },
    h('div', { class: 'sn-l' }, h('b', {}, 'Nº de série (S/N)'), h('span', { class: 'snv ' + k, id: 'snVer' }, snTxt(tag, k)),
      r.sn ? h('small', { id: 'snQuando' }, `lido em ${fmtD(r.ts)}${r.por ? ' · ' + r.por : ''}`) : null),
    h('div', { class: 'sn-l' }, h('span', {}, 'Nos documentos: '), h('b', { id: 'snDoc' }, e.sn_doc || 'não consta nos documentos'),
      e.sn_tipo === 'varios' ? h('small', {}, ' (mais de um serial: confere se a plaqueta for um deles)') : null),
    h('div', { class: 'sn-l' }, h('label', { for: 'inSN' }, 'Na plaqueta: '), inp, h('button', { type: 'button', class: 'primary mini', id: 'btnSN', onclick: gravar }, 'Gravar'),
      h('label', { class: 'btn mini', id: 'btnFotoSN' }, `📷 Foto da plaqueta${(S.fotosPlaq.get(tag) || []).length ? ` (${S.fotosPlaq.get(tag).length})` : ''}`, foto), selV),
    th,
    k === 'nb' ? h('p', { class: 'sn-av', id: 'snAviso' }, '⚠ Os documentos trazem mais de um serial para este equipamento e a plaqueta não é igual a nenhum deles. Não é divergência ainda: confira a digitação, a foto e de qual módulo é a plaqueta.') : null,
    k === 'div' ? h('p', { class: 'sn-av', id: 'snAviso' }, '⚠ A plaqueta não é igual ao serial dos documentos. O app não corrige nada: confira a digitação e a foto; a divergência vai para o escritório como está.') : null);
}
// v1.9.0 – "S/N a verificar": os equipamentos com a plaqueta por ler (ou que diverge), por sala onde estão – para percorrer no campo
function listaSN() {
  const out = new Map();
  for (const e of listaEquips()) {
    const k = snVerif(e.tag); if (!snPend(k) || !ativos(e.its).length) continue;
    for (const g of e.loc) { if (!out.has(g.rot)) out.set(g.rot, { rot: g.rot, s: g.s, eqs: [] }); out.get(g.rot).eqs.push({ ...e, k, n: g.n }); }
  }
  return [...out.values()].sort((a, b) => a.rot.localeCompare(b.rot));
}
const nSN = () => (snTem() ? listaEquips().filter(e => snPend(snVerif(e.tag)) && ativos(e.its).length).length : 0);
function telaSN() {
  const l = listaSN(), n = nSN();
  modal(h('div', { class: 'ficha', id: 'telaSN' }, h('h2', {}, `🔎 S/N a verificar (${n})`),
    h('p', { class: 'sub' }, snTem() ? 'Equipamentos com a plaqueta ainda não lida, ou em que a plaqueta diverge dos documentos – por sala onde estão. Toque no equipamento para digitar o S/N da plaqueta e tirar a foto.'
      : 'O pacote de dados deste aparelho ainda não traz o nº de série dos documentos. Importe o pacote novo (Resumo → "Importar pacote de dados").'),
    l.map(g => h('section', { class: 'grupo-sala', 'data-snsala': g.rot }, h('div', { class: 'gs-head' }, h('b', {}, g.rot), h('span', { class: 'sub' }, ` ${g.eqs.length} equipamento${g.eqs.length === 1 ? '' : 's'}`)),
      g.eqs.map(e => h('button', { type: 'button', class: 'eqrow sn-row', 'data-sneq': e.tag, onclick: () => { fecharModal(); setTimeout(() => abrirEquip(e.tag), 350); } },
        h('span', { class: 'eq-id' }, h('b', {}, e.tag), h('span', { class: 'nm' }, ` ${e.nome || ''}`), h('small', {}, `${e.lote || ''} · documentos: ${(eqDe(e.tag) || {}).sn_doc || 'não consta'}`)),
        h('span', { class: 'snv ' + e.k }, snTxt(e.tag, e.k)))))),
    !l.length && snTem() ? h('p', { class: 'vazio' }, 'Nenhum: todas as plaquetas lidas conferem.') : null,
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnSNFechar', onclick: fecharModal }, 'Fechar'))));
}
// "Ir para a sala": fecha a vista e abre o painel da sala com o filtro do equipamento
function irParaSala(s, q) {
  const pl = s.planta, pai = S.seed.plantas[pl] && S.seed.plantas[pl].pai;
  substituir([...(pai ? [{ tipo: 'planta', fechar: () => trocaPlanta(pai) }] : []), { tipo: 'painel', fechar: fecharPainelJa }]);
  S.view = 'planta'; S.edit = false; S.draw = null;
  if (S.planta !== pl) { S.planta = pl; S.zoom._nv = null; }
  S.filtro = { sala: s.id, q: q || '', pref: '' }; S.abertos = {}; S.painel = s;
  render(); entrouSala(s); renderPainel();
}

// ---------- resumo / fechar o dia ----------
function telaResumo() {
  const box = h('div', { class: 'resumo' });
  const porEtapa = PROX.map((_, k) => pendEtapa(S.itens, k));
  const nFora = S.itens.filter(foraEsc).length, nDiv = S.itens.filter(divEsc).length;
  const tbl = h('table', {}, h('tr', {}, h('th', {}, 'Sala'), h('th', {}, 'Itens'), h('th', {}, 'Conferidos'), h('th', {}, 'Progresso'), h('th', {}, 'Divergências'), h('th', {}, 'Fora do escopo')),
    S.seed.salas.map(s => { const l = S.itens.filter(i => i.sala === s.id); const p = progresso(l); const nf = l.filter(foraEsc).length; const nd = l.filter(divEsc).length;
      return h('tr', {}, h('td', {}, s.id), h('td', {}, ativos(l).length), h('td', {}, conferidos(l)), h('td', {}, h('span', { class: 'bar', style: `--p:${Math.round(p * 100)}%;--c:${cor(p)}` }), ` ${Math.round(p * 100)}%`), h('td', {}, nd || ''), h('td', {}, nf || '')); }));
  const est_ = h('span', { id: 'espaco' }, '…');
  navigator.storage?.estimate?.().then(e => { est_.textContent = `${(e.usage / 1e6).toFixed(1)} MB usados de ${(e.quota / 1e9).toFixed(1)} GB`; });
  const nome = h('input', { value: S.meta.conferente || '', placeholder: 'Nome do conferente', onchange: async ev => { S.meta.conferente = ev.target.value; await DB.put('meta', ev.target.value, 'conferente'); } });
  box.append(
    h('div', { class: 'cards' }, PROX.map((p, k) => h('div', { class: 'card', 'data-k': k, onclick: () => { S.fe = k; nav('lista'); } }, h('b', {}, porEtapa[k]), h('span', {}, p))),
      h('div', { class: 'card div', 'data-k': 'div', onclick: () => { S.fe = 'div'; nav('lista'); } }, h('b', {}, nDiv), h('span', {}, 'Divergências')),
      h('div', { class: 'card fora', 'data-k': 'fora', onclick: () => { S.fe = 'fora'; nav('lista'); } }, h('b', {}, nFora), h('span', {}, 'Fora do escopo')),
      h('div', { class: 'card crp', 'data-k': 'crp', onclick: () => { S.fe = 'crp'; nav('lista'); } }, h('b', {}, S.itens.filter(crPend).length), h('span', {}, 'Crating pendente')),
      h('div', { class: 'card sn', 'data-k': 'sn', id: 'cardSN', onclick: telaSN }, h('b', {}, snTem() ? nSN() : '—'), h('span', {}, 'S/N a verificar'))),
    cartaoDiario(),
    h('h3', {}, 'Por sala de origem'), tbl,
    h('h3', {}, 'Fechamento do dia'),
    lembreteDrive() || '', avisoFechamento() || '',   // ciclo 22f: sem aviso, o append escrevia "null" na tela
    h('p', {}, `Alterações desde o último fechamento: `, h('b', { id: 'pend' }, String(S.meta.pendentes || 0)), ` · último: ${S.meta.ultimoFechamento ? fmtD(S.meta.ultimoFechamento) : 'nunca'} · espaço: `, est_),
    h('div', { class: 'acts left' },
      h('button', { class: 'primary big', id: 'btnFechar', onclick: () => fecharDia(false, false, true) }, '⬇ Fechar o dia (pacote ZIP)'),
      // v1.7.1: onde o navegador não compartilha ZIP, o botão diz o que de fato faz (baixa o pacote de novo)
      h('button', { id: 'btnCompartilhar', 'data-share': semShareZip() ? '0' : '1', onclick: compartilhar }, (semShareZip() ? '⬇ Baixar o pacote de novo' : '📤 Compartilhar pacote') + (S.ultPac && !S.ultPac.backup && !(S.meta.pendentes || 0) ? ` (${S.ultPac.nome.replace(/^.*_(\d{8}-\d{4})\.zip$/, '$1')})` : '')),
      h('label', { class: 'btn', id: 'btnVolta' }, '🏢 Receber do escritório', h('input', { type: 'file', id: 'inVolta', accept: ACEITA_PACOTE, hidden: true, onchange: async ev => {
        const f = ev.target.files[0]; ev.target.value = ''; if (!f) return; try { await receberEscritorio(f); } catch (x) { alert(x.message); } } })),
      h('button', { id: 'btnRecebidas', onclick: () => telaRecebidas() }, '📥 Anexar fotos recebidas'),
      h('button', { id: 'btnBackup', onclick: () => fecharDia(true) }, 'Backup completo (todas as fotos)'),
      h('label', { class: 'btn' }, '↺ Restaurar backup', h('input', { type: 'file', id: 'inRestaurar', accept: ACEITA_PACOTE, hidden: true, onchange: async ev => {
        const f = ev.target.files[0]; ev.target.value = ''; if (!f) return; try { await restaurar(f); } catch (x) { alert(x.message); } } })),
      h('label', { class: 'btn' }, 'Importar pacote de dados', h('input', { type: 'file', id: 'inImportar', accept: ACEITA_PACOTE, hidden: true, onchange: async ev => {
        const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
        try {
          if (S.salasEd.length) {
            const r = await perguntarEdicoes(S.salasEd.length); if (!r) return;
            if (r === 'pacote') { await DB.clear('salas'); await DB.put('meta', [], 'edHist'); await log('sistema', null, 'salas do pacote', `${S.salasEd.length} edições de sala descartadas`); }
            else await soltarContornosHerdados();
          }
          if (await importarArquivo(f) === 'cancelado') { toast('Pacote de dados não importado'); return; }
          await carregar(); render(); toast('Dados atualizados – estado preservado');
        } catch (x) { alert(x.message); } } }))),
    h('h3', {}, 'Configuração'), h('label', {}, 'Conferente: ', nome),
    h('label', { class: 'cfg-ap' }, ' Nome deste aparelho: ', h('input', { id: 'inAparelho', value: S.meta.aparelho.nome, placeholder: 'ex.: Celular, iPad', onchange: async ev => {
      const v = ev.target.value.trim(); if (!v) { ev.target.value = S.meta.aparelho.nome; return; } S.meta.aparelho = { ...S.meta.aparelho, nome: v }; await DB.put('meta', S.meta.aparelho, 'aparelho'); toast(`Aparelho: ${v}`); } })),
    h('p', { class: 'sub', id: 'cfgAparelho' }, `Aparelho ${inativo() ? 'INATIVO – os dados estão em outro aparelho; para voltar a usar este, "Restaurar backup"' : 'ativo'} · id ${S.meta.aparelho.id} · para passar o trabalho a outro aparelho: menu ⋮ → "Entregar este aparelho".`),
    h('div', { class: 'acts left' }, h('button', { class: 'danger', id: 'btnZerar', onclick: zerarAparelho }, '🗑 Zerar dados deste aparelho')),
    h('p', { class: 'sub' }, `App v${APP_VERSION} · dados ${S.seed.versao} · ${S.itens.length} itens · ${S.seed.autoria}`));
  return box;
}
const isoDia = () => isoLocal(Date.now()).slice(0, 10);
// v1.10.2 – a lista saiu do Resumo e é uma seção do Diário (logo depois dos fatos do dia). Os dados não mudaram de lugar: continua em meta.prep,
// no pacote do dia (preparacao.json), no painel e na base. Com 4 ou mais itens feitos, os feitos ficam recolhidos ("N feitos – ver").
// v1.11.0 – comentários da preparação em histórico: o novo não apaga o anterior. "com" continua sendo o último (o que as versões anteriores entendem).
const prepComs = p => (Array.isArray(p.coms) && p.coms.length ? p.coms : (p.com ? [{ ts: p.ts || 0, por: p.por || '', txt: p.com }] : []));
const dataHoraBr = ts => { const d = new Date(ts); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
function desenhaComs(box, coms) { box.innerHTML = ''; if (coms.length > 1) box.append(h('b', {}, `Histórico (${coms.length})`), ...coms.map(c => h('div', { class: 'prep-com' }, h('small', {}, `${c.ts ? dataHoraBr(c.ts) : ''}${c.por ? ' · ' + c.por : ''}`), h('span', {}, c.txt)))); }
// ciclo 21b: cada item da Preparação do site é uma Atividade "preparar" ligada a ele (campo prep). "▶ Iniciar" abre a atividade em andamento;
// "○ Não feito" marca feito agora (atividade concluída, início = fim) ou, com atividade em andamento, abre o concluir; "✔ Feito" desfaz (a atividade
// concluída do item fica apagada, com histórico). O registro da Preparação (preparacao.json) continua no pacote, para o escritório ler como antes.
const prepAtivs = id => diLista('ativ', r => r.prep === id);
const prepAnd = id => prepAtivs(id).filter(atAndamento).pop() || null;
async function prepAtivFeito(b, feito, data) {
  if (feito) { const a = prepAnd(b.id), t = Date.now();
    if (a) { await setDiario('ativ', a.id, { sit: 'concluida', fim: t, dia_fim: data || isoDia() }, 'atividade concluída', b.nome); return; }
    await setDiario('ativ', `ativ-prep-${b.id}`, { tipo: 'preparar', txt: b.nome, prep: b.id, tags: [], sala: '', quem: '', dia: data || isoDia(), ini: t, fim: t, dia_fim: data || isoDia(), sit: 'concluida', apagado: 0 }, 'preparação feita', b.nome); }
  else for (const a of prepAtivs(b.id).filter(r => r.sit === 'concluida')) await setDiario('ativ', a.id, { apagado: 1 }, 'preparação desfeita', b.nome);
}
function secPrep(redesenha = render) {
  const sec = h('section', { class: 'prep di-sec', id: 'prepSite' }, h('h3', {}, `Preparação do site (${prepItens().filter(b => (S.meta.prep[b.id] || {}).feito).length} de ${prepItens().length} feitos)`),
    h('p', { class: 'sub' }, 'Prontidão do site para o move-out. Cada item: feito / não feito, data, comentário e fotos (opcionais; quantas quiser). Vai no pacote do dia.'));
  const feitos = [], abertos = [];
  for (const b of prepItens()) {
    const p = S.meta.prep[b.id] || {};
    const histCom = h('div', { class: 'prep-hist', 'data-prephist': b.id }); desenhaComs(histCom, prepComs(p));
    const fs = prepFotos(p), th = h('span', { class: 'prep-th', 'data-prepn': fs.length });   // v1.7.0: várias fotos por item, em grade; cada uma com "Apagar"
    for (const fid of fs) { const im = h('img', { alt: fid }), fg = h('figure', { 'data-foto': fid }, im, acoesFoto(fid, redesenha)); urlFoto(fid).then(u => { if (u) im.src = u; }); th.append(fg); }
    (p.feito ? feitos : abertos).push(h('div', { class: 'prep-item' + (p.feito ? ' ok' : ''), 'data-prep': b.id },
      h('button', { class: 'prep-bt' + (p.feito ? ' on' : ''), 'data-prepbt': b.id, 'aria-pressed': String(!!p.feito),
        onclick: async () => { const a = prepAnd(b.id);
          if (!p.feito && a) { formConcluir(a, { depois: () => { if ($('#modal.on')) modal(telaDiario()); else redesenha(); } }); return; }
          await setPrep(b, { feito: p.feito ? 0 : 1, data: p.data || (p.feito ? '' : isoDia()), ...(p.feito ? {} : { reg: isoDia() }) }, 'feito', p.feito ? 0 : 1); await prepAtivFeito(b, !p.feito, p.data || isoDia()); redesenha(); } }, p.feito ? '✔ Feito' : '○ Não feito'),
      h('b', { class: 'prep-nome' }, b.nome),
      !p.feito && prepAnd(b.id) ? h('small', { class: 'prep-and', 'data-prepand': b.id }, `🛠 em andamento desde ${diBr(prepAnd(b.id).dia).slice(0, 5)}${atVelha(prepAnd(b.id)) ? ` · ⚠ há mais de ${AT_DIAS_AVISO} dias` : ''}`) : null,
      !p.feito && !prepAnd(b.id) ? h('button', { type: 'button', class: 'mini', 'data-prepini': b.id, title: 'Abrir a atividade (fica em andamento até concluir)',
        onclick: () => formAtividade(null, { prep: b.id, pre: { tipo: 'preparar', txt: b.nome }, depois: () => { if ($('#modal.on')) modal(telaDiario()); else redesenha(); } }) }, '▶ Iniciar') : null,
      h('div', { class: 'pi-campos' },
        h('label', {}, 'Executado em ', h('input', { type: 'date', 'data-prepdata': b.id, max: isoDia(), value: p.data || '', onchange: async ev => { const v = ev.target.value; if (v && v > isoDia()) { toast('A data de execução não pode ser futura'); ev.target.value = (S.meta.prep[b.id] || {}).data || ''; return; }
          await setPrep(b, { data: v, reg: (S.meta.prep[b.id] || {}).reg || isoDia() }, 'data', v);
          const a = diReg()[`ativ-prep-${b.id}`]; if (v && a && !a.apagado && a.sit === 'concluida' && a.dia_fim !== v) await setDiario('ativ', a.id, { dia: v, dia_fim: v }, 'data', v); } })),
        h('input', { type: 'text', 'data-prepcom': b.id, value: p.com || '', placeholder: `comentário (opcional) – ${DITAR}`, onchange: async ev => { const v = ev.target.value, at = S.meta.prep[b.id] || {}; if (v === (at.com || '')) return;
          const coms = v.trim() ? [...prepComs(at), { ts: Date.now(), por: S.meta.conferente || '', txt: v.trim() }] : prepComs(at);
          await setPrep(b, { com: v, coms }, 'comentário', v); desenhaComs(histCom, coms); } }), histCom,
        h('label', { class: 'btn mini' }, fs.length ? `📷 + Foto (${fs.length})` : '📷 Foto', h('input', { type: 'file', accept: 'image/*', capture: 'environment', multiple: true, hidden: true, 'data-prepfoto': b.id,
          onchange: async ev => { const fl = [...ev.target.files]; ev.target.value = ''; if (!fl.length) return;
            for (const f1 of fl) { const fo = await addFoto(f1, null, 'PREP', { prep: b.id }); await setPrep(b, { fotos: [...prepFotos(S.meta.prep[b.id]), fo.id] }, 'foto', fo.id); }
            redesenha(); } })), th,
        b.novo ? h('button', { type: 'button', class: 'mini', 'data-prepdel': b.id, title: 'Tirar este item da lista (ele foi acrescentado neste aparelho)',
          onclick: async () => { if (!confirm(`Tirar "${b.nome}" da lista Preparação do site?`)) return; await setPrep(b, { removido: 1 }, 'item removido', b.nome); redesenha(); } }, '✕ tirar') : null)));
  }
  if (feitos.length >= 4) sec.append(...abertos, h('details', { class: 'prep-feitos', id: 'prepFeitos', open: !!S.prepAb, ontoggle: ev => { S.prepAb = ev.target.open; } }, h('summary', {}, `${feitos.length} feitos – ver`), ...feitos));
  else { const ordem = new Map(prepItens().map((b, k) => [b.id, k])); sec.append(...[...abertos, ...feitos].sort((x, y) => ordem.get(x.dataset.prep) - ordem.get(y.dataset.prep))); }
  // v1.6.2: acrescentar item à lista, só com o nome – vai no pacote do dia e aparece no painel
  const nome = h('input', { type: 'text', id: 'prepNovoNome', placeholder: 'novo item (ex.: Rampa da doca liberada)', autocomplete: 'off', maxlength: 80 });
  // v1.11.0 – antes de criar, pergunta: em 23/11 fatos do dia viraram itens da Preparação, que vai ao painel e à base
  const pergunta = h('div', { class: 'prep-pergunta', id: 'prepPergunta', hidden: true });
  const criar = async v => { const ts = Date.now(), id = `x-${slug(v).toLowerCase().slice(0, 24) || 'item'}-${ts.toString(36)}`;
    await setPrep({ id, nome: v }, { novo: 1, criado: ts }, 'novo item', v); redesenha(); toast(`Item acrescentado: ${v}`); };
  const add = () => {
    const v = nome.value.trim(); if (!v) { toast('Escreva o nome do item'); nome.focus(); return; }
    if (prepItens().some(b => prepNorm(b.nome) === prepNorm(v))) { toast('Já existe um item com esse nome'); return; }
    pergunta.innerHTML = ''; pergunta.hidden = false;
    pergunta.append(h('b', {}, `"${v}" é uma tarefa de preparação do site ou um fato do dia?`),
      h('div', { class: 'acts left' }, h('button', { type: 'button', class: 'primary', id: 'btnPrepTarefa', onclick: () => criar(v) }, 'Tarefa de preparação'),
        h('button', { type: 'button', id: 'btnPrepFato', onclick: () => formFato('executado', null, v) }, '→ Fato do dia'),
        h('button', { type: 'button', id: 'btnPrepPessoa', onclick: () => { redesenha(); const i = $('#pesNome'); if (i) { i.value = v; i.scrollIntoView({ block: 'center' }); i.focus(); } } }, '→ Pessoa'),
        h('button', { type: 'button', id: 'btnPrepCancela', onclick: () => { pergunta.hidden = true; } }, 'Cancelar')));
  };
  nome.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); add(); } });
  sec.append(h('div', { class: 'prep-novo', id: 'prepNovo' }, nome, h('button', { type: 'button', id: 'btnPrepNovo', onclick: add }, '+ Adicionar item')), pergunta);
  return sec;
}
// "Entregar este aparelho" (menu ⋮): dois toques, um arquivo por toque (o navegador pode barrar dois downloads seguidos sem toque).
// 1) fecha o dia (pacote, com o registro "aparelho entregue"); 2) backup completo – e o aparelho fica inativo.
async function entregarAparelho() {
  if (!S.meta.conferente) { await pedirConferente('O pacote e o backup levam o nome de quem conferiu.'); if (!S.meta.conferente) return; await new Promise(r => setTimeout(r, 250)); }
  let etapa = inativo() ? 2 : 0;
  const nome = h('input', { id: 'inNomeAparelho', value: S.meta.aparelho.nome, autocomplete: 'off' });
  const passo1 = async () => {
    const v = nome.value.trim(); if (v && v !== S.meta.aparelho.nome) { S.meta.aparelho = { ...S.meta.aparelho, nome: v }; await DB.put('meta', S.meta.aparelho, 'aparelho'); }
    await log('sistema', null, 'aparelho entregue', S.meta.aparelho.nome, { aparelho_id: S.meta.aparelho.id });
    if (await fecharDia(false) === 'cancelado') return; etapa = 1; desenha();
  };
  const passo2 = async () => {
    S.meta.aparelho = { ...S.meta.aparelho, ativo: false, entregue: Date.now() }; await DB.put('meta', S.meta.aparelho, 'aparelho'); S._regInativo = false;
    await fecharDia(true); etapa = 2; desenha();
  };
  const desenha = () => modal(h('div', { class: 'ficha', id: 'entrega' }, h('h2', {}, 'Entregar este aparelho'),
    h('p', {}, 'Só um aparelho registra de cada vez. Para passar o trabalho a outro aparelho (celular ↔ iPad):'),
    h('ol', { class: 'passos' },
      h('li', { class: etapa > 0 ? 'feito' : '' }, h('b', {}, 'Fechar o dia'), ' – gera o pacote do dia, que vai para o escritório como sempre. ',
        etapa === 0 ? h('button', { type: 'button', class: 'primary', id: 'btnEntrega1', onclick: passo1 }, '1 · Fechar o dia (pacote)') : h('b', {}, '✔ feito')),
      h('li', { class: etapa > 1 ? 'feito' : '' }, h('b', {}, 'Backup completo'), ' – o arquivo BACKUP_… que o outro aparelho vai restaurar. Depois dele este aparelho fica INATIVO. ',
        etapa === 1 ? h('button', { type: 'button', class: 'primary', id: 'btnEntrega2', onclick: passo2 }, '2 · Gerar o backup e desativar este aparelho') : etapa > 1 ? h('b', {}, '✔ feito') : null),
      h('li', {}, h('b', {}, 'No outro aparelho'), ': com o mesmo pacote de dados carregado, Resumo → "↺ Restaurar backup" → escolher o BACKUP_… Ele passa a ser o aparelho ativo.')),
    etapa === 0 ? h('div', { class: 'grid' }, h('label', { class: 'full' }, 'Nome deste aparelho (vai nos pacotes)', nome)) : null,
    etapa === 2 ? h('p', { class: 'aviso-pos', id: 'entregaFim' }, `Este aparelho está INATIVO. ${S.ultPac ? `Envie o arquivo ${S.ultPac.nome} (pasta de downloads) ao outro aparelho.` : 'Envie o último BACKUP_… ao outro aparelho.'} Para voltar a usar este aparelho: "Restaurar backup" com o backup do outro.`) : null,
    h('div', { class: 'acts' }, etapa === 2 && S.ultPac && !semShareZip() ? h('button', { type: 'button', id: 'btnEntregaShare', onclick: compartilharUltimo }, '📤 Compartilhar o backup') : null,
      h('button', { type: 'button', id: 'btnEntregaFechar', onclick: fecharModal }, etapa === 2 ? 'Fechar' : 'Cancelar'))));
  desenha();
}
// manda de novo o último arquivo gerado (aqui, o backup da entrega) para a folha de compartilhamento, sem fechar o dia outra vez
async function compartilharUltimo() {
  const { zip, nome } = S.ultPac; const file = new File([zip], nome, { type: 'application/zip' });
  const nao = semShare(file);
  if (nao) { baixar(zip, nome); toast(`${SEM_SHARE_TXT[nao]} – o backup foi baixado de novo (pasta de downloads)`); return 'download'; }
  try { await navigator.share({ files: [file], title: nome }); toast('Backup entregue ao compartilhamento'); return 'share'; }
  catch (x) {
    if (x && x.name === 'AbortError') { toast('Compartilhamento cancelado – o backup está na pasta de downloads'); return 'pendente'; }
    if (x && x.name === 'NotAllowedError') await guardarRecusa();   // v1.7.1: toque direto no botão e o navegador recusou
    toast(`${SEM_SHARE_TXT.recusado} (${(x && x.name) || 'erro'}${x && x.message ? ': ' + x.message : ''}) – o backup está na pasta de downloads`); return 'pendente'; }
}
// "Manter minhas edições" (v1.3.2): a edição que NÃO mexeu na forma guardou uma cópia do contorno do pacote antigo. Antes de
// trocar o pacote, essa cópia sai – a sala passa a usar o contorno do pacote novo e continua com código, nome e "revisada".
// A edição que mexeu na forma (ou sala nova) fica como foi desenhada.
async function soltarContornosHerdados() {
  let n = 0;
  for (const e of [...S.salasEd]) {
    if (e.excluida || !e.poly) continue;
    const b = ((S.seed.plantas[e.planta] || {}).salas || []).find(x => x.id === e.id);
    if (!b || !(mesmoPoly(e.poly, b.poly) || mesmoPoly(e.poly, b.poly_antes))) continue;
    const { poly, label, poly_antes, area_m2, ...resto } = e; n++;
    const i = S.salasEd.findIndex(x => x.id === e.id); S.salasEd[i] = resto; await DB.put('salas', resto);
  }
  if (n) await log('sistema', null, 'salas do pacote', `${n} edição(ões) sem mudança de forma passam a usar o contorno do pacote novo`);
}
function perguntarEdicoes(n) {
  return new Promise(res => {
    const fim = v => { res(v); fecharModal(); };
    modal(h('div', { class: 'ficha', id: 'perguntaEdicoes' }, h('h2', {}, 'Salas editadas neste aparelho'),
      h('p', {}, `Há ${n} sala(s) editada(s) aqui (desenho, código, nome, revisão). O pacote novo traz as salas do escritório.`),
      h('p', { class: 'sub' }, 'As edições já foram junto em cada "Fechar o dia" (salas_editadas.json). O estado dos itens e as fotos não mudam.'),
      h('div', { class: 'acts' }, h('button', { type: 'button', onclick: () => fim(null) }, 'Cancelar'),
        h('button', { type: 'button', id: 'btnUsarPacote', onclick: () => fim('pacote') }, 'Usar as salas do pacote'),
        h('button', { type: 'button', class: 'primary', id: 'btnManterEd', onclick: () => fim('manter') }, 'Manter minhas edições'))), () => res(null));
  });
}
// restaurar: BACKUP_*.zip (tudo) ou o último pacote do dia (estado completo + fotos daquele dia) → estado, fotos, salas editadas, itens novos
// ciclo 22f: enquanto grava, a tela fica coberta (não dá para registrar nem fechar por engano) e diz em que ponto está
async function restaurar(file) {
  const tela = h('div', { id: 'restEspera', role: 'status', style: 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(0,0,0,.6)' });
  const diz = async s => { if (!tela.isConnected) document.body.append(tela); tela.innerHTML = ''; tela.append(h('div', { class: 'mbox ficha' }, h('h2', {}, 'Restaurando…'), h('p', {}, s), h('p', { class: 'aviso-pos' }, 'Não feche o app até aparecer "Restaurado".'))); await new Promise(r => setTimeout(r, 30)); };
  try { return await restaurarDe(file, diz); } finally { tela.remove(); }
}
async function restaurarDe(file, diz) {
  if (espelho()) throw new Error('ESPELHO – só leitura. Saia do espelho para restaurar um backup.');
  if (!S.seed) throw new Error('Carregue primeiro o pacote de dados (o backup traz o estado, não as plantas).');
  const z = await readZip(file); const td = n => z[n] ? JSON.parse(new TextDecoder().decode(z[n])) : null;
  const meta = td('meta.json'), estado = td('estado.json');
  if (!meta || !estado) throw new Error('Este ZIP não é um backup nem um pacote do dia do App de Campo');
  if (!!meta.demo !== !!S.seed.demo) throw new Error(meta.demo ? 'Este arquivo é de DEMONSTRAÇÃO: não entra num aparelho com o pacote oficial.' : 'Este aparelho está com o pacote de DEMONSTRAÇÃO: não recebe backup do controle.');
  const fotosM = td('fotos.json') || [], salas = td('salas_editadas.json') || [], novos = td('novos.json') || [], eventos = td('eventos.json') || [], prep = td('preparacao.json');
  const comBlob = fotosM.filter(f => z['fotos/' + f.nome]);
  const ok = await new Promise(res => {
    const fim = v => { res(v); fecharModal(); };
    modal(h('div', { class: 'ficha', id: 'confRestaurar' }, h('h2', {}, `Restaurar ${meta.completo ? 'backup completo' : 'pacote do dia'}`),
      h('p', {}, `${file.name} · gerado em ${fmtD(meta.gerado)} · conferente ${meta.conferente || '—'} · dados ${meta.seed}`),
      h('ul', {}, h('li', {}, `${estado.length} itens com estado (substitui o estado deste aparelho)`), h('li', {}, `${comBlob.length} fotos`),
        h('li', {}, `${salas.length} salas editadas`), h('li', {}, `${novos.length} itens não previstos`),
        h('li', { id: 'restAtivo' }, `Este aparelho (${S.meta.aparelho.nome}) passa a ser o aparelho ATIVO${meta.aparelho ? ` – o trabalho vem de "${meta.aparelho}"` : ''}`)),
      meta.seed !== S.seed.versao ? h('p', { class: 'aviso-pos' }, `⚠ O backup foi feito com outro pacote de dados (${meta.seed}); o deste aparelho é ${S.seed.versao}.`) : null,
      !meta.completo ? h('p', { class: 'sub' }, 'Pacote do dia: traz o estado completo, mas só as fotos daquele dia. Para trazer todas as fotos, use um BACKUP_*.zip.') : null,
      h('p', { class: 'sub' }, 'O que foi feito neste aparelho depois desse arquivo se perde.'),
      h('div', { class: 'acts' }, h('button', { type: 'button', onclick: () => fim(false) }, 'Cancelar'),
        h('button', { type: 'button', class: 'primary', id: 'btnRestaurarOk', onclick: () => fim(true) }, 'Restaurar'))), () => res(false));
  });
  if (!ok) return;
  await diz(`${estado.length} estados, ${eventos.length} linhas de histórico e ${comBlob.length} fotos`);
  await DB.putLote('estado', estado.map(({ onde_label, ...e }) => e), true);
  let nFt = 0;
  for (const f of comBlob) { if (++nFt % 25 === 0) await diz(`Fotos: ${nFt} de ${comBlob.length}`); await DB.put('fotos', { ...f, nome: nomeFoto(f.nome), blob: new Blob([z['fotos/' + f.nome]], { type: 'image/jpeg' }), exportado: f.exportado ? 1 : 0 }); }
  await DB.putLote('salas', salas, true); await DB.putLote('novos', novos);
  // ciclo 22f: o evento que já está neste aparelho não entra de novo (restaurar o backup no mesmo aparelho duplicava o histórico); fica com a marca
  // "exportado" do arquivo, como antes. Dois eventos iguais no arquivo continuam dois.
  const chEv = e => JSON.stringify([e.ts, e.tipo, e.id ?? null, e.campo ?? null, e.valor ?? null]), aqui = new Map();
  for (const e of await DB.all('eventos')) { const k = chEv(e); if (!aqui.has(k)) aqui.set(k, []); aqui.get(k).push(e.seq); }
  await diz(`Histórico: ${eventos.length} linhas`);
  await DB.putLote('eventos', eventos.map(({ seq, ...ev }) => { const s0 = (aqui.get(chEv(ev)) || []).shift(); return { ...ev, exportado: ev.exportado ? 1 : 0, ...(s0 == null ? {} : { seq: s0 }) }; }));
  if (Array.isArray(meta.voltas)) await DB.put('meta', meta.voltas, 'voltas');
  if (meta.apelidos_pc) await DB.put('meta', meta.apelidos_pc, 'apelidosPC');
  const aFechar = eventos.filter(ev => !ev.exportado).length;   // v1.6.1: backup feito antes de "Fechar o dia" – esses registros saem no próximo pacote do dia
  const maxN = (l, rx) => l.reduce((m, x) => { const r = rx.exec(x.id || ''); return r ? Math.max(m, +r[1]) : m; }, 0);
  S.meta.ftSeq = Math.max(S.meta.ftSeq || 0, maxN(fotosM, /^FT-(\d+)/)); await DB.put('meta', S.meta.ftSeq, 'ftSeq');
  S.meta.novoSeq = Math.max(S.meta.novoSeq || 0, maxN(novos, /-(\d+)$/)); await DB.put('meta', S.meta.novoSeq, 'novoSeq');
  if (meta.conferente) await DB.put('meta', meta.conferente, 'conferente');
  if (Array.isArray(prep)) await DB.put('meta', Object.fromEntries(prep.filter(p => p && p.id).map(p => [p.id, p])), 'prep');  // backup anterior à v1.6.0 não traz a lista: fica a deste aparelho
  const sns = td('seriais.json');   // v1.9.0: S/N lido na plaqueta; backup anterior à v1.9.0 não traz – fica o deste aparelho
  if (Array.isArray(sns)) await DB.put('meta', Object.fromEntries(sns.filter(r => r && r.tag).map(({ ver, fotos, ...r }) => [r.tag, r])), 'sn');
  const dj = td('diario.json');   // v1.10.0: Diário de campo; backup anterior à v1.10.0 não traz – fica o deste aparelho
  if (dj && Array.isArray(dj.registros)) await DB.put('meta', Object.fromEntries(dj.registros.filter(r => r && r.id).map(r => [r.id, r])), 'diario');
  const uj = td('unidades.json');   // ciclo 22d: peças e caixas criadas / mudadas no aparelho; backup anterior não traz – fica o deste aparelho
  if (Array.isArray(uj)) { await DB.put('meta', Object.fromEntries(uj.filter(u => u && u.id).map(u => [u.id, u])), 'unidades');
    const cx = Math.max(0, ...uj.map(u => +((/^CX-T-[A-Z0-9]+-(\d+)$/.exec(u.id || '') || [])[1] || 0))); if (cx > ((await DB.get('meta', 'cxSeq')) || 0)) await DB.put('meta', cx, 'cxSeq'); }
  // quem restaura recebe o trabalho: este aparelho passa a ser o ativo
  S.meta.aparelho = { ...S.meta.aparelho, ativo: true, recebido: Date.now(), recebido_de: meta.aparelho || '' }; await DB.put('meta', S.meta.aparelho, 'aparelho'); S._regInativo = false;
  await DB.put('eventos', { ts: Date.now() - 1, tipo: 'sistema', id: null, campo: 'aparelho ativo', valor: `${S.meta.aparelho.nome}${meta.aparelho ? ' (recebeu de ' + meta.aparelho + ')' : ''}`, aparelho_id: S.meta.aparelho.id, exportado: 0 });
  await DB.put('meta', aFechar, 'pendentes'); await DB.put('meta', aFechar ? Date.now() : null, 'pendDesde'); await DB.put('meta', null, 'ultFech');
  if (!aFechar) await DB.put('meta', Date.parse(meta.gerado) || Date.now(), 'ultimoFechamento');
  await DB.put('eventos', { ts: Date.now(), tipo: 'sistema', id: null, campo: 'restaurado', valor: `${file.name} (${estado.length} estados, ${comBlob.length} fotos)`, exportado: 0 });
  await carregar(); render(); toast(`Restaurado: ${estado.length} estados, ${comBlob.length} fotos, ${salas.length} salas editadas`);
}
function avisoSemFechar() {
  const p = S.meta.pendentes || 0, d = S.meta.pendDesde;
  if (!p || !d || Date.now() - d < 4 * 3600e3) return;
  const horas = Math.floor((Date.now() - d) / 3600e3);
  modal(h('div', { class: 'ficha', id: 'avisoFechar' }, h('h2', {}, '⚠ Alterações sem "Fechar o dia"'),
    h('p', {}, `Há ${p} alteração(ões) feitas há mais de ${horas} h que ainda não foram para um pacote do dia (é também o backup).`),
    h('div', { class: 'acts' }, h('button', { type: 'button', onclick: fecharModal }, 'Depois'),
      h('button', { type: 'button', class: 'primary', id: 'btnFecharAgora', onclick: async () => { fecharModal(); nav('resumo'); await fecharDia(false, false, true); } }, '⬇ Fechar o dia agora'))));
}
async function zerarAparelho() {
  const p = S.meta.pendentes || 0;
  if (p && !confirm(`Há ${p} alteração(ões) que ainda não foram para um pacote do dia.\n\nFaça "Fechar o dia" antes. Continuar mesmo assim e PERDER essas alterações?`)) return;
  if (!confirm('1/2 – Apagar TODOS os dados deste aparelho: estado dos itens, fotos, edições de salas, histórico e o pacote de dados?')) return;
  if (!confirm('2/2 – Confirma? Isto não pode ser desfeito.')) return;
  for (const st of (DB.STORE_NAMES || ['meta', 'estado', 'fotos', 'eventos', 'novos', 'arquivos', 'salas'])) await DB.clear(st);
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('appcampo.')) localStorage.removeItem(k); } catch { /* sem armazenamento */ }
  location.reload();
}
// sel (v1.6.1): { ev: Set de seq, fotos: Set de id } – monta de novo o pacote de um fechamento já feito ("Gerar de novo o último pacote")
export async function montarPacote(completo, sel) {
  const fotos = (await DB.all('fotos')).filter(f => (sel ? sel.fotos.has(f.id) : completo || !f.exportado)).map(f => ({ ...f, nome: nomeFoto(f.nome) }));  // pacotes antigos: "SALA:" no nome
  const eventos = (await DB.all('eventos')).filter(e => (sel ? sel.ev.has(e.seq) : completo || !e.exportado));
  const estado = [...S.estado.values()].filter(e => e.ts);
  // janelas de sala: "vistoria" (ciclo 7: da 1ª à última ação) ou "inspecao" (ciclo 8: da abertura do painel à saída)
  const vist = (await DB.all('eventos')).filter(e => e.tipo === 'vistoria').map(e => (e.modo === 'inspecao' ? { ...e, tipo: 'inspecao' } : e));
  // registros das fotos de sala: sempre todos (comentário, equipamento e ponto podem ser editados depois do dia da foto)
  const fotosSala = (await DB.all('fotos')).filter(f => f.reg).map(({ blob, ...r }) => ({ ...r, nome: nomeFoto(r.nome) }));
  const agora = new Date();
  const meta = { app: APP_VERSION, seed: S.seed.versao, gerado: agora.toISOString(), conferente: S.meta.conferente || '', completo: !!completo,
                 n_itens: S.itens.length, n_estado: estado.length, n_eventos: eventos.length, n_fotos: fotos.length, n_fotos_sala: fotosSala.length,
                 n_inspecao: vist.filter(e => e.tipo === 'inspecao').length };
  // v1.6.0: aparelho (nome, id, se está ativo), lista "Preparação do site" e nº de itens com crated
  const ap = S.meta.aparelho || {}; Object.assign(meta, { aparelho: ap.nome || '', aparelho_id: ap.id || '', aparelho_ativo: ap.ativo !== false, ...(ap.entregue ? { aparelho_entregue: ap.entregue } : {}) });
  const prep = [...prepItens().map(b => ({ ...b, ...(S.meta.prep[b.id] || {}) })), ...Object.values(S.meta.prep).filter(p => !prepItens().some(b => b.id === p.id))].filter(p => p.ts);
  meta.n_prep = prep.length; meta.n_crated = estado.filter(e => e.cr === 'S').length;
  // v1.9.0: S/N lido na plaqueta, por equipamento (sempre a lista inteira: vale o registro mais recente de cada tag)
  const seriais = Object.values(S.meta.sn || {}).filter(r => r && r.tag && r.ts).map(r => ({ ...r, ver: snTxt(r.tag), fotos: [...(S.fotosPlaq.get(r.tag) || [])] }));
  meta.n_sn = seriais.filter(r => r.sn).length;
  // v1.10.0: Diário de campo (sempre a lista inteira: vale o registro mais recente de cada id; pendência aberta atravessa os dias)
  const fotosDi = (await DB.all('fotos')).filter(f => f.diario && !f.desc).map(f => ({ id: f.id, nome: nomeFoto(f.nome), diario: f.diario, ...(f.fase ? { fase: f.fase } : {}) }));
  const diario = Object.values(S.meta.diario || {}).filter(r => r && r.id && r.ts).map(r => (['fato', 'ativ', 'ocor', 'eq117'].includes(r.k) ? { ...r, fotos: fotosDi.filter(f => f.diario === r.id).map(({ id, nome, fase }) => (fase ? { id, nome, fase } : { id, nome })) } : r));   // ciclo 21b: fotos de atividade (início / fim) e de ocorrência
  meta.n_diario = diario.filter(r => !r.apagado).length;
  // ciclo 22e (item 1): equalização – a última volta aplicada aqui e o resumo de cada registro do Diário (id → hash, a mesma conta de tools/equalizacao.py)
  const vUlt = (S.meta.voltas || []).slice(-1)[0];
  meta.equalizacao = { volta: vUlt ? { id: vUlt.id, nome: vUlt.nome || '', ts: vUlt.ts || 0 } : null, diario: Object.fromEntries(diario.map(r => [r.id, hashReg(r)])) };
  // ciclo 22f (item 10): o backup leva as voltas do escritório já recebidas e os apelidos de sala do PC – sem isso, o aparelho que restaura diria que não recebeu a volta
  if (completo) { meta.voltas = S.meta.voltas || []; if (S.meta.apelidosPC) meta.apelidos_pc = S.meta.apelidosPC; }
  // ciclo 22d (item 8): unidades de movimentação criadas / mudadas no aparelho (sempre a lista inteira: vale o registro mais recente de cada id)
  const unids = Object.values(unLocal()).filter(u => u && u.id && u.ts); meta.n_unidades = unids.length;
  // ciclo 21a: formato 2 (hora do fato e do lançamento), pendências do fechamento e dias já fechados que receberam correção
  meta.formato_diario = FORMATO_DIARIO; meta.pendencias = await pendenciasPacote();
  meta.dias_corrigidos = [...new Set(diario.filter(r => r.corr_fechado && (r.corr_ts || 0) > (S.meta.ultimoFechamento || 0)).map(r => r.dia))].sort();
  // v1.6.2: fotos descartadas no aparelho depois de já terem ido em pacote (sempre a lista inteira: repetir não muda nada no escritório)
  const descartadas = (await DB.all('fotos')).filter(f => f.desc).map(f => ({ id: f.id, nome: nomeFoto(f.nome), ts: f.ts, desc_ts: f.desc_ts || 0, desc_por: f.desc_por || '', sala: f.sala_id || f.sala || '', item: f.item || '' }));
  meta.n_fotos_descartadas = descartadas.length;
  if (sel) meta.reexportado = true;
  const demo = !!S.seed.demo;  // pacote de demonstração: marcado no nome e no conteúdo; o escritório recusa a importação
  if (demo) { meta.demo = true; meta.aviso = 'DEMONSTRAÇÃO – não entra no controle'; }
  const novos = await DB.all('novos');
  const foraL = S.itens.filter(foraEsc).map(i => ({ id: i.id, tag: i.tag, sala: i.sala, vol: i.vol, fora: est(i.id).fora, fora_obs: est(i.id).fora_obs || '', ts: est(i.id).ts }));
  meta.n_fora = foraL.length;
  const divL = S.itens.filter(divEsc).map(i => ({ id: i.id, tag: i.tag, sala: i.sala, vol: i.vol, diverg: est(i.id).diverg, diverg_obs: est(i.id).diverg_obs || '', fotos: est(i.id).fotos || [], ts: est(i.id).ts }));
  meta.n_diverg = divL.length;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const porEtapa = PROX.map((p, k) => `<tr><td>${p}</td><td>${pendEtapa(S.itens, k)}</td></tr>`).join('');
  const resumo = `<!DOCTYPE html><meta charset="utf-8"><title>Resumo do dia</title><body style="font-family:Arial">
${demo ? '<p style="background:#c62828;color:#fff;padding:8px;font-weight:bold">DEMONSTRAÇÃO – o que foi registrado aqui não entra no controle</p>' : ''}
<h2>${esc(S.seed.projeto || 'Move-out')} – resumo do dia ${agora.toLocaleDateString('pt-BR')}</h2><p>${esc(S.seed.autoria)} · conferente ${esc(meta.conferente || '—')}</p>
<p>${eventos.length} alterações · ${fotos.length} fotos · ${novos.length} itens não previstos · ${divL.length} divergências · ${foraL.length} fora do escopo</p><table border=1 cellpadding=4>${porEtapa}</table>
${divL.length ? `<h3>Divergências – ${esc(ESC().rotulo_diverg)} (${divL.length})</h3><ul>${divL.map(f => `<li><b>${esc(f.id)}</b> ${esc(f.tag)} · ${esc(f.vol)} – ${esc(f.diverg)} – ${esc(f.diverg_obs)} (${f.fotos.length} foto)</li>`).join('')}</ul>` : ''}
${foraL.length ? `<h3>${esc(ESC().rotulo_fora)} (${foraL.length})</h3><ul>${foraL.map(f => `<li><b>${esc(f.id)}</b> ${esc(f.tag)} · ${esc(f.vol)} – ${esc(f.fora)}${f.fora_obs ? ' – ' + esc(f.fora_obs) : ''}</li>`).join('')}</ul>` : ''}</body>`;
  const files = [
    { name: 'meta.json', data: JSON.stringify(meta, null, 1) },
    { name: 'fora_escopo.json', data: JSON.stringify(foraL) },
    { name: 'divergencias.json', data: JSON.stringify(divL) },
    { name: 'estado.json', data: JSON.stringify(estado.map(({ fotos, ...r }) => ({ ...r, fotos, onde_label: r.onde ? (rotuloSala(salaPorId(r.onde)) || r.onde) : '' })), null, 0) },
    { name: 'salas_editadas.json', data: JSON.stringify(S.salasEd) },
    { name: 'eventos.json', data: JSON.stringify(eventos) },
    { name: 'novos.json', data: JSON.stringify(novos) },
    { name: 'vistorias.json', data: JSON.stringify(vist) },
    { name: 'fotos_sala.json', data: JSON.stringify(fotosSala) },
    { name: 'preparacao.json', data: JSON.stringify(prep) },
    { name: 'seriais.json', data: JSON.stringify(seriais) },
    { name: 'diario.json', data: JSON.stringify({ versao: FORMATO_DIARIO, registros: diario }) },
    { name: 'unidades.json', data: JSON.stringify(unids) },
    { name: 'fotos_descartadas.json', data: JSON.stringify(descartadas) },
    { name: 'fotos.json', data: JSON.stringify(fotos.map(({ blob, ...r }) => r)) },
    { name: 'resumo.html', data: resumo },
    ...fotos.map(f => ({ name: 'fotos/' + f.nome, data: f.blob })),
  ];
  const zip = await makeZip(files);
  const stamp = `${hoje()}-${String(agora.getHours()).padStart(2, '0')}${String(agora.getMinutes()).padStart(2, '0')}`;
  return { zip, nome: `${completo ? 'BACKUP' : 'PACOTE'}${demo ? '_DEMO' : ''}_AppCampo_L2_${stamp}.zip`, fotos, eventos, meta };
}
// v1.6.1 – SÓ "Fechar o dia" marca eventos e fotos como exportados. O backup (botão "Backup completo" e o passo 2 de "Entregar este
// aparelho") é uma cópia: não marca nada, não zera as alterações a fechar nem muda a data do último fechamento. Até a v1.6.0 o backup
// marcava tudo, e um "Fechar o dia" feito depois dele saía vazio.
// v1.7.0 – enviar = true (botão "Fechar o dia"): terminado o pacote, abre direto a folha de compartilhar do aparelho com o ZIP (um toque a
// menos) e mostra o aviso de fechamento no Resumo, com a dica da pasta e o botão grande "Enviar para o Drive" (ver enviarPacote).
async function fecharDia(completo, quieto, enviar) {
  if (espelho()) { toast('ESPELHO – só leitura: não gera pacote'); return 'espelho'; }
  if (!S.meta.conferente) await pedirConferente('O pacote do dia leva o nome de quem conferiu.');
  await encerrarVistoria();  // fechar o dia fecha a janela da sala atual
  if (!completo && !(await antesDeFechar())) { toast('Fechamento cancelado – nada foi gerado'); return 'cancelado'; }   // ciclo 20: saídas e Cheguei/Saí
  if (completo) {
    const { zip, nome } = await montarPacote(true);
    baixar(zip, nome); S.ultPac = { zip, nome, backup: true }; window.__ULTIMO_PACOTE__ = { nome, size: zip.size };
    render(); toast(`${nome} gerado (${(zip.size / 1e6).toFixed(1)} MB) – cópia de segurança; para o escritório, use "Fechar o dia"`); return 'backup';
  }
  // nada novo desde o último fechamento: não gera ZIP vazio; avisa e oferece gerar de novo o último pacote
  if (!(await DB.all('eventos')).some(e => !e.exportado) && !(await DB.all('fotos')).some(f => !f.exportado)) { if (!quieto) avisoNadaNovo(); return 'nada'; }
  const { zip, nome, fotos: fotosP, eventos } = await montarPacote(false);
  const ids = new Set(fotosP.map(f => f.id)); const fotos = (await DB.all('fotos')).filter(f => ids.has(f.id)); const agora = Date.now();
  baixar(zip, nome); S.ultPac = { zip, nome };  // o pacote sempre é baixado; "Compartilhar pacote" manda o mesmo arquivo a outro app
  if (enviar) { S.avisoFech = { nome, mb: (zip.size / 1e6).toFixed(1), estado: 'tentando' }; enviarPacote(); }   // dispara já, enquanto o toque no botão ainda vale; não espera a folha fechar
  for (const f of fotos) { f.exportado = 1; f.nome = nomeFoto(f.nome); await DB.put('fotos', f); }
  for (const e of eventos) { e.exportado = 1; await DB.put('eventos', e); }
  // o que saiu neste fechamento, para "Gerar de novo o último pacote"
  S.meta.ultFech = { ts: agora, nome, ev: eventos.map(e => e.seq), fotos: fotos.map(f => f.id) }; await DB.put('meta', S.meta.ultFech, 'ultFech');
  S.meta.pendentes = 0; S.meta.ultimoFechamento = agora; S.meta.pendDesde = null;
  await DB.put('meta', 0, 'pendentes'); await DB.put('meta', S.meta.ultimoFechamento, 'ultimoFechamento'); await DB.put('meta', null, 'pendDesde');
  window.__ULTIMO_PACOTE__ = { nome, size: zip.size };
  render(); toast(`${nome} gerado (${(zip.size / 1e6).toFixed(1)} MB)${S.meta.conferente ? '' : ' – ATENÇÃO: sem nome do conferente'}`); return 'pacote';
}
// ciclo 20 (v1.13.0) – antes de gerar o pacote do dia: quem não saiu recebe a hora de saída (padrão: a do último registro daquele dia) e a falta
// do "Cheguei" ou do "Saí" do conferente pede a hora (em branco = pula). Ciclo 21a (v1.14.0): isso fica dentro da Revisão do dia, que abre sempre
// no "Fechar o dia" (também com nada a resolver) e deixa fechar com pendência – ela vai marcada no pacote (meta.pendencias).
// Devolve false se a pessoa cancelar (nada é gerado).
async function antesDeFechar() {
  if (!c20('fechar') || espelho()) return true;
  return telaRevisao({ fechar: true, dia: isoDia() });
}
// o que saiu no último fechamento: a lista guardada (v1.6.1 em diante) ou, para um fechamento feito numa versão anterior, os eventos e
// as fotos já exportados do mesmo dia do último fechamento, até a hora dele
async function doUltimoFechamento() {
  const u = S.meta.ultFech, t = S.meta.ultimoFechamento; if (!t) return null;
  if (u && u.ts === t) return { ev: new Set(u.ev), fotos: new Set(u.fotos) };
  const d0 = new Date(t); d0.setHours(0, 0, 0, 0); const dentro = x => x.exportado && x.ts >= d0.getTime() && x.ts <= t;
  return { ev: new Set((await DB.all('eventos')).filter(dentro).map(e => e.seq)), fotos: new Set((await DB.all('fotos')).filter(dentro).map(f => f.id)) };
}
// "Gerar de novo o último pacote": reexporta o que saiu no último fechamento (não marca nem desmarca nada)
async function gerarDeNovo() {
  const sel = await doUltimoFechamento(); if (!sel) { toast('Ainda não houve nenhum fechamento neste aparelho'); return null; }
  const { zip, nome, meta } = await montarPacote(false, sel);
  baixar(zip, nome); S.ultPac = { zip, nome }; window.__ULTIMO_PACOTE__ = { nome, size: zip.size };
  render(); toast(`${nome} gerado de novo: ${meta.n_eventos} alterações e ${meta.n_fotos} fotos do último fechamento`); return { zip, nome };
}
function avisoNadaNovo() {
  const u = S.meta.ultimoFechamento, d = u ? new Date(u) : null;
  const quando = d ? `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}` : '';
  modal(h('div', { class: 'ficha', id: 'nadaNovo' }, h('h2', {}, 'Nada novo para fechar'),
    h('p', { id: 'nadaNovoTxt' }, u ? `Nada novo desde o último fechamento (${quando}). Nenhum arquivo foi gerado.` : 'Ainda não há nenhum registro neste aparelho. Nenhum arquivo foi gerado.'),
    u ? h('p', { class: 'sub' }, 'Se o pacote daquele fechamento se perdeu, dá para gerá-lo de novo, com as mesmas alterações e fotos. No escritório nada entra duas vezes.') : null,
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnNadaFechar', onclick: fecharModal }, 'Fechar'),
      u ? h('button', { type: 'button', class: 'primary', id: 'btnGerarDeNovo', onclick: async () => { fecharModal(); await gerarDeNovo(); } }, '⬇ Gerar de novo o último pacote') : null)));
}

// v1.7.0 – envio do pacote do dia para a pasta compartilhada, pela folha de compartilhar do aparelho (o app não entra em conta nenhuma).
// Estados do aviso de fechamento: tentando → share (entregue) | toque (o navegador só abre a folha com um toque novo: fica o botão grande)
// | cancelado (a folha foi fechada sem enviar) | semshare (o navegador não compartilha arquivos: só o download).
// v1.7.1 – falha de campo (celular Android, Chrome): o botão "Enviar para o Drive" piscava e nada abria. O navigator.canShare() dos
// navegadores Chromium NÃO olha o tipo do arquivo (responde "pode" para qualquer um); quem recusa é o navigator.share(), com NotAllowedError
// ("Permission denied"), porque esses navegadores só compartilham os tipos de uma lista fixa (imagem, áudio, vídeo, texto e PDF) e o ZIP
// não está nela. A v1.7.0 lia esse erro como "falta um toque" e deixava o botão para sempre. Agora:
//  - Chromium + arquivo fora da lista → estado "tipo": nem tenta, não mostra botão, mostra o caminho manual;
//  - qualquer navegador que recuse o arquivo num toque direto no botão (ali não falta toque) → estado "recusado": diz o motivo na tela,
//    tira o botão e guarda a recusa para este navegador (meta shareRecusado), para não oferecer de novo o que não funciona.
// A extensão do arquivo não é trocada para passar pela lista: o pacote do dia é e continua sendo um ZIP.
const SHARE_CHROMIUM = /\.(avif|bmp|css|csv|ehtml|flac|gif|html?|ico|jfif|jpe?g|m4a|m4v|mp3|mp4|mpeg|mpg|oga|ogg|ogm|ogv|opus|pdf|pjp|pjpeg|png|shtml?|svgz?|text|tiff?|txt|wav|weba|webm|webp|xbm)$/i;
const SEM_SHARE_TXT = {
  semshare: 'Este navegador não compartilha arquivos',
  tipo: 'Este navegador não deixa compartilhar arquivo ZIP (só imagem, áudio, vídeo, texto e PDF)',
  recusado: 'Este navegador recusou o compartilhamento do pacote' };
// '' = dá para tentar a folha de compartilhar com este arquivo; senão, por que não dá (semshare | tipo | recusado)
function semShare(file) {
  if (!(navigator.share && navigator.canShare)) return 'semshare';
  let pode = false; try { pode = navigator.canShare({ files: [file] }); } catch { }
  if (!pode) return 'semshare';
  if (/(Chrome|Chromium)\/\d/.test(navigator.userAgent) && !SHARE_CHROMIUM.test(file.name)) return 'tipo';
  if (S.meta.shareRecusado && S.meta.shareRecusado === navigator.userAgent) return 'recusado';
  return '';
}
const semShareZip = () => semShare(new File([], 'PACOTE.zip', { type: 'application/zip' }));
const caminhoManual = nome => `O arquivo está em Downloads. Abra o Drive → + → Fazer upload → Downloads → ${nome}, dentro da pasta do projeto.`;
async function guardarRecusa() { S.meta.shareRecusado = navigator.userAgent; await DB.put('meta', S.meta.shareRecusado, 'shareRecusado'); }
// deToque = true quando vem direto do toque no botão (aí o navegador não pode alegar que falta um toque: recusa é recusa)
async function enviarPacote(deToque) {
  if (!S.ultPac || S.ultPac.backup) return 'nada';
  const { zip, nome } = S.ultPac, file = new File([zip], nome, { type: 'application/zip' });
  const marca = (e, motivo) => { if (S.avisoFech && S.avisoFech.nome === nome) { S.avisoFech.estado = e; S.avisoFech.motivo = motivo || ''; if (S.view === 'resumo') render(); if (e in SEM_SHARE_TXT) avisoSemZip(nome, S.avisoFech.mb); } window.__ENVIO__ = { estado: e, nome, motivo: motivo || '' }; return e; };
  const nao = semShare(file); if (nao) return marca(nao);
  try { await navigator.share({ files: [file], title: nome }); toast('Pacote entregue ao compartilhamento'); return marca('share'); }
  catch (x) {
    if (x && x.name === 'AbortError') return marca('cancelado');
    const motivo = `${(x && x.name) || 'erro'}${x && x.message ? ': ' + x.message : ''}`;
    if (deToque === true || !(x && x.name === 'NotAllowedError')) { if (x && x.name === 'NotAllowedError') await guardarRecusa(); return marca('recusado', motivo); }
    return marca('toque', motivo);   // tentativa automática ao terminar o pacote: pode ser só o toque que já venceu – o botão tira a dúvida
  }
}
// v1.11.0 – no celular o navegador recusa compartilhar ZIP e o app só baixa o pacote; o aviso pequeno foi ignorado em 19/11 e 23/11. Agora a tela fica
// bloqueada até "Entendi", com o nome do arquivo em destaque, e o Resumo repete o lembrete até o dia seguinte. Não é o #modal: não fecha tocando fora nem com Voltar.
// Nos testes antigos (window.__TEST__) só bloqueia se pedirem (__BLOQUEIO_DRIVE__).
const bloqueiaDrive = () => /Android|iPhone|iPad/.test(navigator.userAgent) && (!window.__TEST__ || !!window.__BLOQUEIO_DRIVE__);
function telaBloqueioDrive() {
  const L = S.meta.lembDrive; if (!L || L.ok || $('#bloqueioDrive')) return;
  document.body.append(h('div', { id: 'bloqueioDrive', role: 'alertdialog', 'aria-modal': 'true' }, h('div', { class: 'bd-box' },
    h('h2', {}, '⚠ O pacote AINDA NÃO foi para o Drive'), h('p', {}, 'Este navegador não envia arquivo ZIP. O pacote só foi baixado neste aparelho.'),
    h('p', { class: 'bd-arq', id: 'bloqueioArq' }, L.nome), h('p', { class: 'sub' }, `${L.mb} MB · pasta Downloads`),
    h('ol', {}, h('li', {}, 'Abra o app do Google Drive'), h('li', {}, 'Entre na pasta do projeto'), h('li', {}, 'Toque em + → Fazer upload → Downloads'), h('li', {}, 'Escolha o arquivo acima')),
    h('button', { type: 'button', class: 'primary big', id: 'btnEntendiDrive', onclick: async () => { S.meta.lembDrive = { ...S.meta.lembDrive, ok: Date.now() }; await DB.put('meta', S.meta.lembDrive, 'lembDrive'); $('#bloqueioDrive').remove(); if (S.view === 'resumo') render(); } }, 'Entendi – vou subir pelo app do Drive'))));
}
async function avisoSemZip(nome, mb) {
  if (!bloqueiaDrive() || (S.meta.lembDrive && S.meta.lembDrive.nome === nome)) return;
  S.meta.lembDrive = { nome, mb, dia: isoDia(), ok: 0 }; await DB.put('meta', S.meta.lembDrive, 'lembDrive'); telaBloqueioDrive(); if (S.view === 'resumo') render();
}
function lembreteDrive() {
  const L = S.meta.lembDrive; if (!L || L.dia !== isoDia()) return null;
  return h('section', { class: 'lemb-drive', id: 'lembDrive' }, h('b', {}, '📤 Subir pelo app do Drive'), h('span', { id: 'lembDriveArq' }, `${L.nome} (${L.mb} MB), na pasta Downloads. O app não consegue enviar este arquivo.`));
}
function avisoFechamento() {
  const a = S.avisoFech; if (!a) return null;
  const manual = a.estado in SEM_SHARE_TXT;   // sem folha de compartilhar para este arquivo: nada de botão, só o caminho à mão
  const txt = manual ? `${SEM_SHARE_TXT[a.estado]}${a.estado === 'recusado' && a.motivo ? ` (${a.motivo})` : ''}. O pacote foi baixado: envie pelo app do Drive.`
    : { tentando: 'Abrindo o compartilhamento…', share: 'Pacote entregue ao compartilhamento.', toque: 'O navegador pede um toque para abrir o compartilhamento: toque em "Enviar para o Drive".',
      cancelado: 'O compartilhamento foi fechado sem enviar. Para enviar, toque em "Enviar para o Drive".' }[a.estado];
  return h('div', { class: 'aviso-fech ' + a.estado + (manual ? ' manual' : ''), id: 'avisoFech', 'data-estado': a.estado },
    h('b', { id: 'avisoFechTit' }, `✔ Dia fechado – ${a.nome} (${a.mb} MB)`), h('p', { id: 'avisoFechTxt' }, txt),
    manual ? null : h('button', { type: 'button', class: 'primary big', id: 'btnEnviarDrive', onclick: () => enviarPacote(true) }, a.estado === 'share' ? '📤 Enviar de novo' : '📤 Enviar para o Drive'),
    h('p', { class: manual ? 'manual-drive' : 'sub', id: 'dicaDrive' }, manual ? caminhoManual(a.nome) : 'Na folha de compartilhar: Drive → "Salvar no Drive" → pasta do projeto. O arquivo também ficou na pasta de downloads.'),
    h('button', { type: 'button', id: 'btnAvisoFechX', onclick: () => { S.avisoFech = null; render(); } }, 'Dispensar'));
}
function baixar(zip, nome) { const a = h('a', { href: URL.createObjectURL(zip), download: nome }); document.body.append(a); a.click(); a.remove(); }
// "Compartilhar pacote": folha de compartilhamento do aparelho com o ZIP (para o app de nuvem). Se ainda não há pacote desta
// sessão, ou há alterações novas, fecha o dia antes (o pacote também é baixado). Navegador que não compartilha arquivos: só o download.
async function compartilhar() {
  const novo = !S.ultPac || S.ultPac.backup || (S.meta.pendentes || 0) > 0;
  if (novo) {
    S.ultPac = null; const r = await fecharDia(false, true); if (r === 'cancelado') return 'nada';
    if (r === 'nada' && !(await gerarDeNovo())) return 'nada';   // nada novo: compartilha de novo o pacote do último fechamento
  }
  if (!S.ultPac) return 'nada';
  const { zip, nome } = S.ultPac; const file = new File([zip], nome, { type: 'application/zip' });
  const nao = semShare(file);
  if (nao) {
    if (!novo) baixar(zip, nome);
    toast(`${SEM_SHARE_TXT[nao]} – o pacote foi baixado. ${caminhoManual(nome)}`); return 'download';
  }
  try { await navigator.share({ files: [file], title: nome }); toast('Pacote entregue ao compartilhamento'); return 'share'; }
  catch (x) {
    // v1.7.1 – recusa num toque direto no botão: não é falta de toque; diz o motivo, guarda a recusa e o botão vira "Baixar"
    if (x && x.name === 'NotAllowedError' && !novo) { await guardarRecusa(); render(); toast(`${SEM_SHARE_TXT.recusado} (${x.name}${x.message ? ': ' + x.message : ''}). ${caminhoManual(nome)}`); return 'recusado'; }
    // cancelado, ou o navegador recusou (pede um toque logo antes de abrir a folha, ou não aceita este tipo de arquivo): o pacote já foi baixado
    toast(x && x.name === 'AbortError' ? 'Compartilhamento cancelado – o pacote está na pasta de downloads'
      : `O compartilhamento não abriu (${(x && x.name) || 'erro'}${x && x.message ? ': ' + x.message : ''}) – o pacote está na pasta de downloads; toque de novo em "Compartilhar pacote" para tentar outra vez`);
    return 'pendente';
  }
}

// ---------- v1.10.0 (ciclo 16) – Diário de campo ----------
// Captura mínima, em campo, do que alimenta o relatório diário de atividades (feito no PC): chegada e saída, clima, fatos do dia, pendências,
// próximas atividades, pessoas no site e fotos de destaque. Tudo fica em meta "diario" ({ id: registro }), vai inteiro no pacote do dia
// (diario.json) e no backup, com hora automática e quem registrou. Nada é obrigatório.
// Regras: o Diário NÃO abre janela de sala, não torna sala inspecionada e não mexe em etapa de volume (o evento é do tipo "diario", que não
// conta como ação na sala). Editar e apagar: só no dia do registro; cada alteração guarda o que havia antes (hist). A pendência fica aberta
// de um dia para o outro até ser marcada como resolvida; o cadastro de pessoas se repete e não leva documento nem telefone.
// Versões anteriores do app ignoram o diario.json e o campo "diario" das fotos; esta versão aceita pacote e backup sem eles.
const DI_CLIMA = [['sol', '☀ Sol'], ['nublado', '☁ Nublado'], ['chuva', '🌧 Chuva']];
const DI_FATO = { executado: ['✅', 'Executado'], entrou: ['➡', 'Entrou no site'], saiu: ['⬅', 'Saiu do site'], visita: ['👥', 'Visita'], problema: ['⚠', 'Problema'], seguranca: ['⛑', 'Segurança'], anotacao: ['📝', 'Anotação'] };
// ciclo 21a: os botões do Diário. Entrou / Saiu saíram (agora é a Presença); Visita e o resto viram Anotação. Os registros antigos continuam aparecendo com o nome de antes.
// ciclo 21b: Executado, Problema e Segurança saem da lista (agora são Atividade e Ocorrência); os registros antigos continuam legíveis até migrar.
const DI_FATO_NOVOS = ['anotacao'];
const diReg = () => S.meta.diario || {};
const diLista = (k, f) => Object.values(diReg()).filter(r => r && r.k === k && !r.apagado && (!f || f(r))).sort((a, b) => (a.hora || a.ts) - (b.hora || b.ts));
const diHoje = k => diLista(k, r => r.dia === isoDia());
const diHora = ts => { const d = new Date(ts); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const diTs = (hhmm, base = Date.now()) => { const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || ''); if (!m) return base; const d = new Date(base); d.setHours(+m[1], +m[2], 0, 0); return d.getTime(); };
const diId = k => `${k}-${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`;
const diBr = iso => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso || '');
const diDoDia = r => r.dia === isoDia();   // editar e apagar: só no dia do registro
// vazio = ausente, '', 0, [] ou {} (campos novos do formato 4 num registro antigo não são alteração)
const diVazio = v => (v == null || v === '' || v === 0 || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length) ? null : v);
// ciclo 22g (item 9): nome com a caixa normalizada ao salvar – "OTAVIO FICTICIO", "Lauro ficticio" → "Otavio Ficticio", "Lauro Ficticio"; partículas
// (da, das, de, do, dos, e) em minúscula; palavra de caixa mista (McDonald) fica como foi digitada. Registro antigo só muda se o nome for salvo de novo.
const PARTICULAS = new Set(['da', 'das', 'de', 'do', 'dos', 'e']);
export function nomeCaixa(v) {
  const s = String(v ?? '').trim().replace(/\s+/g, ' '); if (!s) return s;
  return s.split(' ').map((w, i) => {
    if (!/\p{L}/u.test(w) || (w !== w.toLocaleUpperCase('pt-BR') && w !== w.toLocaleLowerCase('pt-BR'))) return w;
    const lw = w.toLocaleLowerCase('pt-BR'); if (i > 0 && PARTICULAS.has(lw)) return lw;
    return lw.split(/([-'’])/).map(p => /^[-'’]$/.test(p) ? p : p.charAt(0).toLocaleUpperCase('pt-BR') + p.slice(1)).join('');
  }).join(' ');
}
async function setDiario(k, id, patch, campo, valor) {
  podeRegistrar();
  if ((k === 'pessoa' || k === 'pres') && typeof patch.nome === 'string' && patch.nome.trim()) patch = { ...patch, nome: nomeCaixa(patch.nome) };   // ciclo 22g (item 9)
  const ts = Date.now(), por = S.meta.conferente || '', ant = diReg()[id];
  // ciclo 22b (item 23b): salvar sem mudar nada (✎ e "Salvar", inclusive em dia passado) não é alteração – nenhum evento, nenhuma correção no pacote
  if (ant && Object.keys(patch).every(c => JSON.stringify(diVazio(ant[c])) === JSON.stringify(diVazio(patch[c])))) return ant;
  const r = { ...(ant || { id, k, dia: isoDia(), ts, por, ts_lanc: ts, fmt: FORMATO_DIARIO }), ...patch, ts_edit: ts };
  // ciclo 21a: hora do fato (editável, inclusive dia anterior) e hora do lançamento (automática; só no pacote). Dia já fechado neste aparelho:
  // a alteração vai no próximo pacote como correção daquele dia (o escritório não reabre o dia; refaz a minuta ao lado).
  const hf = hFatoDe(r); if (hf) r.h_fato = hf; else if (!ant) r.h_fato = ts;
  // ciclo 21b: concluir uma atividade ou encerrar uma ocorrência aberta em dia já fechado não é correção daquele dia (é um fato de hoje);
  // grupo e modelo de atividade recorrente não são registro de dia
  const dMud = r.k === 'ativ' && patch.dia_fim ? patch.dia_fim : r.k === 'ocor' && patch.enc_dia ? patch.enc_dia : r.k === 'ativ' && patch.continua ? patch.continua
    : r.k === 'ativ' && patch.quem_dia ? patch.quem_dia : r.k === 'prox' && (patch.vagas || patch.encerrado_em) ? isoDia() : r.dia;   // ciclo 22f: a equipe do plano que muda no 2º dia não corrige o dia em que ele foi lançado
  if (!['grupo', 'ativmod', 'eq117'].includes(k) && diaFechado(dMud)) { r.corr_fechado = 1; r.corr_ts = ts; }
  if (ant) { const { hist, ...antes } = ant; r.hist = [...(hist || []), { ts, por, antes }].slice(-20); }   // o histórico guarda o que havia antes
  S.meta.diario = { ...diReg(), [id]: r }; await DB.put('meta', S.meta.diario, 'diario');
  await log('diario', id, campo, valor == null ? '' : String(valor).slice(0, 200), { k });
  return r;
}
const diApagar = (r, rotulo) => setDiario(r.k, r.id, { apagado: 1 }, 'apagado', rotulo || '');
// foto destaque: estrela numa foto já tirada (sala, item, preparação, plaqueta) – ela pode ir ao relatório diário sem fotografar de novo
const diDest = id => { const r = diReg()['dest-' + id]; return r && !r.apagado ? r : null; };
async function alternarDestaque(id) {
  const f = await DB.get('fotos', id); if (!f || f.desc) return false;
  const r = diDest(id);
  if (r && !diDoDia(r)) { toast('Destaque de outro dia: já foi para o relatório daquele dia'); return true; }
  if (r) { await setDiario('dest', r.id, { apagado: 1 }, 'destaque retirado', id); return false; }
  await setDiario('dest', 'dest-' + id, { foto: id, nome: nomeFoto(f.nome), dia: isoDia(), apagado: 0, sala: f.sala || '', item: f.item && !String(f.item).startsWith('SALA:') ? f.item : '', tag: f.tag || f.equip || '', tipo: f.prep ? 'prep' : f.plaqueta ? 'plaqueta' : f.reg ? 'sala' : 'item' }, 'foto destaque', id);
  return true;
}
// v1.10.1 – "Apagar" e a estrela ficam LADO A LADO, numa faixa própria no pé da miniatura (cada um com 44 px de altura; a estrela, 44 px de largura).
// Na v1.10.0 a estrela vinha numa linha a mais, a miniatura crescia e o meio dela passava a cair no botão "Apagar": tocar no meio da foto não abria
// a foto. A faixa não cobre a imagem; o toque na imagem, no nº da foto e no comentário abre a ficha da foto, como sempre.
const acoesFoto = (id, depois) => h('div', { class: 'ft-acoes', 'data-acoes': id, onclick: ev => ev.stopPropagation() }, btnApagar(id, depois), btnEstrela(id));
function btnEstrela(id) {
  const b = h('button', { type: 'button', class: 'mini estrela' + (diDest(id) ? ' on' : ''), 'data-estrela': id, 'aria-pressed': String(!!diDest(id)), title: 'Foto destaque: pode ir ao relatório diário',
    onclick: async ev => { ev.stopPropagation(); ev.preventDefault(); const on = await alternarDestaque(id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? '★' : '☆'; toast(on ? `Foto ${id} em destaque no Diário de hoje` : `Foto ${id} sem destaque`); } }, diDest(id) ? '★' : '☆');
  return b;
}
function cartaoDiario() {
  const pts = diHoje('ponto'), cl = diReg()['clima-' + isoDia()] || {}, nf = diHoje('fato').length, np = diLista('pend', r => !r.resolvida).length, pes = diHoje('pres');
  const che = pts.find(p => p.tipo === 'cheguei'), sai = [...pts].reverse().find(p => p.tipo === 'sai');
  const txt = [che ? `cheguei ${diHora(che.hora)}` : 'sem chegada', sai ? `saí ${diHora(sai.hora)}` : null, cl.manha || cl.tarde ? `clima ${[cl.manha, cl.tarde].filter(Boolean).join(' / ')}` : 'sem clima',
    `${nf} fato${nf === 1 ? '' : 's'}`, `${diLista('ativ', atAndamento).length} atividade(s) em andamento`, `${diLista('ocor', ocAberta).length} ocorrência(s) aberta(s)`, `${np} pendência${np === 1 ? '' : 's'} aberta${np === 1 ? '' : 's'}`, `${pes.reduce((a, p) => a + (p.equipe ? +p.n || 1 : 1), 0)} pessoa(s)`, `preparação do site ${prepItens().filter(b => (S.meta.prep[b.id] || {}).feito).length} de ${prepItens().length}`].filter(Boolean).join(' · ');
  return h('section', { class: 'diario-card', id: 'cardDiario', onclick: abrirDiario },
    h('div', { class: 'dc-l' }, h('b', {}, '📓 Diário de hoje e Preparação do site'), h('span', { id: 'cardDiarioTxt' }, txt)), h('button', { type: 'button', class: 'primary', id: 'btnAbrirDiario' }, 'Abrir'));
}
function abrirDiario() { if (!S.seed) return; modal(telaDiario()); }
// ciclo 22b (item 15): versão do pacote de dados AAAAMMDD-HHMM → "importe o pacote de dados de dd/mm" enquanto o aparelho tiver um mais velho
const dadosVelhos = () => !!(S.meta.dadosNovos && S.seed && String(S.seed.versao || '') < S.meta.dadosNovos);
const avisoDadosVelhos = id => (dadosVelhos() ? h('p', { class: 'di-aviso', id, role: 'alert' }, `⚠ O escritório tem dados oficiais mais novos: importe o pacote de dados de ${S.meta.dadosNovos.slice(6, 8)}/${S.meta.dadosNovos.slice(4, 6)} (Resumo → carregar pacote de dados).`) : null);
function telaDiario() {
  // v1.10.2: redesenhar a tela do Diário mantém a rolagem (antes cada toque voltava para o alto da tela)
  const dia = isoDia(), re = () => { const st = ($('#modal .mbox') || {}).scrollTop || 0; modal(telaDiario()); const bx = $('#modal .mbox'); if (bx) bx.scrollTop = st; };
  const sec = (id, tit, ...k) => h('section', { class: 'di-sec', id }, h('h3', {}, tit), ...k);
  const lixo = (r, rot) => h('button', { type: 'button', class: 'mini apagar', 'data-diapagar': r.id, title: 'Apagar (só no dia do registro)', onclick: async () => { if (!confirm(`Apagar "${rot}"?`)) return; await diApagar(r, rot); re(); } }, '🗑');
  // 1. Cheguei / Saí – aceita mais de um período no dia; a hora é a do toque e pode ser acertada
  const pts = diHoje('ponto');
  const ponto = async tipo => { const ts = Date.now(); await setDiario('ponto', diId('ponto'), { tipo, hora: ts }, tipo === 'cheguei' ? 'Cheguei' : 'Saí', diHora(ts));
    // v1.11.0 – pessoa fixa: presente por padrão nos dias com Cheguei. Quem foi desmarcado hoje continua desmarcado (o registro do dia já existe).
    if (tipo === 'cheguei' && !inspLigada()) await setInspecao(1, 'novo dia (Cheguei)');   // ciclo 22e: a chave volta a ligada a cada novo dia
    if (tipo === 'cheguei') for (const p of diLista('pessoa', r => !r.inativa && r.fixa)) { const pid = `pres-${dia}-${p.id}`; if (!diReg()[pid]) await setDiario('pres', pid, { pessoa: p.id, nome: p.nome, empresa: p.empresa || '', funcao: p.funcao || '', equipe: p.equipe ? 1 : 0, n: p.equipe ? (+p.n || 1) : 1, apagado: 0, dia, ent: diHora(ts), auto_fixa: 1 }, 'no site (fixa)', p.nome); }   // ciclo 21a: entrada = a hora do Cheguei
    toast(`${tipo === 'cheguei' ? 'Chegada' : 'Saída'} registrada às ${diHora(ts)}`);
    // ciclo 22e (item 3): no "Saí", "a chuva parou o trabalho?" ainda sem resposta → pergunta (Sim / Não); "Agora não" deixa sem resposta (RDA: "—")
    const cl0 = diReg()['clima-' + dia] || {};
    if (tipo === 'sai' && !cl0.parou && c22e('chuva')) {
      const resp = async v => { if (v) await setDiario('clima', 'clima-' + dia, { parou: v }, 'clima parou', v); re(); };
      modal(h('div', { class: 'ficha', id: 'chuvaSai' }, h('h2', {}, '🌧 A chuva parou o trabalho hoje?'),
        h('p', { class: 'sub' }, 'Vai para o RDA (Condições do dia). Sem resposta, o RDA mostra "—".'),
        h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnChuvaDepois', onclick: () => resp('') }, 'Agora não'),
          h('button', { type: 'button', id: 'btnChuvaN', onclick: () => resp('N') }, 'Não'), h('button', { type: 'button', class: 'primary', id: 'btnChuvaS', onclick: () => resp('S') }, 'Sim'))));
      return; }
    re(); };
  const s1 = sec('diPonto', 'Cheguei / Saí',
    h('div', { class: 'di-bts' }, h('button', { type: 'button', class: 'big di-che', id: 'btnCheguei', onclick: () => ponto('cheguei') }, '🟢 Cheguei'), h('button', { type: 'button', class: 'big di-sai', id: 'btnSai', onclick: () => ponto('sai') }, '🔴 Saí')),
    h('div', { class: 'di-lista', id: 'diPontos' }, pts.map(p => h('div', { class: 'di-l', 'data-ponto': p.tipo },
      h('b', {}, p.tipo === 'cheguei' ? 'Cheguei' : 'Saí'),
      h('input', { type: 'time', value: diHora(p.hora), 'data-pontohora': p.id, onchange: async ev => { if (!ev.target.value) return; await setDiario('ponto', p.id, { hora: diTs(ev.target.value, p.hora) }, 'hora', ev.target.value); re(); } }), lixo(p, `${p.tipo === 'cheguei' ? 'Cheguei' : 'Saí'} ${diHora(p.hora)}`)))),
    pts.length ? null : h('p', { class: 'sub' }, 'Um toque registra a hora. Se faltar um dos dois, o escritório usa a 1ª e a última ação do dia e avisa que foi deduzido.'));
  // 2. Clima – manhã e tarde, um toque cada; "a chuva parou o trabalho?"
  const cl = diReg()['clima-' + dia] || {};
  const setClima = async (campo, v) => { await setDiario('clima', 'clima-' + dia, { [campo]: cl[campo] === v ? '' : v }, 'clima ' + campo, cl[campo] === v ? '' : v); re(); };
  const linhaClima = (campo, rot) => h('div', { class: 'di-l' }, h('b', {}, rot), h('div', { class: 'di-seg' }, DI_CLIMA.map(([v, t]) => h('button', { type: 'button', class: 'chip' + (cl[campo] === v ? ' on' : ''), 'data-clima': `${campo}:${v}`, 'aria-pressed': String(cl[campo] === v), onclick: () => setClima(campo, v) }, t))));
  const s2 = sec('diClima', 'Clima', linhaClima('manha', 'Manhã'), linhaClima('tarde', 'Tarde'),
    h('div', { class: 'di-l' }, h('b', {}, 'A chuva parou o trabalho?'), h('div', { class: 'di-seg' }, [['S', 'Sim'], ['N', 'Não']].map(([v, t]) => h('button', { type: 'button', class: 'chip' + (cl.parou === v ? ' on' : ''), 'data-clima': `parou:${v}`, 'aria-pressed': String(cl.parou === v), onclick: () => setClima('parou', v) }, t)))));
  // 3. Fato do dia
  const fatos = diHoje('fato').filter(r => !r.migrado_para);   // ciclo 21a: Entrou / Saiu já migrado para Presença não aparece duas vezes
  // ciclo 21b: quatro registros – Presença (seção própria), Atividade, Ocorrência e Anotação. Executado, Problema e Segurança saíram dos botões; os antigos continuam na lista
  const s3 = sec('diFatos', 'Registros do dia',
    h('div', { class: 'di-grade' }, h('button', { type: 'button', class: 'big di-f ativ', 'data-reg': 'atividade', id: 'btnRegAtiv', onclick: () => formAtividade(null, { depois: re }) }, '🛠 Atividade'),
      h('button', { type: 'button', class: 'big di-f ocor', 'data-reg': 'ocorrencia', id: 'btnRegOcor', onclick: () => formOcorrencia(null, { depois: re }) }, '⚠ Ocorrência'),
      DI_FATO_NOVOS.map(t => { const [ic, nm] = DI_FATO[t]; return h('button', { type: 'button', class: 'big di-f ' + t, 'data-fato': t, 'data-reg': t, onclick: () => formFato(t) }, `${ic} ${nm}`); })),
    h('div', { class: 'di-lista', id: 'diFatosLista' }, fatos.map(r => { const [ic, nm] = DI_FATO[r.tipo] || ['•', r.tipo];
      const th = h('span', { class: 'prep-th' }); DB.all('fotos').then(fs => fs.filter(f => f.diario === r.id && !f.desc).forEach(f => { const im = h('img', { alt: f.id }); urlFoto(f.id).then(u => { if (u) im.src = u; }); th.append(h('figure', { 'data-foto': f.id }, im)); }));
      return h('div', { class: 'di-l di-fato', 'data-fatoid': r.id, 'data-fatotipo': r.tipo },
        h('div', { class: 'di-txt' }, h('b', {}, `${diHora(r.hora)} · ${ic} ${nm}`), r.nota_app ? h('small', { class: 'di-interno', 'data-notaapp': r.id }, '📱 nota do app – só no histórico') : r.interno ? h('small', { class: 'di-interno', 'data-interno': r.id }, '🔒 interno – não vai ao RDA da MD') : null, h('span', {}, [r.oque, r.quem, r.txt].filter(Boolean).join(' · ') || '(sem texto)'),
          r.sala || r.tag ? h('small', {}, [r.sala ? `sala ${r.sala}` : '', r.tag ? `equipamento ${r.tag}` : ''].filter(Boolean).join(' · ')) : null, r.pend ? h('small', { class: 'di-virou' }, 'virou pendência') : null, th),
        h('div', { class: 'di-ac' },
          r.tipo === 'problema' && !r.pend && !r.interno ? h('button', { type: 'button', class: 'mini', 'data-virar': r.id, title: 'Criar uma pendência com este texto', onclick: async () => {
            const pid = diId('pend'); await setDiario('pend', pid, { desc: r.txt || 'Problema', resp: '', prazo: '', resolvida: '', de_fato: r.id }, 'nova pendência', r.txt); await setDiario('fato', r.id, { pend: pid }, 'virou pendência', pid); toast('Pendência aberta'); re(); } }, '→ pendência') : null,
          h('button', { type: 'button', class: 'mini', 'data-fatoedit': r.id, onclick: () => formFato(r.tipo, r) }, '✎'), lixo(r, `${nm} ${diHora(r.hora)}`))); })));
  // 4. Pendências – ficam abertas de um dia para o outro
  const abertas = diLista('pend', r => !r.resolvida), resHoje = diLista('pend', r => r.resolvida === dia);
  const pd = h('input', { type: 'text', id: 'pendDesc', placeholder: `descrição – ${DITAR}`, maxlength: 300 }), pr = h('input', { type: 'text', id: 'pendResp', placeholder: 'responsável', maxlength: 80 }), pz = h('input', { type: 'date', id: 'pendPrazo' });
  const addPend = async () => { const d = pd.value.trim(); if (!d) { toast('Escreva a descrição da pendência'); pd.focus(); return; } await setDiario('pend', diId('pend'), { desc: d, resp: pr.value.trim(), prazo: pz.value || '', resolvida: '' }, 'nova pendência', d); re(); };
  const s4 = sec('diPend', `Pendências (${abertas.length} aberta${abertas.length === 1 ? '' : 's'})`,
    h('div', { class: 'di-lista', id: 'diPendLista' }, [...abertas, ...resHoje].map(r => h('div', { class: 'di-l di-pend' + (r.resolvida ? ' res' : ''), 'data-pendid': r.id, 'data-pend': r.resolvida ? 'resolvida' : 'aberta' },
      h('div', { class: 'di-txt' }, h('b', {}, r.desc), h('small', {}, [r.resp ? `responsável: ${r.resp}` : 'sem responsável', r.prazo ? `prazo ${diBr(r.prazo)}` : 'sem prazo', `aberta em ${diBr(r.dia)}`, r.resolvida ? `resolvida em ${diBr(r.resolvida)}` : ''].filter(Boolean).join(' · '))),
      h('div', { class: 'di-ac' },
        r.resolvida ? h('button', { type: 'button', class: 'mini', 'data-reabrir': r.id, onclick: async () => { await setDiario('pend', r.id, { resolvida: '', res_ts: 0 }, 'pendência reaberta', r.desc); re(); } }, '↩ reabrir')
          : h('button', { type: 'button', class: 'mini primary', 'data-resolver': r.id, onclick: async () => { await setDiario('pend', r.id, { resolvida: dia, res_ts: Date.now(), res_por: S.meta.conferente || '' }, 'pendência resolvida', r.desc); toast('Pendência resolvida'); re(); } }, '✔ Resolvida'),
        diDoDia(r) && !r.resolvida ? lixo(r, r.desc) : null)))),
    h('div', { class: 'di-form' }, pd, pr, h('label', {}, 'Prazo ', pz), h('button', { type: 'button', id: 'btnPendNova', onclick: addPend }, '+ Pendência')));
  // 5. Planejar (ciclo 22b, item 5): o "+ Próxima" virou "📅 Planejar" – visita / atividade planejada (data, empresa, nome, o que vai fazer, sala,
  // recorrência). As do dia aparecem em "Esperados hoje", na Presença; aqui ficam as dos próximos dias e as recorrentes.
  const prox = planos().filter(r => planVivo(r, dia)).sort((a, b) => planRec(a) - planRec(b) || (a.data || '').localeCompare(b.data || ''));
  const s5 = sec('diProx', '📅 Planejadas',
    h('div', { class: 'di-lista', id: 'diProxLista' }, prox.map(r => h('div', { class: 'di-l', 'data-proxid': r.id }, h('div', { class: 'di-txt' }, h('b', {}, planRec(r) ? `🔁 toda ${semRot(r)}` : planQuando(r)), h('span', {}, planRot(r)), planInf(r) ? h('small', {}, planInf(r)) : null),
      planRec(r) ? null : h('button', { type: 'button', class: 'mini', 'data-proxedit': r.id, title: 'Mudar período, equipe, empresa ou aviso', onclick: () => editarPlano(r, dia, re) }, '✎'),
      planPer(r) ? h('button', { type: 'button', class: 'mini', 'data-proxencerrar': r.id, title: 'Encerrar o plano (não aparece mais em Esperados)', onclick: async () => {
        if (!confirm(`Encerrar o plano "${r.txt}"?\nA atividade aberta, se houver, continua em andamento até ser concluída.`)) return; await setDiario('prox', r.id, { encerrado_em: dia }, 'plano encerrado', r.txt); re(); } }, '✕ encerrar') : null,
      planRec(r) ? h('button', { type: 'button', class: 'mini', 'data-proxparar': r.id, title: 'Parar de repetir', onclick: async () => { if (!confirm(`Parar a recorrente "${r.txt}"?`)) return; await setDiario('prox', r.id, { ativo: 0 }, 'recorrente parada', r.txt); re(); } }, '✕')
        : diDoDia(r) ? lixo(r, r.txt) : null))),
    formPlanejar(dia, re));
  // 6. Presença (ciclo 21a) – tela única de pessoas: no site agora, fixos que não chegaram, saíram hoje; sem saída de dia anterior em destaque
  const s6 = secPresenca(dia, re);
  // 7. Fotos do dia (ciclo 22b, item 16): todas as fotos do dia, também as tiradas dentro de atividades, ocorrências e anotações, em ordem de hora,
  // com a origem ("Atividade 3 – elevador"); a mesma foto, sem cópia. Só na tela (o RDA não muda por isto). A estrela de destaque continua.
  const dest = diHoje('dest'), dth = h('span', { class: 'prep-th', id: 'diDestaques' });
  for (const d of dest) { const im = h('img', { alt: d.foto }); urlFoto(d.foto).then(u => { if (u) im.src = u; }); dth.append(h('figure', { 'data-foto': d.foto }, im, h('figcaption', {}, d.foto), btnEstrela(d.foto))); }
  const fdia = h('div', { class: 'prep-th fotos-dia', id: 'diFotosDia' }), nfd = h('span', { id: 'diFotosDiaN' }, '');
  fotosDoDia(dia).then(L => { nfd.textContent = ` (${L.length})`; for (const { f, origem } of L) { const im = h('img', { alt: f.id }); urlFoto(f.id).then(u => { if (u) im.src = u; });
    fdia.append(h('figure', { 'data-foto': f.id, 'data-fotoorigem': origem }, im, h('figcaption', {}, `${diHora(f.ts)} · ${origem}${f.com ? ' – ' + f.com : ''}`), f.diario ? null : btnEstrela(f.id))); } });
  const s7 = sec('diDest', '📷 Fotos do dia', h('b', {}, 'Todas as fotos do dia', nfd), fdia, h('b', {}, `Fotos destaque (${dest.length})`), dth,
    h('p', { class: 'sub' }, 'Para destacar uma foto já tirada (sala, item, preparação, plaqueta), toque na estrela ☆ ao lado dela. Ela pode ir ao relatório diário sem fotografar de novo.'));
  return h('div', { class: 'ficha diario', id: 'telaDiario', 'data-dia': dia }, h('h2', {}, `📓 Diário de hoje · ${diBr(dia)}`),
    h('p', { class: 'sub' }, 'Nada é obrigatório. Cada registro leva a hora e quem registrou, e vai no pacote do dia. Outro dia (lançar com hora passada ou corrigir): Revisão do dia.'),
    h('div', { class: 'di-bts' }, h('button', { type: 'button', id: 'btnRevisao', onclick: () => abrirRevisao() }, '🗓 Revisão do dia')), avisoDadosVelhos('avisoDadosVelhos'),
    s1, s2, s3, secAtividades(dia, re), secOcorrencias(dia, re), secPrep(re), s4, s5, s6, s7, h('div', { class: 'acts' }, h('button', { type: 'button', class: 'primary', id: 'btnDiarioFechar', onclick: fecharModal }, 'Fechar')));
}
// fato do dia: tipo + uma frase + fotos (ciclo 22b: sem limite; antes, até 2) + hora; sala e equipamento são opcionais. Ciclo 21a: Anotação (texto livre, fotos opcionais) no lugar de
// Visita; Entrou / Saiu não se lança mais (é a Presença) – o registro antigo ainda abre para corrigir o texto, sem foto (dados pessoais).
// opt.dia: lançar com hora passada em outro dia (Revisão do dia); opt.depois: para onde voltar ao salvar ou cancelar (padrão: o Diário).
function formFato(tipo, r, pre = '', opt = {}) {
  const novo = !r, id = r ? r.id : diId('fato'), [ic, nm] = DI_FATO[tipo] || ['•', tipo], ent = tipo === 'entrou' || tipo === 'saiu'; let salvo = false;
  const dia = r ? r.dia : (opt.dia || isoDia()), outroDia = dia !== isoDia(), volta = opt.depois || (() => modal(telaDiario()));
  const hora = h('input', { type: 'time', name: 'hora', id: 'fatoHora', value: r ? diHora(r.hora) : (outroDia ? '' : diHora(Date.now())), required: outroDia });
  const txt = h('textarea', { name: 'txt', id: 'fatoTxt', rows: 3, maxlength: 600, placeholder: `${tipo === 'anotacao' ? 'chuva, telefonema, aviso… ' : ''}uma frase, sem CPF/RG/placa – ${DITAR}` }, r ? r.txt || '' : pre);
  const interno = h('input', { type: 'checkbox', id: 'fatoInterno', checked: !!(r && r.interno) });
  // ciclo 22j (item 8): "nota do app" – observação sobre o próprio app; só histórico. Vai também como interna, para um escritório com programa antigo não a mostrar
  const notaApp = h('input', { type: 'checkbox', id: 'fatoNotaApp', checked: !!(r && r.nota_app), disabled: false, onchange: ev => { interno.disabled = ev.target.checked; if (ev.target.checked) interno.checked = true; } }); if (r && r.nota_app) interno.disabled = true;
  const oque = h('input', { type: 'text', name: 'oque', id: 'fatoOque', maxlength: 160, placeholder: 'veículo (sem placa), material, equipamento…', value: r ? r.oque || '' : '' });
  const quem = h('input', { type: 'text', name: 'quem', id: 'fatoQuem', maxlength: 120, placeholder: 'quem / empresa', value: r ? r.quem || '' : '' });
  const sala = h('input', { type: 'text', name: 'sala', id: 'fatoSala', list: 'dlSalas', maxlength: 60, placeholder: 'sala (opcional)', autocomplete: 'off', value: r ? r.sala || '' : '' });
  const tag = h('input', { type: 'text', name: 'tag', id: 'fatoTag', list: 'dlTags', maxlength: 60, placeholder: 'equipamento (opcional)', autocomplete: 'off', value: r ? r.tag || '' : '' });
  const box = h('span', { class: 'prep-th', id: 'fatoFotos' }), cont = h('span', { id: 'fatoNFotos' }, '');
  const minhas = async () => (await DB.all('fotos')).filter(f => f.diario === id && !f.desc);
  const desenha = async () => { const fs = await minhas(); box.innerHTML = ''; cont.textContent = ` ${fs.length} foto(s)`;   // ciclo 22b (item 17): sem limite
    for (const f of fs) { const im = h('img', { alt: f.id }); urlFoto(f.id).then(u => { if (u) im.src = u; }); box.append(h('figure', { 'data-foto': f.id }, im, btnApagar(f.id, desenha))); } };
  const inFoto = ent ? null : h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, id: 'inFotoFato', onchange: async ev => {
    const fl = [...ev.target.files]; ev.target.value = '';
    for (const f1 of fl) await addFoto(f1, null, 'DIARIO', { diario: id });
    desenha(); } });
  const lab = ent ? null : h('label', { class: 'btn', id: 'btnFotoFato' }, c20('galeria') ? '📷 Câmera' : '📷 Foto', inFoto);
  const labG = !ent && c20('galeria') ? btnGaleria('inFotoFatoGal', async (f1, gx) => { await addFoto(f1, null, 'DIARIO', { diario: id, ...gx }); desenha(); }) : null;
  const form = h('form', { class: 'ficha', id: 'formFato', 'data-fato': tipo, 'data-dia': dia, onsubmit: async ev => {
    ev.preventDefault();
    if (outroDia && !hora.value) { toast('Informe a hora do fato'); hora.focus(); return; }
    const v = { tipo, dia, hora: r && r.hora && hora.value === diHora(r.hora) ? r.hora : diTsDia(hora.value, dia) || (r ? r.hora : Date.now()), txt: txt.value.trim(), oque: ent ? oque.value.trim() : '', quem: ent ? quem.value.trim() : '', sala: sala.value.trim(), tag: tag.value.trim(), interno: interno.checked || notaApp.checked ? 1 : 0, ...(notaApp.checked || (r && r.nota_app) ? { nota_app: notaApp.checked ? 1 : 0 } : {}) };
    if (!v.txt && !v.oque && !(await minhas()).length) { toast('Escreva uma frase ou tire uma foto'); return; }
    await setDiario('fato', id, v, novo ? `fato: ${nm}` : `fato editado: ${nm}`, v.txt || v.oque); salvo = true; toast(`${nm} registrado às ${diHora(v.hora)}${outroDia ? ' de ' + diBr(dia) : ''}`); volta();
  } }, h('h2', {}, `${ic} ${nm}${outroDia ? ' · ' + diBr(dia) : ''}`),
    ent ? h('p', { class: 'sub', id: 'fatoEntAviso' }, 'Registro antigo. Entrada e saída de pessoa agora é a Presença (sem foto). Aqui só dá para corrigir o texto.') : null,
    // ciclo 22e (item 4): para que serve a Anotação (no RDA vai a "Observações do dia", fora da tabela de Atividades)
    tipo === 'anotacao' ? h('p', { class: 'sub', id: 'fatoAjuda' }, 'Anotação = instrução, decisão ou aviso recebido, sem execução (ex.: "João orientou não responder diretamente ao visitante"). ',
      'Pedido que vira trabalho é Atividade (ex.: "João pediu fotos do SEZ" → atividade "tirar fotos"); trabalho de terceiro no site também é Atividade.') : null,
    h('div', { class: 'grid' }, h('label', {}, outroDia ? `Hora (${diBr(dia)})` : 'Hora', hora),
      ent ? h('label', {}, 'O quê', oque) : null, ent ? h('label', {}, 'Quem / empresa', quem) : null,
      h('label', { class: 'full' }, ent ? 'Finalidade / observação' : tipo === 'anotacao' ? 'Anotação' : 'O que aconteceu', txt),
      h('label', {}, 'Sala (opcional)', sala), h('label', {}, 'Equipamento (opcional)', tag),
      h('label', { class: 'chk full', id: 'fatoInternoL' }, interno, ' Interno – não vai ao RDA da MD'),
      tipo === 'anotacao' ? h('label', { class: 'chk full', id: 'fatoNotaAppL' }, notaApp, ' Nota do app – só no histórico (não vai a RDA, relatório, base nem vista)') : null,
      tipo === 'anotacao' ? h('p', { class: 'sub full', id: 'fatoSugInterno' }, '💡 Instrução comercial do cliente costuma ser interna: marque "Interno".') : null),
    h('datalist', { id: 'dlSalas' }, todasSalas().filter(s => s.tipo !== 'bloco' && s.tipo !== 'marca' && s.codigo && s.codigo !== '?').slice(0, 400).map(s => h('option', { value: s.codigo }, s.nome || ''))),
    h('datalist', { id: 'dlTags' }, ((S.seed && S.seed.equips) || []).map(e => h('option', { value: e.tag }, e.nome || ''))),
    ent ? null : h('div', { class: 'fotos' }, h('b', {}, 'Fotos (opcionais)'), cont, box, lab, labG),
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnFatoCancelar', onclick: async () => {
      if (novo) for (const f of await minhas()) await apagarFoto(f.id);   // fato novo cancelado: as fotos tiradas para ele não ficam soltas
      salvo = true; volta(); } }, 'Cancelar'), h('button', { type: 'submit', class: 'primary', id: 'btnFatoSalvar' }, 'Salvar')));
  modal(form); desenha();
}

// ---------- ciclo 21a (v1.14.0) – Presença, campos comuns e Revisão do dia ----------
// Todo registro novo do Diário leva h_fato (hora do fato, editável, inclusive em dia anterior) e ts_lanc (hora do lançamento, automática: vai no
// pacote e só aparece aqui, como "lançada às hh:mm", na Revisão do dia). O diario.json passa ao formato 2; o escritório continua lendo os anteriores.
// Presença = o registro "pres" (um por pessoa e dia), numa tela só. Não leva foto (regra de dados pessoais: nunca documento). O Cheguei / Saí do
// conferente é a presença dele: o mesmo registro "ponto", mostrado na lista.
const FORMATO_DIARIO = 5;   // ciclo 22g: formato 5 = + registro do dia da atividade (k 'ativd'); o escritório continua lendo o 4. ciclo 21b: formato 3 (Atividade, Ocorrência, Grupo, modelo de atividade recorrente); o escritório lê o 1, o 2 e o 3
const diTsDia = (hhmm, dia) => { const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || ''); if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(dia || '')) return 0; return new Date(+dia.slice(0, 4), +dia.slice(5, 7) - 1, +dia.slice(8, 10), +m[1], +m[2], 0, 0).getTime(); };
const hFatoDe = r => r.k === 'pres' ? (diTsDia(r.ent, r.dia) || diTsDia(r.sai, r.dia)) : (r.k === 'fato' || r.k === 'ponto') ? +r.hora || 0 : r.k === 'ativ' ? +r.ini || 0 : r.k === 'ocor' ? +r.visto || 0 : 0;
const diaFechado = d => { const u = S.meta.ultimoFechamento; return !!u && !!d && d < isoDia() && d <= isoLocal(u).slice(0, 10); };
const lancadaDepois = r => !!(r && r.ts_lanc && r.h_fato && r.ts_lanc - r.h_fato > 30 * 60e3);
const rotLancada = r => { const d = isoLocal(r.ts_lanc).slice(0, 10); return `lançada ${d !== r.dia ? 'em ' + diBr(d).slice(0, 5) + ' ' : ''}às ${diHora(r.ts_lanc)}`; };
const semNome = r => !!r && r.k === 'pres' && (!!r.nome_pend || !String(r.nome || '').trim());
const nomePres = r => (semNome(r) ? '(nome a completar)' : r.nome || '') + (r.equipe ? ` (equipe de ${+r.n || 1})` : '');
const presAberta = r => !!r && r.k === 'pres' && !r.apagado && !r.nao_veio && !String(r.sai || '').trim();
const fotoSemSala = f => !f.desc && !f.diario && !f.prep && !f.plaqueta && !f.item && !f.sala_id && !f.do_pc;
// ciclo 22b (item 16): as fotos do dia com a origem de cada uma (a atividade leva o nº dela no dia, na ordem do início)
async function fotosDoDia(dia) {
  const fs = (await DB.all('fotos')).filter(f => !f.desc && f.ts && isoLocal(f.ts).slice(0, 10) === dia).sort((a, b) => a.ts - b.ts), D = diReg();
  const ativs = diLista('ativ', a => a.sit !== 'na' && (a.dia === dia || a.dia_fim === dia || (a.dia < dia && (atAndamento(a) || (a.dia_fim || '') > dia)))).sort((a, b) => (a.ini || 0) - (b.ini || 0));
  const nAt = id => ativs.findIndex(a => a.id === id) + 1, curto = t => { const x = String(t || '').trim(); return x.length > 40 ? x.slice(0, 40) + '…' : x; };
  return fs.map(f => { const r = f.diario ? D[f.diario] : null;
    const origem = r && r.k === 'ativ' ? `Atividade ${nAt(r.id) || ''} – ${curto(r.txt)}`.replace('Atividade  – ', 'Atividade – ') : r && r.k === 'ocor' ? `Ocorrência – ${curto(r.txt)}` : r && r.k === 'fato' ? `${(DI_FATO[r.tipo] || ['', 'Anotação'])[1]} – ${curto(r.txt)}`
      : f.diario ? 'Diário' : f.prep ? 'Preparação do site' : f.plaqueta ? `Plaqueta ${f.tag || ''}`.trim() : f.reg || f.sala_id ? `Sala ${f.sala || ''}`.trim() : f.item ? `Volume ${(S.byId.get(f.item) || {}).tag || f.item}` : `Sala ${f.sala || ''}`.trim();
    return { f, origem }; });
}
// ciclo 22b (item 22): local da atividade, da ocorrência e da visita planejada – sala do prédio OU área externa (as EXT.* do pacote de dados), com
// um detalhe livre (ex.: "tanques de diesel"). A área externa guarda também o nome (sala_nome), para o PC escrever sem o pacote de dados.
const areasExternas = () => todasSalas().filter(s => s.tipo === 'externa' && s.codigo && s.id !== 'EXT.AEREA');
const rotSala = (cod, det, nome) => { if (!cod && !det) return ''; const s = cod && todasSalas().find(x => x.codigo === cod || x.id === cod);
  const base = (s && s.tipo === 'externa') || String(cod || '').startsWith('EXT.') ? ((s && s.nome) || nome || cod) : cod ? `sala ${cod}` : ''; return [base, det].filter(Boolean).join(det && base ? ' – ' : ''); };
function campoLocal(id, sala = '', det = '', ph = 'sala') {
  const inp = h('input', { type: 'text', id, list: 'dlSalas', maxlength: 60, placeholder: `${ph} (ou toque numa área externa)`, autocomplete: 'off', value: sala });
  const dt_ = h('input', { type: 'text', id: id + 'Det', maxlength: 120, placeholder: 'detalhe do local (opcional, ex.: tanques de diesel)', value: det });
  const chips = h('div', { class: 'di-seg ext-chips', id: id + 'Ext' }, areasExternas().map(s => h('button', { type: 'button', class: 'chip sm' + (s.codigo === sala ? ' on' : ''), 'data-ext': s.codigo,
    onclick: ev => { inp.value = s.codigo; chips.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === ev.target)); } }, `🌳 ${s.nome || s.codigo}`)));
  inp.addEventListener('input', () => chips.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c.dataset.ext === inp.value.trim())));
  const valor = () => { const v = inp.value.trim(), s = v && todasSalas().find(x => x.codigo === v || x.id === v); return { sala: v, sala_det: dt_.value.trim(), sala_nome: s && s.tipo === 'externa' ? s.nome || '' : '' }; };
  return { el: h('div', { class: 'campo-local' }, inp, chips, dt_), inp, valor };
}
const busNorm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const presDoDia = dia => diLista('pres', r => r.dia === dia && !r.nao_veio);
const ultPresenca = () => { const u = {}; for (const r of Object.values(diReg())) if (r && r.k === 'pres' && r.pessoa && !r.apagado) u[r.pessoa] = Math.max(u[r.pessoa] || 0, r.h_fato || diTsDia(r.ent, r.dia) || r.ts || 0); return u; };
// presença de uma pessoa do cadastro num dia (hhmm = entrada); quem foi tirado do dia ("não veio") volta
async function lancarPres(p, dia, hhmm) {
  const id = `pres-${dia}-${p.id}`, at = diReg()[id];
  if (at && !at.apagado) { toast(`${p.nome} já está na presença de ${diBr(dia)}`); return at; }
  const r = await setDiario('pres', id, { pessoa: p.id, nome: p.nome, empresa: p.empresa || '', funcao: p.funcao || '', equipe: p.equipe ? 1 : 0, n: p.equipe ? (+p.n || 1) : 1, apagado: 0, nao_veio: 0, dia, ent: hhmm || '', ...(at ? { sai: '' } : {}) }, 'entrada', p.nome);
  presNova(r); return r;
}
// ciclo 22b (item 1): a presença que acabou de entrar – confirmação visível no alto da Presença e a linha em destaque (uma vez, no próximo desenho)
function presNova(r) { if (r) S._presNova = { id: r.id, txt: `✔ ${nomePres(r)}${r.empresa ? ' · ' + r.empresa : ''} · no site desde ${r.ent || '—'}` }; if (r) toast(S._presNova.txt); }
// ciclo 22b (item 2): a mesma pessoa duas vezes no mesmo dia – junta numa presença só (entrada mais cedo, saída mais tarde); a outra fica marcada
// "juntado_em" (o histórico guarda tudo). Devolve a presença que ficou.
async function juntarPres(fica, sai) {
  const a = diReg()[fica.id], b = diReg()[sai.id]; if (!a || !b || a.id === b.id) return a;
  const ent = [a.ent, b.ent].filter(Boolean).sort()[0] || '', sa = [a.sai, b.sai].filter(Boolean).sort().pop() || '';
  const abertas = !String(a.sai || '').trim() || !String(b.sai || '').trim();
  await setDiario('pres', a.id, { ent, sai: abertas ? '' : sa, ...(b.plano && !a.plano ? { plano: b.plano, ...(b.vaga ? { vaga: b.vaga } : {}) } : {}) }, 'presença juntada', `${nomePres(a)} (${b.id})`);
  await setDiario('pres', b.id, { apagado: 1, juntado_em: a.id }, 'juntada em outra presença do dia', a.id);
  return diReg()[a.id];
}
// equipe sem nomes: cada nome informado vira uma presença (com a mesma entrada, saída, empresa e função) e entra no cadastro como não fixo;
// a equipe fica com quem sobrou (n menos os nomes) ou, sem sobra, sai da lista do dia (substituída – o histórico fica)
async function nomearEquipe(r, texto) {
  const nomes = [...new Set(String(texto || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean))]; if (!nomes.length) return 0;
  for (const v of nomes) {
    const p = diLista('pessoa', x => !x.inativa && !x.equipe && prepNorm(x.nome) === prepNorm(v) && prepNorm(x.empresa) === prepNorm(r.empresa))[0]
      || await setDiario('pessoa', diId('pessoa'), { nome: v, empresa: r.empresa || '', funcao: r.funcao || '', equipe: 0, n: 1, fixa: 0 }, 'pessoa nova', v);
    const id = `pres-${r.dia}-${p.id}`; if (diReg()[id] && !diReg()[id].apagado) continue;
    await setDiario('pres', id, { pessoa: p.id, nome: p.nome, empresa: r.empresa || '', funcao: r.funcao || '', equipe: 0, n: 1, apagado: 0, nao_veio: 0, dia: r.dia, ent: r.ent || '', sai: r.sai || '', de_equipe: r.id, ...(r.interno ? { interno: 1 } : {}) }, 'nome da equipe', v);
  }
  const resto = (+r.n || 1) - nomes.length;
  await setDiario('pres', r.id, resto > 0 ? { n: resto } : { apagado: 1, substituida: 1 }, resto > 0 ? 'equipe: nomes informados' : 'equipe substituída pelos nomes', nomes.join(', '));
  toast(`${nomes.length} nome(s) informado(s)${resto > 0 ? ` – a equipe fica com ${resto}` : ''}`); return nomes.length;
}
// "nome a completar": ao completar, a pessoa entra no cadastro (não fixa) – ou é ligada a quem já está nele com o mesmo nome e empresa.
// Ciclo 22b: se essa pessoa JÁ tem presença no dia, o app avisa e junta as duas (o defeito de 30/11 deixava duas linhas da mesma pessoa).
async function completarNome(r, nome) {
  const v = String(nome || '').trim(); if (!v) { toast('Escreva o nome'); return false; }
  const ja = diLista('pessoa', x => !x.inativa && prepNorm(x.nome) === prepNorm(v) && prepNorm(x.empresa) === prepNorm(r.empresa))[0];
  const p = ja || await setDiario('pessoa', diId('pessoa'), { nome: v, empresa: r.empresa || '', funcao: r.funcao || '', equipe: r.equipe ? 1 : 0, n: +r.n || 1, fixa: 0 }, 'pessoa nova', v);
  const outra = diLista('pres', x => x.dia === r.dia && x.id !== r.id && x.pessoa === p.id && !x.nao_veio)[0];
  await setDiario('pres', r.id, { nome: v, pessoa: p.id, nome_pend: 0 }, 'nome completado', v);
  if (r.plano && r.vaga) await nomearVaga(r.plano, r.vaga, p, r.dia);   // ciclo 22f: a vaga do plano fica com o nome nos dias seguintes
  if (outra) { await juntarPres(outra, diReg()[r.id]); const m = `${v} já estava na presença de ${diBr(r.dia)}: as duas linhas foram juntadas numa só`; toast(m); return m; }
  toast(`Nome completado: ${v}`); return true;
}
// ciclo 22b: pessoa do cadastro – equipe da casa (não pergunta motivo nem "o que foi feito"); conferente = a pessoa "conf" na lista de quem faz
const pesDe = id => (id && diReg()[id] && diReg()[id].k === 'pessoa' ? diReg()[id] : null);
const ehCasa = pid => !!(pesDe(pid) || {}).casa;
// cadastro editável (item 21): nome, empresa, função, fixa, da casa. Não muda os dias já registrados (isso é o corrigir_fato no PC).
function formPessoa(p, depois) {
  const volta = depois || (() => modal(telaDiario()));
  const nm = h('input', { type: 'text', id: 'cadNome', maxlength: 80, value: p.nome || '' }), em = h('input', { type: 'text', id: 'cadEmpresa', maxlength: 80, value: p.empresa || '' });
  const fu = h('input', { type: 'text', id: 'cadFuncao', maxlength: 80, value: p.funcao || '' }), fx = h('input', { type: 'checkbox', id: 'cadFixa', checked: !!p.fixa }), cs = h('input', { type: 'checkbox', id: 'cadCasa', checked: !!p.casa });
  modal(h('div', { class: 'ficha', id: 'formPessoa', 'data-pessoa': p.id }, h('h2', {}, '✎ Cadastro de pessoa'),
    h('p', { class: 'sub' }, 'Corrige o cadastro (ex.: nome ditado errado). Os dias já registrados não mudam: para corrigir um dia, use a Revisão do dia ou o escritório.'),
    h('div', { class: 'grid' }, h('label', {}, 'Nome ', nm), h('label', {}, 'Empresa ', em), h('label', {}, 'Função ', fu)),
    h('label', { class: 'chk full' }, fx, ' fixa (todos os dias com Cheguei)'), h('label', { class: 'chk full' }, cs, ' equipe da casa (não pergunta "o que foi feito")'),
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnCadVoltar', onclick: volta }, 'Voltar'),
      h('button', { type: 'button', class: 'primary', id: 'btnCadSalvar', onclick: async () => {
        const v = nm.value.trim(), e = em.value.trim(); if (!v) { toast('Escreva o nome'); nm.focus(); return; } if (!e && !p.equipe) { toast('Escreva a empresa'); em.focus(); return; }
        if (diLista('pessoa', x => x.id !== p.id && !x.inativa && prepNorm(x.nome) === prepNorm(v) && prepNorm(x.empresa) === prepNorm(e)).length) { toast('Já há outra pessoa com esse nome e empresa no cadastro'); return; }
        await setDiario('pessoa', p.id, { nome: v, empresa: e, funcao: fu.value.trim(), fixa: fx.checked ? 1 : 0, casa: cs.checked ? 1 : 0 }, 'cadastro editado', v); toast('Cadastro alterado'); volta(); } }, 'Salvar'))));
}
// ---------- ciclo 22b (itens 5 a 9): visita / atividade planejada = o registro "prox" (formato 4: empresa, nome, sala, tipo, recorrência "sem").
// Um dia de uma planejada: o registro "planx" (planx-<id>-<dia>): chegou (presença + atividade em andamento) / não veio (remarcada para …).
const planos = () => diLista('prox', p => !p.migrado_para);
const planRec = p => !!(p && (p.sem || []).length);
const planDoDia = dia => planos().filter(p => p.ativo !== 0 && planNoDia(p, dia));
const planX = (p, dia) => { const x = diReg()[`planx-${p.id}-${dia}`]; return x && !x.apagado ? x : null; };
const planRot = p => [p.empresa || '(empresa a completar)', planEquipe(p) ? planEqRot(p) : p.nome, p.txt, frenteRot(p.frente)].filter(Boolean).join(' · ') + (p.sala ? ` · ${rotSala(p.sala, p.sala_det, p.sala_nome)}` : '');
const semRot = p => (p.sem || []).map(k => SEMANA[k]).join(', ');
// ---------- ciclo 22f (v1.19.0): plano de equipe, de vários dias, com frente e com a antecedência do aviso.
// prox   n (nº de pessoas informado), vagas [{ id, nome, pessoa, extra }] – as vagas são fixas no plano e reaproveitadas a cada dia; o nome completado
//        vale nos dias seguintes; vaga "extra" = chegada acima do nº informado (n não muda) –, ate (último dia) ou ate_concluir, fds (vale também em
//        sábado, domingo e feriado), encerrado_em, frente (L02 / L117 / SITE – o nome da SPEC do painel, v0.6), informado_em (ms), quem_informou
// pres   plano, vaga · ativ: plano, frente, quem_plano / quem_auto (o que o plano pôs no "quem faz") · planx: pres_ids
// Vários dias: segunda a sexta sem feriado nacional; o 1º "Chegou" abre a atividade, os outros religam à mesma; terminada a atividade, o plano acaba
// (e volta se ela for reaberta). A presença NÃO tem frente (SPEC, decisão de 05/12): vai ao RDA da MD por qualquer caminho; o plano e a atividade L117, não.
const FRENTES = [['L02', 'Lote 02'], ['L117', 'Lote 117'], ['SITE', 'Site (comum)']];
const frenteRot = f => (FRENTES.find(x => x[0] === f) || [])[1] || f || '';
const A_CONFIRMAR = 'a confirmar', ehAConf = e => prepNorm(e) === prepNorm(A_CONFIRMAR);
// a frente usada por último para a empresa; empresa sem histórico (ou a confirmar): sem padrão – o fiscal escolhe
function frentePadrao(emp) {
  const e = prepNorm(emp); if (!e || ehAConf(emp)) return '';
  const l = planos().filter(p => p.frente && prepNorm(p.empresa) === e).sort((a, b) => (a.ts_edit || a.ts || 0) - (b.ts_edit || b.ts || 0));
  return l.length ? l[l.length - 1].frente : '';
}
const ativFrente = pl => (pl && pl.frente ? { frente: pl.frente, interno: pl.frente === 'L117' ? 1 : 0 } : { interno: 0 });
const isoMais = (dia, n) => { const d = new Date(+dia.slice(0, 4), +dia.slice(5, 7) - 1, +dia.slice(8, 10) + n); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
// feriados nacionais (a mesma conta de tools/registros.py): os de data fixa e a Sexta-feira Santa
const _fer = {};
function feriadosDe(ano) {
  if (_fer[ano]) return _fer[ano];
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), hh = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - hh - k) % 7, m = Math.floor((a + 11 * hh + 22 * l) / 451), mes = Math.floor((hh + l - 7 * m + 114) / 31), dd = ((hh + l - 7 * m + 114) % 31) + 1;
  const santa = isoMais(`${ano}-${p2(mes)}-${p2(dd)}`, -2);
  return (_fer[ano] = new Set(['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25', santa.slice(5)]));
}
const diaUtil = dia => { const w = semanaDe(dia); return w > 0 && w < 6 && !feriadosDe(+dia.slice(0, 4)).has(dia.slice(5)); };
const planPer = p => !!p && !planRec(p) && !!(p.ate || p.ate_concluir);
const planVagas = p => (p && p.vagas) || [];
const planEquipe = p => !!p && !planRec(p) && planVagas(p).length > 0;
const vagaNome = v => (pesDe(v.pessoa) || {}).nome || v.nome || '';
const ativsPlano = p => diLista('ativ', a => a.plano === p.id && a.sit !== 'na');
const planFim = p => { const L = planPer(p) || planEquipe(p) ? ativsPlano(p) : []; return L.length && !L.some(atAndamento) ? L.map(a => a.dia_fim || a.dia).sort().pop() : ''; };
const planComecou = p => ativsPlano(p).length > 0 || diLista('planx', x => x.plano === p.id && x.sit === 'chegou').length > 0;
function planNoDia(p, dia) {
  if (planRec(p)) return p.sem.includes(semanaDe(dia)) && (p.data || '') <= dia;
  if (!planPer(p)) return p.data === dia;
  if (planX(p, dia)) return true;
  if (dia < (p.data || '') || (p.ate && dia > p.ate) || (p.encerrado_em && dia >= p.encerrado_em)) return false;
  const f = planFim(p); if (f && dia >= f) return false;
  return dia === p.data || !!p.fds || diaUtil(dia);
}
const planVivo = (p, dia) => (planRec(p) ? p.ativo !== 0 : !planPer(p) ? (p.data || '') >= dia
  : !(p.encerrado_em && dia >= p.encerrado_em) && !(planFim(p) && dia >= planFim(p)) && (!p.ate || p.ate >= dia || ativsPlano(p).some(atAndamento)));
const planQuando = p => (planPer(p) ? `${diBr(p.data).slice(0, 5)} ${p.ate ? `a ${diBr(p.ate)}` : 'até concluir'}${p.fds ? ' (com fim de semana)' : ''}` : diBr(p.data));
const planEqRot = p => { const V = planVagas(p), nm = V.map(vagaNome).filter(Boolean), n = +p.n || V.filter(v => !v.extra).length;
  return `${n} pessoa${n === 1 ? '' : 's'}${nm.length ? ` (${nm.join(', ')}${nm.length < V.length ? ' e sem nome' : ''})` : ', sem nomes'}`; };
const planInf = p => (p.informado_em ? `informado em ${diBr(isoLocal(p.informado_em).slice(0, 10)).slice(0, 5)}${p.inf_sem_hora ? '' : ' ' + diHora(p.informado_em)}${p.quem_informou ? ` por ${p.quem_informou}` : ''}` : '');
const semNomeTxt = (k, emp) => (k ? `${k} pessoa${k === 1 ? '' : 's'} sem nome${emp ? ` (${emp})` : ''}` : '');
const presPlano = (pl, dia) => diLista('pres', r => r.plano === pl.id && r.vaga && !r.nao_veio && (!dia || r.dia === dia));
const vagasNoDia = (pl, dia) => new Set(presPlano(pl, dia).map(r => r.vaga));
const vagasFaltam = (pl, dia) => { const t = vagasNoDia(pl, dia); return planVagas(pl).filter(v => !v.extra && !t.has(v.id)); };
const vagaNum = v => +String(v.id).slice(1) || 0, proxVaga = V => 'v' + (V.reduce((m, v) => Math.max(m, vagaNum(v)), 0) + 1);
const pesCad = (nome, emp) => diLista('pessoa', x => !x.inativa && !x.equipe && prepNorm(x.nome) === prepNorm(nome) && prepNorm(x.empresa) === prepNorm(emp))[0] || null;
const pessoaDe = async (nome, emp) => pesCad(nome, emp) || setDiario('pessoa', diId('pessoa'), { nome, empresa: emp, funcao: '', equipe: 0, n: 1, fixa: 0 }, 'pessoa nova', nome);
const empresasCad = () => [...new Set([...diLista('pessoa', x => !x.inativa).map(x => x.empresa), ...planos().map(p => p.empresa)].filter(e => e && !ehAConf(e)))].sort();
// as vagas a partir do nº e dos nomes; ao editar, as que existem ficam (a de mesmo nome é a mesma; nome novo ocupa uma sem nome) e as extras também
function montarVagas(n, nomes, emp, antes = []) {
  const V = [], livres = antes.filter(v => !v.extra).map(v => ({ ...v })), ids = [...antes], pend = [];
  const tira = f => { const i = livres.findIndex(f); return i < 0 ? null : livres.splice(i, 1)[0]; };
  const nova = () => { const v = { id: proxVaga(ids), nome: '', pessoa: '' }; ids.push(v); return v; };
  for (const nome of nomes) { const v = tira(x => prepNorm(vagaNome(x)) === prepNorm(nome)); if (v) V.push(v); else pend.push(nome); }
  for (const nome of pend) V.push({ ...(tira(x => !vagaNome(x)) || nova()), nome, pessoa: (pesCad(nome, emp) || {}).id || '' });
  while (V.length < n) V.push(tira(x => !vagaNome(x)) || nova());
  return [...V, ...antes.filter(v => v.extra)].sort((a, b) => vagaNum(a) - vagaNum(b));
}
// "quem faz" da atividade do plano: as vagas que já vieram – nomes das nomeadas e "n pessoas sem nome (empresa)". O que o fiscal pôs à mão fica.
async function sincAtivPlano(plId, dia) {
  const pl = diReg()[plId]; if (!planEquipe(pl)) return;
  const at = ativsPlano(pl), a = at.find(atAndamento) || at[at.length - 1]; if (!a) return;
  const veio = vagasNoDia(pl), V = planVagas(pl).filter(v => veio.has(v.id)), pes = [...new Set(V.map(v => v.pessoa).filter(Boolean))], auto = semNomeTxt(V.filter(v => !v.pessoa).length, pl.empresa);
  const ids = [...new Set([...(a.quem_pessoas || []).filter(q => !(a.quem_plano || []).includes(q)), ...pes])];
  const nomes = ids.map(q => (q === QUEM_CONF ? S.meta.conferente || 'Conferente' : (pesDe(q) || {}).nome || (a.quem_nomes || [])[(a.quem_pessoas || []).indexOf(q)] || ''));
  const livre = !a.quem_livre || a.quem_livre === a.quem_auto ? auto : a.quem_livre;
  const novo = { quem_pessoa: ids.find(x => x !== QUEM_CONF) || '', quem_pessoas: ids, quem_nomes: nomes, quem_livre: livre, quem_auto: auto, quem_plano: pes, quem: [...nomes, livre].filter(Boolean).join(', ') };
  if (Object.keys(novo).every(c => JSON.stringify(diVazio(a[c])) === JSON.stringify(diVazio(novo[c])))) return;
  await setDiario('ativ', a.id, { ...novo, quem_dia: dia }, 'quem faz (plano)', novo.quem);
}
async function nomearVaga(plId, vagaId, p, dia) {
  const pl = diReg()[plId]; if (!planEquipe(pl) || !p) return;
  const V = planVagas(pl), v = V.find(x => x.id === vagaId); if (!v || v.pessoa) return;
  if (!V.some(x => x.pessoa === p.id)) await setDiario('prox', plId, { vagas: V.map(x => (x.id === vagaId ? { ...x, nome: p.nome, pessoa: p.id } : x)) }, 'nome da equipe planejada', p.nome);
  await sincAtivPlano(plId, dia);
}
// a presença de uma vaga no dia: a nomeada é a pessoa do cadastro (se ela já está no dia, só liga); a sem nome é "nome a completar"
async function presVaga(pl, v, dia, hhmm) {
  const liga = { plano: pl.id, vaga: v.id }, p = pesDe(v.pessoa);
  if (p) { const r = diLista('pres', x => x.dia === dia && !x.nao_veio && x.pessoa === p.id)[0] || await lancarPres(p, dia, hhmm); return setDiario('pres', r.id, liga, 'equipe planejada', pl.txt || ''); }
  return setDiario('pres', `pres-${dia}-${pl.id}-${v.id}`, { pessoa: '', nome: '', nome_pend: 1, empresa: pl.empresa || '', funcao: '', equipe: 0, n: 1, apagado: 0, nao_veio: 0, dia, ent: hhmm || '', sai: '', ...liga }, 'entrada (nome a completar)', pl.empresa || '');
}
// "Chegou" da equipe. sel = { vagas: [{ id, nome }], extras: [nome ou ''], empresa }. O 2º "Chegou" do dia traz só quem faltava; tudo na mesma atividade.
async function chegouEquipe(pl0, dia, hhmm, sel) {
  let pl = diReg()[pl0.id] || pl0; const emp = String(sel.empresa || '').trim() || pl.empresa || '', ja = vagasNoDia(pl, dia);
  const ent = [...(sel.vagas || []).filter(x => !ja.has(x.id)), ...(sel.extras || []).map(nome => ({ id: '', nome }))].map(x => ({ id: x.id, nome: String(x.nome || '').trim() }));
  if (!ent.length) { toast('Marque quem veio'); return null; }
  if (planFim(pl)) { toast('A atividade deste plano já terminou: reabra a atividade ou planeje de novo'); return null; }
  const V = planVagas(pl).map(v => ({ ...v })), usados = new Set(V.map(v => prepNorm(vagaNome(v))).filter(Boolean));
  for (const x of ent) { const v = V.find(y => y.id === x.id); if (!x.nome || (v && vagaNome(v))) continue; if (usados.has(prepNorm(x.nome))) { toast(`${x.nome} já está na equipe deste plano`); return null; } usados.add(prepNorm(x.nome)); }
  for (const x of ent) {
    if (!x.id) { x.id = proxVaga(V); V.push({ id: x.id, nome: '', pessoa: '', extra: 1 }); }
    const v = V.find(y => y.id === x.id), n = vagaNome(v) || x.nome; if (n && !pesDe(v.pessoa)) { const p = await pessoaDe(n, emp); v.nome = p.nome; v.pessoa = p.id; }
  }
  if (JSON.stringify(V) !== JSON.stringify(planVagas(pl)) || emp !== (pl.empresa || '')) pl = await setDiario('prox', pl.id, { vagas: V, empresa: emp }, 'equipe planejada', planEqRot({ ...pl, vagas: V }));
  const prs = []; for (const x of ent) prs.push(await presVaga(pl, planVagas(pl).find(v => v.id === x.id), dia, hhmm));
  let a = ativsPlano(pl).find(atAndamento); const religa = !!a && a.dia < dia;
  if (!a) a = await setDiario('ativ', `ativ-plan-${pl.id}-${dia}`, { tipo: pl.tipo || 'outro', txt: pl.txt || '', txt_plano: pl.txt || '', plano: pl.id, tags: [], grupo: null, sala: pl.sala || '', sala_det: pl.sala_det || '', sala_nome: pl.sala_nome || '',
    quem: '', quem_pessoa: '', quem_pessoas: [], quem_nomes: [], ini: diTsDia(hhmm, dia) || Date.now(), sit: 'andamento', apagado: 0, dia, ...ativFrente(pl) }, 'atividade aberta (visita planejada)', pl.txt || '');
  const x0 = planX(pl, dia) || {}, pids = [...new Set([...((x0.sit === 'chegou' && x0.pres_ids) || []), ...prs.map(r => r.id)])];
  await setDiario('planx', `planx-${pl.id}-${dia}`, { plano: pl.id, dia, sit: 'chegou', pres: pids[0] || '', pres_ids: pids, ativ: a.id, apagado: 0 }, 'chegou (planejada)', `${prs.length} pessoa(s)`);
  await sincAtivPlano(pl.id, dia);
  const m = `✔ ${prs.length} pessoa${prs.length === 1 ? '' : 's'}${pl.empresa ? ' · ' + pl.empresa : ''} · no site desde ${hhmm || '—'}${religa ? ` · mesma atividade (desde ${diBr(a.dia).slice(0, 5)})` : ''}`;
  S._presNova = { id: prs[prs.length - 1].id, txt: m }; toast(m);
  return prs;
}
// a lista de quem veio: nada vem marcado (o fiscal marca quem viu)
function telaChegada(pl, dia, hhmm, re) {
  const no = vagasNoDia(pl, dia), L = [...vagasFaltam(pl, dia), ...planVagas(pl).filter(v => v.extra && !no.has(v.id))], linhas = [];
  const hora = h('input', { type: 'time', id: 'cheHora', value: hhmm || '' }), emp = ehAConf(pl.empresa) ? h('input', { type: 'text', id: 'cheEmpresa', maxlength: 80, list: 'dlEmpresasChe', placeholder: 'empresa (se já souber)' }) : null;
  const box = h('div', { class: 'di-lista', id: 'cheLista' }), cont = h('b', { id: 'cheCont' }), conta = () => { cont.textContent = `${linhas.filter(x => x.ck.checked).length} marcada(s)`; };
  const linha = (v, rot, on) => {
    const ck = h('input', { type: 'checkbox', checked: !!on, 'data-chevaga': v ? v.id : 'nova', onchange: conta });
    const nm = v && vagaNome(v) ? null : h('input', { type: 'text', maxlength: 80, autocomplete: 'off', placeholder: 'nome (se souber)', 'data-chenome': v ? v.id : 'nova', oninput: ev => { if (ev.target.value.trim()) { ck.checked = true; conta(); } } });
    linhas.push({ v, ck, nm }); box.append(h('div', { class: 'di-l che-l' }, h('label', { class: 'chk' }, ck, ' ' + rot), nm)); conta(); };
  let k = 0; for (const v of L) linha(v, vagaNome(v) || `pessoa sem nome ${++k}${v.extra ? ' (a mais)' : ''}`);
  if (!L.length) linha(null, 'mais uma pessoa', true);
  const confirma = async ev => {
    const b = ev.target; if (!hora.value) { toast('Informe a hora de entrada'); hora.focus(); return; }
    const m = linhas.filter(x => x.ck.checked); b.disabled = true;
    const r = await chegouEquipe(pl, dia, hora.value, { vagas: m.filter(x => x.v).map(x => ({ id: x.v.id, nome: x.nm ? x.nm.value : '' })), extras: m.filter(x => !x.v).map(x => x.nm.value), empresa: emp ? emp.value : '' });
    b.disabled = false; if (r) re(); };
  modal(h('div', { class: 'ficha', id: 'telaChegada', 'data-plano': pl.id, 'data-dia': dia }, h('h2', {}, `✔ Quem chegou? · ${pl.empresa || ''}`),
    h('p', { class: 'sub' }, `${pl.txt || ''} · ${planEqRot(pl)}${no.size ? ` · já no dia: ${no.size}` : ''}. Marque só quem você viu chegar; sem nome, complete depois na Revisão do dia.`),
    h('div', { class: 'di-form' }, h('label', {}, 'Entrada ', hora), emp, emp ? h('datalist', { id: 'dlEmpresasChe' }, empresasCad().map(v => h('option', { value: v }))) : null, cont),
    box, h('div', { class: 'di-form' }, L.length > 1 ? h('button', { type: 'button', class: 'mini', id: 'btnCheTodos', onclick: () => { for (const x of linhas) x.ck.checked = true; conta(); } }, '☑ todos') : null,
      h('button', { type: 'button', class: 'mini', id: 'btnCheMais', onclick: () => linha(null, 'mais uma pessoa', true) }, '+ mais uma pessoa')),
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnCheVoltar', onclick: () => re() }, 'Voltar'),
      h('button', { type: 'button', class: 'primary', id: 'btnCheOk', onclick: confirma }, '✔ Chegaram'))));
}
// ciclo 22g (item 7): as pessoas da planejada (cadastro) e as presenças delas vindas do plano
function pessoasDoPlano(pl) {
  const ids = [...new Set([...planVagas(pl).map(v => v.pessoa), pl.pessoa, ...diLista('pres', r => r.plano === pl.id).map(r => r.pessoa)].filter(Boolean))];
  return ids.map(id => ({ p: pesDe(id) || diReg()[id], prs: diLista('pres', r => r.plano === pl.id && r.pessoa === id) })).filter(x => x.p && !x.p.apagado);
}
function formPropEmpresa(pl, de, para, cands, re) {
  const L = cands.map(x => ({ ...x, ck: h('input', { type: 'checkbox', checked: true, 'data-propemp': x.p.id }) }));
  const aplicar = async () => { let n = 0, np = 0;
    for (const x of L.filter(y => y.ck.checked)) {
      if (prepNorm(x.p.empresa) !== prepNorm(para)) { await setDiario('pessoa', x.p.id, { empresa: para }, 'empresa (da planejada)', `${x.p.empresa || '–'} → ${para}`); n++; }
      for (const r of x.prs) if (prepNorm(r.empresa) !== prepNorm(para)) { await setDiario('pres', r.id, { empresa: para }, 'empresa (da planejada)', `${r.empresa || '–'} → ${para}`); np++; }
    }
    toast(`${n} cadastro(s) e ${np} presença(s) com "${para}"`); re(); };
  modal(h('div', { class: 'ficha', id: 'propEmpresa', 'data-plano': pl.id }, h('h2', {}, '🏢 Empresa completada'),
    h('p', { class: 'sub' }, `A planejada passou de "${de || '–'}" para "${para}". Levar a empresa nova ao cadastro e às presenças destas pessoas (desmarque quem é de outra empresa – ex.: o motorista):`),
    h('div', { class: 'di-lista', id: 'propEmpLista' }, L.map(x => h('label', { class: 'chk full', 'data-propemplinha': x.p.id }, x.ck, ` ${x.p.nome || 'sem nome'}`, h('small', { class: 'sub' }, ` · hoje: ${x.p.empresa || '–'} · ${x.prs.length} presença(s)`)))),
    h('p', { class: 'sub' }, 'Dia com RDA já emitido: o emitido não muda (a correção vai no pacote e vale para a base e para a vista).'),
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnPropNao', onclick: () => re() }, 'Só a planejada'), h('button', { type: 'button', class: 'primary', id: 'btnPropOk', onclick: aplicar }, '✔ Aplicar às marcadas'))));
}
function editarPlano(pl, dia, re) {
  modal(h('div', { class: 'ficha', id: 'editarPlano', 'data-plano': pl.id }, h('h2', {}, '✎ Planejada'), planComecou(pl) ? h('p', { class: 'sub' }, 'Já começou: a data de início não muda; mude o último dia, a equipe, a empresa ou o aviso.') : null,
    formPlanejar(dia, re, pl, pl), h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnPlanVoltar', onclick: () => re() }, 'Voltar'))));
}
async function chegouPlano(pl, dia, hhmm, nomeIn) {
  const nome = String(nomeIn || pl.nome || '').trim();
  if (!nome) { toast('Escreva o nome de quem chegou'); return null; }
  const emp = pl.empresa || '';
  const p = pesDe(pl.pessoa) || diLista('pessoa', x => !x.inativa && prepNorm(x.nome) === prepNorm(nome) && prepNorm(x.empresa) === prepNorm(emp))[0]
    || await setDiario('pessoa', diId('pessoa'), { nome, empresa: emp, funcao: '', equipe: 0, n: 1, fixa: 0 }, 'pessoa nova', nome);
  const pr = await lancarPres(p, dia, hhmm); if (pr && !pr.plano) await setDiario('pres', pr.id, { plano: pl.id }, 'visita planejada', pl.txt || '');
  let aid = '';
  if (!planRec(pl)) {   // a atividade abre "em andamento" com a pessoa e a frase do plano – ao concluir, o fiscal confirma ou reescreve o que foi feito de fato
    aid = `ativ-plan-${pl.id}-${dia}`;
    await setDiario('ativ', aid, { tipo: pl.tipo || 'outro', txt: pl.txt || '', txt_plano: pl.txt || '', plano: pl.id, tags: [], grupo: null, sala: pl.sala || '', sala_det: pl.sala_det || '', sala_nome: pl.sala_nome || '',
      quem_pessoa: p.id, quem_pessoas: [p.id], quem_nomes: [p.nome], quem: p.nome, ini: diTsDia(hhmm, dia) || Date.now(), sit: 'andamento', apagado: 0, dia, ...ativFrente(pl) }, 'atividade aberta (visita planejada)', pl.txt || '');
  }
  await setDiario('planx', `planx-${pl.id}-${dia}`, { plano: pl.id, dia, sit: 'chegou', pres: pr ? pr.id : '', ativ: aid, apagado: 0 }, 'chegou (planejada)', nome);
  if (pr) presNova(diReg()[pr.id]);
  return pr;
}
// ---------- ciclo 22g (item 8): recorrente "veio e fez" – um toque em "Esperados hoje": presença com entrada e saída (agora, editáveis) e a atividade da
// recorrente concluída (o mesmo "✔ executado" de antes), com foto opcional e, se veio mais alguém da mesma empresa, o 2º nome
function formVeioFez(pl, dia, re, nome0) {
  const agora = dia === isoDia() ? diHora(Date.now()) : '', ent = h('input', { type: 'time', id: 'vfEnt', value: agora }), sai = h('input', { type: 'time', id: 'vfSai', value: agora });
  const nm = h('input', { type: 'text', id: 'vfNome', maxlength: 80, value: nome0 || pl.nome || '', placeholder: 'nome de quem veio' }), nm2 = h('input', { type: 'text', id: 'vfNome2', maxlength: 80, placeholder: 'veio mais alguém? (opcional)' });
  const ft = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, id: 'vfFoto' }), ftRot = h('small', { class: 'sub', id: 'vfFotoN' }, '');
  ft.onchange = () => { ftRot.textContent = ft.files.length ? ` ${ft.files.length} foto(s)` : ''; };
  const ok = async ev => {
    if (!ent.value || !sai.value) { toast('Informe a entrada e a saída'); return; } if (sai.value < ent.value) { toast('A saída é antes da entrada'); sai.focus(); return; }
    if (!nm.value.trim()) { toast('Escreva o nome de quem veio'); nm.focus(); return; }
    if (!okDepoisDoSai(sai.value, dia, nm.value.trim())) return;
    ev.target.disabled = true;
    try {
      if (!(await chegouPlano(pl, dia, ent.value, nm.value))) return;
      const x = planX(pl, dia) || {}, pr = diReg()[x.pres]; if (!pr) return;
      await setDiario('pres', pr.id, { sai: sai.value }, 'sai', `${sai.value} (veio e fez)`);
      const L = [diReg()[pr.id]];
      if (nm2.value.trim()) { const p2_ = await pessoaDe(nm2.value.trim(), pl.empresa || ''), r2 = await lancarPres(p2_, dia, ent.value);
        if (r2) { await setDiario('pres', r2.id, { plano: pl.id, sai: sai.value }, 'veio e fez', pl.txt || ''); L.push(diReg()[r2.id]); } }
      await execPlano(pl, L[0], dia, 'concluida'); const aid = `ativ-plan-${pl.id}-${dia}`;
      if (L.length > 1) await setDiario('ativ', aid, { quem_pessoas: L.map(r => r.pessoa).filter(Boolean), quem_nomes: L.map(r => r.nome), quem: L.map(r => r.nome).join(', ') }, 'quem fez', L.map(r => r.nome).join(', '));
      for (const f of ft.files) await addFoto(f, null, 'DIARIO', { diario: aid, fase: 'fim' });
      S._presNova = null; toast(`✔ veio e fez: ${L.map(r => r.nome).join(', ')} · ${ent.value}–${sai.value}`); re();
    } finally { ev.target.disabled = false; }
  };
  modal(h('div', { class: 'ficha', id: 'veioFez', 'data-plano': pl.id }, h('h2', {}, `✔ Veio e fez · ${pl.empresa || ''}`), h('p', { class: 'sub' }, `🔁 ${pl.txt || ''} · toda ${semRot(pl)}`),
    h('div', { class: 'di-form' }, h('label', {}, 'Nome ', nm), h('label', {}, 'Entrada ', ent), h('label', {}, 'Saída ', sai), h('label', {}, '2ª pessoa ', nm2), h('label', { class: 'btn' }, '📷 Foto (opcional)', ft), ftRot),
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnVfVoltar', onclick: () => re() }, 'Voltar'), h('button', { type: 'button', class: 'primary', id: 'btnVfOk', onclick: ok }, '✔ Veio e fez'))));
}
async function naoVeioPlano(pl, dia) { await setDiario('planx', `planx-${pl.id}-${dia}`, { plano: pl.id, dia, sit: 'nao_veio', apagado: 0 }, 'não veio (planejada)', pl.txt || ''); }
async function remarcarPlano(pl, dia, nova) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nova || '') || nova <= dia) { toast('Escolha a nova data (depois de hoje)'); return null; }
  const { id: _i, hist: _h, ts: _t, ts_edit: _e, ts_lanc: _l, h_fato: _f, por: _p, sem: _s, ativo: _a, dia: _d, encerrado_em: _x, corr_fechado: _cf, corr_ts: _ct, quem_informou: _q, ...resto } = pl;
  if (planPer(pl) && planComecou(pl)) { toast('Já começou: mude o período no ✎ da planejada'); return null; }
  // ciclo 22f: plano de vários dias que ainda não começou – o período inteiro anda, com o mesmo nº de dias de trabalho; o aviso da nova data é de agora (✎ muda)
  const trab = d => !!pl.fds || diaUtil(d); let ate = '';
  if (pl.ate) { let n = 0; for (let d = pl.data; d <= pl.ate; d = isoMais(d, 1)) if (d === pl.data || trab(d)) n++; ate = nova; while (--n > 0) { do ate = isoMais(ate, 1); while (!trab(ate)); } }
  const n = await setDiario('prox', diId('prox'), { ...resto, data: nova, ...(ate ? { ate } : {}), informado_em: Date.now(), inf_sem_hora: 0, remarcada_de: pl.id, apagado: 0 }, 'visita remarcada', `${nova} ${pl.txt || ''}`);
  await setDiario('planx', `planx-${pl.id}-${dia}`, { plano: pl.id, dia, sit: 'nao_veio', remarcada_para: nova, remarcada_id: n.id, apagado: 0 }, 'remarcada', nova);
  if (planPer(pl)) await setDiario('prox', pl.id, { encerrado_em: dia }, 'plano remarcado', nova);
  toast(`Remarcada para ${diBr(nova)}`); return n;
}
// recorrente: na saída, só executado / não executado (vira a atividade do dia, concluída ou não feita, com a frase do plano)
async function execPlano(pl, pres, dia, sit) {
  const aid = `ativ-plan-${pl.id}-${dia}`, ini = diTsDia(pres.ent, dia) || Date.now(), fim = diTsDia(pres.sai, dia) || ini;
  await setDiario('ativ', aid, { tipo: pl.tipo || 'outro', txt: pl.txt || '', txt_plano: pl.txt || '', plano: pl.id, rec_plano: 1, tags: [], grupo: null, sala: pl.sala || '', sala_det: pl.sala_det || '', sala_nome: pl.sala_nome || '',
    quem_pessoa: pres.pessoa || '', quem_pessoas: pres.pessoa ? [pres.pessoa] : [], quem_nomes: [pres.nome || ''], quem: pres.nome || '', ini, fim: Math.max(fim, ini), dia, dia_fim: dia, sit, apagado: 0, ...ativFrente(pl) }, `recorrente: ${sit === 'concluida' ? 'executado' : 'não executado'}`, pl.txt || '');
  await setDiario('planx', `planx-${pl.id}-${dia}`, { ativ: aid, exec: sit }, 'executado', sit);
}
// ---------- ciclo 22b (item 10): "o que foi feito?" na saída de visitante (equipe da casa não pergunta)
const ativsDe = (r, dia) => diLista('ativ', a => a.sit !== 'na' && !a.prep && ((r.pessoa && [...(a.quem_pessoas || []), a.quem_pessoa].includes(r.pessoa)) || (r.vaga && r.plano && a.plano === r.plano)) && (a.dia === dia || a.dia_fim === dia || atAndamento(a)));
const planDaPres = r => (r && r.plano ? diReg()[r.plano] || null : null);
function precisaOque(r, dia) {
  if (!r || r.apagado || r.so_visita || r.equipe || (r.pessoa && ehCasa(r.pessoa))) return false;
  const pl = planDaPres(r); if (planRec(pl)) return !(planX(pl, dia) || {}).ativ;
  const L = ativsDe(r, dia); return !L.length || L.some(a => atAndamento(a) && a.continua !== dia);   // ciclo 22f: "continua amanhã" já respondido no dia não pergunta de novo
}
// o "quem faz" da atividade registrada a partir da presença; quem veio por um plano L117 abre atividade L117 (fora do RDA da MD)
function preFez(rs) {
  const nm = rs.filter(r => r.pessoa), sem = rs.filter(r => !r.pessoa), pl = planDaPres(rs[0]) || {}, livre = sem.length ? (rs.length === 1 && rs[0].nome) || semNomeTxt(sem.length, rs[0].empresa) : '';
  return { quem_pessoas: nm.map(r => r.pessoa), quem_nomes: nm.map(r => r.nome), ...(livre ? { [nm.length ? 'quem_livre' : 'quem']: livre } : {}), ...(pl.frente ? ativFrente(pl) : {}) };
}
async function sairam(rs, hhmm, dia, re) {
  if (!okDepoisDoSai(hhmm, dia, rs.length === 1 ? nomePres(rs[0]) : `${rs.length} pessoa(s)`)) return;
  for (const r of rs) await setDiario('pres', r.id, { sai: hhmm }, 'sai', hhmm);
  const L = rs.map(r => diReg()[r.id]).filter(r => precisaOque(r, dia));
  if (L.length) telaOqueFeito(L.map(r => r.id), dia, re); else re();
}
// ---------- ciclo 22g (item 1): REGISTRO DO DIA da atividade em andamento – um registro por atividade e dia (k 'ativd', id ativd-<atividade>-<dia>)
// com a LISTA de lançamentos do dia (cada um com id próprio, hora, texto, fotos, volumes / etapa). O txt da atividade não é mais substituído.
// Equalização: o mesmo ativd vindo de dois aparelhos une as listas pelo id do lançamento (nada se perde). Fotos tiradas no registro do dia são fotos
// da atividade (diario = atividade, fase 'dia') e ficam referenciadas no lançamento; a foto tirada no volume fica no volume e é só referenciada.
const ATD_ID = (aid, dia) => `ativd-${aid}-${dia}`;
const regDia = (aid, dia) => { const r = diReg()[ATD_ID(aid, dia)]; return r && !r.apagado ? r : null; };
const lancsDe = (aid, dia) => ((regDia(aid, dia) || {}).lanc || []).filter(l => l && !l.apagado);
const txtDoDia = (aid, dia) => lancsDe(aid, dia).map(l => l.txt).filter(Boolean).join(' · ');
const lancId = () => `l-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
// junta duas listas de lançamentos pelo id: o mesmo id fica com a versão mais nova (ts_edit), na ordem da hora
const unirLanc = (a = [], b = []) => { const m = new Map(); for (const l of [...(a || []), ...(b || [])]) { if (!l || !l.id) continue; const x = m.get(l.id); if (!x || (l.ts_edit || l.ts || 0) >= (x.ts_edit || x.ts || 0)) m.set(l.id, l); }
  return [...m.values()].sort((x, y) => (x.ts || 0) - (y.ts || 0)); };
async function setPrev(a, dia, v) {   // ciclo 22g (item 10): "previsto para amanhã" – um por atividade e dia, no registro do dia
  v = String(v || '').trim(); const id = ATD_ID(a.id, dia), ant = diReg()[id];
  if (v === ((ant && !ant.apagado && ant.prev) || '')) return;
  await setDiario('ativd', id, { ativ: a.id, dia, lanc: (ant && !ant.apagado && ant.lanc) || [], prev: v, apagado: 0 }, 'previsto para amanhã', v);
}
const campoPrev = (a, dia, id) => h('input', { type: 'text', id, maxlength: 140, 'data-rdprev': a.id, placeholder: 'previsto para amanhã (opcional) – vai à seção 6 do RDA', value: (regDia(a.id, dia) || {}).prev || '' });
async function addLanc(a, dia, l) {
  const id = ATD_ID(a.id, dia), ant = diReg()[id], t = dia === isoDia() ? Date.now() : (diTsDia(l.hora || '', dia) || diTsDia('12:00', dia));
  const novo = { id: lancId(), ts: t, hora: diHora(t), txt: '', fotos: [], unid: [], ...l };
  await setDiario('ativd', id, { ativ: a.id, dia, lanc: [...((ant && !ant.apagado && ant.lanc) || []), novo], apagado: 0 }, 'registro do dia', novo.txt || (novo.op ? novo.op : novo.fotos.length ? `${novo.fotos.length} foto(s)` : ''));
  return novo;
}
const fotosLanc = (aid, dia) => new Set(lancsDe(aid, dia).flatMap(l => (l.fotos || []).map(f => f.id)));
const rotLanc = l => [l.hora, l.concl ? '✔ conclusão' : '', l.txt, l.etapa != null && l.etapa !== '' ? `${nomeK(l.etapa === 'cr' ? 'cr' : +l.etapa)}: ${(l.unid || []).length} unidade(s)` : '', l.op === 'caixa' ? `caixa ${l.caixa || ''}` : '', l.op === 'volume' ? `volume ${String(l.vol || '').replace(/^volume /, '')}` : '',
  (l.fotos || []).length ? `📷 ${(l.fotos || []).length}` : ''].filter(Boolean).join(' · ');
// o formulário: "o que foi feito hoje", fotos e (opcional) volumes com a etapa alcançada – sem concluir a atividade. Mais de uma vez por dia acumula.
function formRegistroDia(a, dia, opt = {}) {
  const volta = opt.depois || (() => modal(telaDiario())), fase = `dia-${dia}`, ja = lancsDe(a.id, dia);
  const txt = h('textarea', { id: 'rdTxt', rows: 3, maxlength: 600, placeholder: `o que foi feito hoje – ${DITAR}` }), prev = campoPrev(a, dia, 'rdPrev');
  const fB = blocoFotos(a.id, fase, 0, 'Fotos de hoje (opcionais)');
  const bEt = c22('etapa') && (a.tags || []).length ? blocoConcluiEtapa(a, { regDia: true }) : null;
  const salvar = async () => {
    const novas = (await fotosDo(a.id, fase)).filter(f => !fotosLanc(a.id, dia).has(f.id)).map(f => ({ id: f.id, nome: f.nome }));
    const t = txt.value.trim(), et = bEt ? await bEt.aplicar(a, Date.now()) : null;
    await setPrev(a, dia, prev.value);
    if (!t && !novas.length && !et) { if (opt.continua) { toast('Continua amanhã – sem registro do dia (o RDA marca em amarelo)'); volta(); } else { toast('Escreva o que foi feito hoje (ou tire uma foto)'); txt.focus(); } return; }
    await addLanc(a, dia, { txt: t, fotos: novas, ...(et ? { etapa: et.k, unid: et.ids, junto: et.junto ? 1 : 0 } : {}) }); toast('Registro do dia guardado'); volta(); };
  modal(h('div', { class: 'ficha', id: 'formRegDia', 'data-atid': a.id, 'data-dia': dia }, h('h2', {}, `📝 Registro do dia · ${diBr(dia).slice(0, 5)}`), h('p', { class: 'sub' }, `🛠 ${atRot(a)} · ${atSit(a)}`),
    ja.length ? h('div', { class: 'di-lista', id: 'rdJa' }, h('b', {}, `Já registrado hoje (${ja.length})`), ja.map(l => h('small', { class: 'di-virou', 'data-rdlanc': l.id }, rotLanc(l)))) : null,
    opt.continua ? h('p', { class: 'sub', id: 'rdContinua' }, '↪ Continua amanhã. Em branco: o RDA do dia marca "sem registro do dia" (amarelo).') : null,
    h('label', { class: 'full' }, 'O que foi feito hoje', txt), fB.el, bEt ? bEt.el : null, h('label', { class: 'full' }, 'Previsto para amanhã ', prev),
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnRdVoltar', onclick: volta }, 'Voltar'), h('button', { type: 'button', class: 'primary', id: 'btnRdSalvar', onclick: salvar }, '📝 Guardar'))));
}
// bloco curto para a atividade que "continua amanhã" (no "O que foi feito?" e na Revisão do dia): o texto do dia ali mesmo; fotos e volumes no formulário
function rdInline(a, dia, depois) {
  const t = txtDoDia(a.id, dia), n = lancsDe(a.id, dia).length;
  if (n) return h('div', { class: 'rd-inline', 'data-rdfeito': a.id }, h('small', { class: 'di-virou' }, `📝 registro do dia: ${t || `${n} lançamento(s)`}`),
    h('button', { type: 'button', class: 'mini', 'data-rdabrir': a.id, onclick: () => formRegistroDia(a, dia, { depois }) }, '+ registro do dia'));
  const ta = h('textarea', { rows: 2, maxlength: 600, 'data-rdtxt': a.id, placeholder: 'o que foi feito hoje (em branco: "sem registro do dia" no RDA)' }), pv = campoPrev(a, dia, null);
  return h('div', { class: 'rd-inline', 'data-rdpede': a.id }, ta, pv, h('div', { class: 'di-ac' },
    h('button', { type: 'button', class: 'mini primary', 'data-rdsalvar': a.id, onclick: async () => { const v = ta.value.trim(); if (!v && !pv.value.trim()) { toast('Escreva o que foi feito hoje'); ta.focus(); return; } await setPrev(a, dia, pv.value); if (v) await addLanc(a, dia, { txt: v }); toast('Registro do dia guardado'); depois(); } }, '📝 Guardar'),
    h('button', { type: 'button', class: 'mini', 'data-rdabrir': a.id, onclick: () => formRegistroDia(a, dia, { depois, continua: true }) }, '📷 fotos / volumes')));
}
// ---------- ciclo 22g (item 1c): pela tela do volume – marcar etapa, criar caixa, tirar foto – com atividade em andamento compatível: "faz parte de"
// (sem travar a tela: a pergunta fica numa faixa no pé; a resposta vale para o equipamento no dia; "não, é outra" = como antes)
const fpCompat = (tag, dia = isoDia()) => diLista('ativ', a => atAndamento(a) && !a.prep && a.sit !== 'na' && a.dia <= dia && (!(a.tags || []).length || (a.tags || []).includes(tag)))
  .sort((x, y) => ((y.tags || []).includes(tag) ? 1 : 0) - ((x.tags || []).includes(tag) ? 1 : 0) || (x.ini || 0) - (y.ini || 0));
const fpMem = () => (S._fazParte && S._fazParte.dia === isoDia() ? S._fazParte : (S._fazParte = { dia: isoDia(), tag: {}, fila: [] }));
// l: o lançamento (unid, etapa, fotos, op…); aoSim(aid): o que mais fazer ao ligar (caixa: apagar a atividade do conferente e religar a caixa)
async function fazParte(tag, l, aoSim) {
  if (!tag || !S.seed) return null; const M = fpMem(), mem = M.tag[tag], L = fpCompat(tag);
  if (mem === 'nao' || !L.length) return null;
  if (mem && diReg()[mem] && atAndamento(diReg()[mem])) { await addLanc(diReg()[mem], isoDia(), l); if (aoSim) await aoSim(mem); toast(`→ registro do dia: ${atRot(diReg()[mem])}`); return mem; }
  M.fila.push({ tag, l, aoSim }); fpBarra(); return null;
}
function fpBarra() {
  const M = fpMem(), old = document.getElementById('fazParte'); if (old) old.remove(); if (!M.fila.length) return;
  const x0 = M.fila[0], tag = x0.tag, L = x0.L || fpCompat(tag), n = M.fila.filter(x => x.tag === tag).length;
  const resp = async aid => { const meus = M.fila.filter(x => x.tag === tag); M.fila = M.fila.filter(x => x.tag !== tag); for (const t of x0.tags || [tag]) M.tag[t] = aid || 'nao';
    if (aid) { const a = diReg()[aid]; for (const x of meus) { await addLanc(a, isoDia(), x.l); if (x.aoSim) await x.aoSim(aid); } toast(`${meus.length} registro(s) → ${atRot(a)}`); }
    fpBarra(); };
  document.body.append(h('div', { id: 'fazParte', class: 'faz-parte', role: 'dialog', 'data-tag': tag },
    h('b', {}, `🛠 ${x0.rot || tag}: faz parte de qual atividade em andamento?${n > 1 ? ` (${n} registros)` : ''}`),
    h('div', { class: 'di-ac' }, L.map(a => h('button', { type: 'button', class: 'mini primary', 'data-fpativ': a.id, onclick: () => resp(a.id) }, `✔ ${atRot(a)}`)),
      h('button', { type: 'button', class: 'mini', 'data-fpnao': tag, onclick: () => resp(null) }, 'não, é outra'))));
}
// ---------- ciclo 22g (item 3): "Equipe saiu HH:MM\" no cartão da atividade e da equipe planejada. Fecha quem ainda está presente daquela atividade
// (quem já saiu mantém a hora) e pergunta "o que foi feito" uma vez só (a atividade aparece uma vez, com todos). Antes só havia a "Saída em grupo" da
// Presença (caixinha sem rótulo ao lado de cada nome, só com 2 ou mais pessoas no site), que em 14/12 não foi achada.
const presDaAtiv = (a, dia) => diLista('pres', r => r.dia === dia && !r.apagado && !r.nao_veio && ((r.pessoa && [...(a.quem_pessoas || []), a.quem_pessoa].includes(r.pessoa)) || (r.vaga && r.plano && r.plano === a.plano)));
const saiConf = dia => { const pts = diLista('ponto', r => r.dia === dia).sort((a, b) => (a.hora || 0) - (b.hora || 0)), u = pts[pts.length - 1]; return u && u.tipo === 'sai' ? diHora(u.hora) : ''; };
// saída depois do "Saí" do conferente: só com confirmação (ele não viu a pessoa sair)
// ciclo 22l (item 7): também depois das 20:00, com ou sem "Saí" ("23:46 – é isso mesmo?"); uma pergunta só para os dois casos
const HORA_TARDE = '20:00';
const saidaSuspeita = (hhmm, dia) => { const sc = saiConf(dia); return !!hhmm && ((!!sc && hhmm > sc) || (c22l('hora') && hhmm > HORA_TARDE)); };
const okDepoisDoSai = (hhmm, dia, quem) => { if (!saidaSuspeita(hhmm, dia)) return true; const sc = saiConf(dia);
  return confirm(sc && hhmm > sc ? `${quem}: saída às ${hhmm}, depois do seu "Saí" (${sc}) – é isso mesmo?\n\nVocê não estava no site. Confirma ${hhmm}?` : `${quem}: saída às ${hhmm} – é isso mesmo?`); };
// campo de saída editado fora da Revisão (Presença, linhas do dia): a hora suspeita só pergunta ao sair do campo (não no meio da digitação)
function aoMudarSaida(inp, r, grava) {
  const vai = async () => { const v = inp.value; if (v === (diReg()[r.id].sai || '')) return; if (v && !okDepoisDoSai(v, r.dia, nomePres(r))) { inp.value = diReg()[r.id].sai || ''; return; } await grava(v); };
  inp.addEventListener('change', () => { if (saidaSuspeita(inp.value, r.dia) && document.activeElement === inp) { inp.addEventListener('blur', () => { if (inp.isConnected) vai(); }, { once: true }); return; } vai(); });
  return inp;
}
// "mesma da equipe": a última saída já informada (não deduzida) de quem está na mesma atividade, na mesma planejada ou é da mesma empresa, no dia
function saidaDaEquipe(r) {
  const P = diLista('pres', x => x.dia === r.dia && x.id !== r.id && !x.nao_veio && !x.sai_fech && /^\d{2}:\d{2}$/.test(x.sai || '')), at = r.pessoa || r.vaga ? ativsDe(r, r.dia) : [], ult = l => l.map(x => x.sai).sort().pop() || '';
  return ult(P.filter(x => (r.plano && x.plano === r.plano) || at.some(a => x.pessoa && [...(a.quem_pessoas || []), a.quem_pessoa].includes(x.pessoa)))) || ult(P.filter(x => r.empresa && prepNorm(x.empresa) === prepNorm(r.empresa)));
}
async function equipeSaiu(a, hhmm, dia, re, adiar = false) {
  const L = presDaAtiv(a, dia), ab = L.filter(presAberta);
  if (!/^\d{2}:\d{2}$/.test(hhmm || '')) { toast('Informe a hora'); return null; }
  if (!ab.length) { toast('Ninguém desta atividade está no site'); return null; }
  if (!okDepoisDoSai(hhmm, dia, `${ab.length} pessoa(s)`)) return null;
  for (const r of ab) await setDiario('pres', r.id, { sai: hhmm }, 'sai', `${hhmm} (equipe saiu)`);
  if (!adiar) equipeSaiuDepois(a, dia, re, ab);
  return ab.length;
}
function equipeSaiuDepois(a, dia, re, ab) {   // ciclo 22g (item 10): o previsto é gravado antes de abrir o "O que foi feito?"
  ab = ab || presDaAtiv(a, dia); const P = ab.map(r => diReg()[r.id]).filter(r => r && precisaOque(r, dia));
  if (P.length) telaOqueFeito(P.map(r => r.id), dia, re); else re();
}
function formEquipeSaiu(a, dia, re) {
  const L = presDaAtiv(a, dia), ab = L.filter(presAberta), ja = L.filter(r => !presAberta(r)), hora = h('input', { type: 'time', id: 'eqSaiuHora', value: diHora(Date.now()) }), prev = campoPrev(a, dia, 'eqSaiuPrev');
  modal(h('div', { class: 'ficha', id: 'eqSaiu', 'data-atid': a.id }, h('h2', {}, '⬅ Equipe saiu'), h('p', { class: 'sub' }, `🛠 ${atRot(a)}`),
    h('div', { class: 'di-form' }, h('label', {}, 'Saíram às ', hora), h('label', { class: 'full' }, 'Previsto para amanhã ', prev)),
    h('p', { class: 'sub', id: 'eqSaiuQuem' }, ab.length ? `Saem agora (${ab.length}): ${ab.map(nomePres).join(', ')}` : 'Ninguém desta atividade está no site.'),
    ja.length ? h('p', { class: 'sub', id: 'eqSaiuJa' }, `Já tinham saído (mantêm a hora): ${ja.map(r => `${nomePres(r)} ${r.sai}`).join(', ')}`) : null,
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnEqSaiuVoltar', onclick: () => re() }, 'Voltar'),
      ab.length ? h('button', { type: 'button', class: 'primary', id: 'btnEqSaiuOk', onclick: async () => { const ab0 = presDaAtiv(a, dia).filter(presAberta), n = await equipeSaiu(a, hora.value, dia, re, true); if (n) { await setPrev(a, dia, prev.value); equipeSaiuDepois(a, dia, re, ab0); } } }, '⬅ Saíram') : null)));
}
const btnEquipeSaiu = (a, dia, re) => (a && atAndamento(a) && dia === isoDia() && presDaAtiv(a, dia).some(presAberta)
  ? h('button', { type: 'button', class: 'mini', 'data-eqsaiu': a.id, title: 'Todos desta atividade que ainda estão no site saíram', onclick: ev => { ev.stopPropagation(); formEquipeSaiu(a, dia, re); } }, '⬅ Equipe saiu') : null);
// ciclo 22g (item 11): "só visita" leva o motivo (uma frase curta, opcional) – vai às Observações do dia do RDA. Grava no evento do campo;
// o que está sendo digitado fica num rascunho e volta no redesenho
function campoMotivo(r) {
  const R0 = (S._motRasc = S._motRasc || {}), grava = async v => { v = v.trim(); if (v === (diReg()[r.id].motivo || '')) return; await setDiario('pres', r.id, { motivo: v }, 'motivo da visita', v); };
  return h('input', { type: 'text', maxlength: 140, 'data-oqmotivo': r.id, placeholder: 'motivo da visita (opcional) – vai às Observações do dia', value: R0[r.id] ?? (r.motivo || ''),
    oninput: ev => { R0[r.id] = ev.target.value; }, onchange: async ev => { await grava(ev.target.value); delete R0[r.id]; } });
}
function telaOqueFeito(ids, dia, re) {
  const volta = () => telaOqueFeito(ids, dia, re);
  // ciclo 22f (item 3): a atividade de duas ou mais pessoas que saem aparece UMA vez, com todas; a linha por pessoa fica para quem não tem atividade
  // (ou tem outra, só sua)
  const porAt = new Map(), recDe = r => planRec(planDaPres(r));
  for (const id of ids) { const r = diReg()[id]; if (r && !recDe(r)) for (const a of ativsDe(r, dia)) { if (!porAt.has(a.id)) porAt.set(a.id, []); porAt.get(a.id).push(id); } }
  const grupos = [...porAt].filter(([, l]) => l.length > 1), emGrupo = new Set(grupos.map(([a]) => a));
  const soPessoa = ids.filter(id => { const r = diReg()[id]; if (!r) return false; if (recDe(r)) return true; const L = ativsDe(r, dia); return !L.length || L.some(a => !emGrupo.has(a.id)); });
  const btCont = a => (a.continua === dia ? h('small', { class: 'di-virou', 'data-oqcontinuou': a.id }, '↪ continua amanhã')
    : h('button', { type: 'button', class: 'mini', 'data-oqcontinua': a.id, onclick: async () => { await setDiario('ativ', a.id, { continua: dia }, 'continua amanhã', a.txt); volta(); } }, '↪ continua amanhã'));
  const linhaAt = ([aid, l]) => {
    const a = diReg()[aid], rs = l.map(i => diReg()[i]), nm = rs.filter(r => !semNome(r)).map(r => r.nome), sai = rs.map(r => r.sai || '').sort().pop(), ab = atAndamento(a);
    return h('div', { class: 'di-l' + (!ab || a.continua === dia ? ' res' : ''), 'data-oqativ': aid },
      h('div', { class: 'di-txt' }, h('b', {}, `🛠 ${atRot(a)}`), h('small', {}, `${atSit(a)} · ${rs.length} pessoas${rs[0].empresa ? ' · ' + rs[0].empresa : ''}`),
        h('small', {}, [...nm, semNomeTxt(rs.length - nm.length, '')].filter(Boolean).join(', ')), ab && a.continua === dia ? rdInline(a, dia, volta) : null),
      h('div', { class: 'di-ac' }, ab ? [h('button', { type: 'button', class: 'mini primary', 'data-oqconcluir': aid, onclick: () => formConcluir(a, { dia, fim: sai, depois: volta }) }, '✔ Concluir'), btCont(a)] : null,
        h('button', { type: 'button', class: 'mini', 'data-oqfezgrupo': aid, onclick: () => formAtividade(null, { dia, pre: preFez(rs), depois: volta }) }, '🛠 Registrar outra')));
  };
  const linha = id => { const r = diReg()[id]; if (!r) return null; const pl = planDaPres(r), rec = planRec(pl), x = pl ? planX(pl, dia) : null, L = ativsDe(r, dia).filter(a => !emGrupo.has(a.id));
    const pronto = r.so_visita || (rec ? !!(x && x.ativ) : L.length && !L.some(a => atAndamento(a) && a.continua !== dia));
    return h('div', { class: 'di-l' + (pronto ? ' res' : ''), 'data-oq': id }, h('div', { class: 'di-txt' }, h('b', {}, nomePres(r)), h('small', {}, [r.empresa, r.ent && r.sai ? `${r.ent}–${r.sai}` : '', rec ? `🔁 ${pl.txt || ''}` : ''].filter(Boolean).join(' · ')),
        L.map(a => h('small', {}, `🛠 ${atRot(a)} – ${atSit(a)}`)), L.filter(a => atAndamento(a) && a.continua === dia).map(a => rdInline(a, dia, volta)), r.so_visita ? h('small', { class: 'di-virou' }, 'só visita') : null,
        r.so_visita ? campoMotivo(r) : null, rec && x && x.exec ? h('small', { class: 'di-virou' }, x.exec === 'concluida' ? '✔ executado' : 'não executado') : null),
      h('div', { class: 'di-ac' },
        rec ? [h('button', { type: 'button', class: 'mini primary', 'data-oqexec': id, onclick: async () => { await execPlano(pl, diReg()[id], dia, 'concluida'); volta(); } }, '✔ executado'),
          h('button', { type: 'button', class: 'mini', 'data-oqnexec': id, onclick: async () => { await execPlano(pl, diReg()[id], dia, 'nao_feita'); volta(); } }, 'não executado')]
          : [...L.filter(atAndamento).map(a => h('button', { type: 'button', class: 'mini primary', 'data-oqconcluir': a.id, onclick: () => formConcluir(a, { dia, fim: r.sai || '', depois: volta }) }, `✔ Concluir`)), ...L.filter(atAndamento).map(btCont),
            h('button', { type: 'button', class: 'mini', 'data-oqfez': id, onclick: () => formAtividade(null, { dia, pre: preFez([r]), depois: volta }) }, '🛠 Registrar o que fez'),
            !L.length && !r.so_visita ? h('button', { type: 'button', class: 'mini', 'data-oqvisita': id, onclick: async () => { await setDiario('pres', id, { so_visita: 1 }, 'só visita', r.nome || ''); volta(); } }, 'só visita') : null]));
  };
  modal(h('div', { class: 'ficha', id: 'oqFeito', 'data-dia': dia }, h('h2', {}, '🛠 O que foi feito?'),
    h('p', { class: 'sub' }, 'Registre o que a pessoa fez (uma ou mais atividades) ou marque "só visita"; a atividade que não acabou "continua amanhã". Escreva o que você viu, não o que se pretendia.'),
    h('div', { class: 'di-lista' }, grupos.map(linhaAt), soPessoa.map(linha)),
    h('div', { class: 'acts' }, h('button', { type: 'button', class: 'primary', id: 'btnOqFechar', onclick: async () => {   // ciclo 22g: o motivo digitado e não confirmado vai junto
      for (const [id, v] of Object.entries(S._motRasc || {})) if (diReg()[id] && v.trim() !== (diReg()[id].motivo || '')) await setDiario('pres', id, { motivo: v.trim() }, 'motivo da visita', v.trim());
      S._motRasc = {}; re(); } }, 'Fechar'))));
}
// ---------- Planejar (item 5): data, empresa (obrigatória), nome (opcional), o que vai fazer, sala (opcional), recorrência (opcional)
// ciclo 22f: nº de pessoas e nomes opcionais, "até dd/mm" ou "até concluir", frente (obrigatória), quando e quem informou. ed = a planejada que se edita.
function formPlanejar(dia, re, pre = {}, ed = null) {
  const hj = isoDia(), ehHoje = d => d === hj, comecou = !!ed && planComecou(ed), eqEd = !!ed && planEquipe(ed);
  const xd = h('input', { type: 'date', id: 'proxData', min: ed ? null : hj, value: pre.data || '', disabled: comecou }), xe = h('input', { type: 'text', id: 'proxEmpresa', maxlength: 80, placeholder: 'empresa (obrigatória; pode ser "a confirmar")', list: 'dlEmpresas', autocomplete: 'off', value: pre.empresa || '' });
  const xq = h('input', { type: 'number', id: 'proxN', min: 1, max: 99, inputmode: 'numeric', style: 'width:70px', value: eqEd ? ed.n || '' : '' });
  const xn = h('input', { type: 'text', id: 'proxNome', maxlength: 600, placeholder: 'nome(s), se informados – separados por vírgula', autocomplete: 'off', value: eqEd ? planVagas(ed).filter(v => !v.extra).map(vagaNome).filter(Boolean).join(', ') : pre.nome || '' });
  const xt = h('input', { type: 'text', id: 'proxTxt', placeholder: `o que vai fazer – ${DITAR}`, maxlength: 400, value: pre.txt || '' });
  const xs = campoLocal('proxSala', pre.sala || '', pre.sala_det || ''), tipo = h('select', { id: 'proxTipo' }, AT_TIPOS.map(([v, t]) => h('option', { value: v, selected: v === (pre.tipo || 'outro') }, t)));
  const xa = h('input', { type: 'date', id: 'proxAte', min: pre.data || hj, value: pre.ate || '', disabled: !!pre.ate_concluir });
  const xc = h('input', { type: 'checkbox', id: 'proxAteConcluir', checked: !!pre.ate_concluir, onchange: () => { xa.disabled = xc.checked; if (xc.checked) xa.value = ''; } }), xf = h('input', { type: 'checkbox', id: 'proxFds', checked: !!pre.fds });
  xd.addEventListener('change', () => { xa.min = xd.value || hj; });
  // frente: a última usada para a empresa; sem histórico, nada vem escolhido e o plano não salva sem a escolha
  let frente = pre.frente || frentePadrao(pre.empresa), tocou = !!pre.frente;
  const frBox = h('div', { class: 'di-seg', id: 'proxFrente' }, FRENTES.map(([v, t]) => h('button', { type: 'button', class: 'chip', 'data-proxfrente': v, onclick: () => { frente = v; tocou = true; pintaF(); } }, t)));
  const frAviso = h('small', { id: 'proxFrenteAviso' });
  const pintaF = () => { for (const b of frBox.children) { const on = b.dataset.proxfrente === frente; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    frAviso.textContent = frente === 'L117' ? 'O plano e a atividade ficam fora do RDA da MD; a presença continua no RDA.' : frente ? '' : 'Escolha a frente (empresa sem histórico).'; };
  const padraoF = () => { if (!tocou) { frente = frentePadrao(xe.value); pintaF(); } };
  xe.addEventListener('input', padraoF); xe.addEventListener('change', padraoF);
  // quando foi informado: em branco = agora (a hora do lançamento); para trás, sim; para a frente, não
  const inf0 = ed && ed.informado_em ? `${isoLocal(ed.informado_em).slice(0, 10)}T${diHora(ed.informado_em)}` : '';
  const xi = h('input', { type: 'datetime-local', id: 'proxInfEm', value: inf0 }), xw = h('input', { type: 'text', id: 'proxInfQuem', maxlength: 120, placeholder: 'quem informou (ex.: a empresa, por mensagem)', autocomplete: 'off', value: (ed && ed.quem_informou) || '' });
  const sem = new Set(), semBox = h('div', { class: 'di-seg', id: 'proxSem' }, SEMANA.map((d, k) => h('button', { type: 'button', class: 'chip', 'data-proxsem': k, 'aria-pressed': 'false',
    onclick: ev => { if (sem.has(k)) sem.delete(k); else sem.add(k); ev.target.classList.toggle('on', sem.has(k)); ev.target.setAttribute('aria-pressed', String(sem.has(k))); } }, d)));
  const jaFoi = () => formAtividade(null, { dia: hj, pre: { txt: xt.value.trim(), sala: xs.valor().sala, sala_det: xs.valor().sala_det, sala_nome: xs.valor().sala_nome, tipo: tipo.value, quem: [xn.value.trim(), xe.value.trim()].filter(Boolean).join(' · '), ...ativFrente({ frente }) }, depois: re });
  const hoje = h('div', { class: 'di-hoje', id: 'proxHoje', hidden: true }, h('b', {}, 'É para hoje: já aconteceu?'),
    h('button', { type: 'button', class: 'mini primary', id: 'btnProxJaAconteceu', onclick: jaFoi }, '🛠 Já aconteceu – registrar como atividade'),
    h('button', { type: 'button', class: 'mini', id: 'btnProxHojeMesmo', onclick: () => salvar(true) }, '📅 Ainda não – esperado hoje'));
  const salvar = async forcaHoje => {
    const t = xt.value.trim(), e = ehAConf(xe.value) ? A_CONFIRMAR : xe.value.trim(), per = xc.checked || (!!xa.value && xa.value !== xd.value);
    if (!xd.value || !t) { toast('Informe a data e o que vai fazer'); return; } if (!e) { toast('Informe a empresa (ou "a confirmar")'); xe.focus(); return; }
    if (xa.value && xa.value < xd.value) { toast('O último dia é antes do primeiro'); xa.focus(); return; }
    if (per && sem.size) { toast('Escolha o período OU os dias da semana'); return; }
    if (!frente) { pintaF(); toast('Escolha a frente: Lote 02, Lote 117 ou Site'); frBox.scrollIntoView({ block: 'nearest' }); return; }
    const vistos = new Set(), nomes = xn.value.split(/[,;\n]/).map(x => x.trim()).filter(x => x && !vistos.has(prepNorm(x)) && vistos.add(prepNorm(x))), n = Math.max(+xq.value || 0, nomes.length);
    if (sem.size && n > 1) { toast('A recorrente é de uma pessoa: para equipe, use o período'); return; }
    const eq = !sem.size && (n > 1 || per || ehAConf(e) || eqEd);
    const info = xi.value && xi.value !== inf0 ? new Date(xi.value).getTime() : (ed && ed.informado_em) || Date.now();
    if (!info || info > Date.now() + 60e3) { toast('"Informado em" não pode ser no futuro'); xi.focus(); return; }
    if (!ed && ehHoje(xd.value) && !forcaHoje && !sem.size && !per) { hoje.hidden = false; hoje.scrollIntoView({ block: 'nearest' }); return; }
    const l = xs.valor(), p = diLista('pessoa', x => !x.inativa && nomes[0] && prepNorm(x.nome) === prepNorm(nomes[0]) && prepNorm(x.empresa) === prepNorm(e))[0];
    const v = { data: xd.value, txt: t, empresa: e, nome: eq ? '' : nomes[0] || '', pessoa: !eq && p ? p.id : '', tipo: tipo.value, ...l, ...(sem.size ? { sem: [...sem].sort(), ativo: 1 } : {}), plano: 1,
      frente, informado_em: info, quem_informou: xw.value.trim(), ...(ed && info !== ed.informado_em ? { inf_sem_hora: 0, inf_padrao: 0 } : {}), ...(per || ed ? { ate: per && !xc.checked ? xa.value : '', ate_concluir: per && xc.checked ? 1 : 0, fds: per && xf.checked ? 1 : 0 } : {}),
      ...(eq ? { n: n || 1, vagas: montarVagas(n || 1, nomes, e, ed ? planVagas(ed) : []) } : {}) };
    // ciclo 22g (item 5b): frente do plano trocada com atividade aberta dele → pergunta se troca também a da atividade (em 14/12 o plano voltou a L02 e
    // a atividade ficou L117, fora do RDA da MD)
    const abertasFr = ed && ed.frente !== frente ? ativsPlano(ed).filter(a => atAndamento(a) && (a.frente || '') !== frente) : [];
    const trocaAt = abertasFr.length && confirm(`A planejada passa para ${frenteRot(frente)}.\n\nHá ${abertasFr.length === 1 ? 'uma atividade aberta dela' : abertasFr.length + ' atividades abertas dela'} em ${[...new Set(abertasFr.map(a => frenteRot(a.frente) || 'sem frente'))].join(', ')}:\n${abertasFr.map(a => '• ' + (a.txt || '')).join('\n')}\n\nOK = trocar também a frente da atividade\nCancelar = só a da planejada`);
    const r = await setDiario('prox', ed ? ed.id : diId('prox'), v, ed ? 'visita planejada editada' : 'visita planejada', `${xd.value} ${t}`);
    if (trocaAt) for (const a of abertasFr) await setDiario('ativ', a.id, ativFrente({ frente }), 'frente', `${a.frente || '–'} → ${frente} (com a planejada)`);
    // ciclo 22g (item 7): empresa completada depois (ex.: "a confirmar" → o nome) → propaga ao cadastro e às presenças das pessoas da planejada, uma a uma
    const cands = ed && !ehAConf(e) && prepNorm(e) !== prepNorm(ed.empresa) ? pessoasDoPlano(ed).filter(x => prepNorm(x.p.empresa) !== prepNorm(e) || x.prs.some(r => prepNorm(r.empresa) !== prepNorm(e))) : [];
    if (cands.length) { toast('Planejada alterada'); formPropEmpresa(r, ed.empresa || '', e, cands, re); return; }
    toast(ed ? 'Planejada alterada' : sem.size ? `Planejada: toda ${[...sem].sort().map(k => SEMANA[k]).join(', ')}` : `Planejada para ${planQuando(r)}`); re();
  };
  pintaF();
  return h('div', { class: 'di-form plan-form', id: 'proxForm' }, h('label', {}, 'Data ', xd), h('label', {}, 'até (opcional) ', xa), h('label', { class: 'chk' }, xc, ' até concluir'), h('label', { class: 'chk' }, xf, ' também sáb., dom. e feriado'),
    xe, h('label', {}, 'nº de pessoas ', xq), xn, xt, xs.el, h('label', {}, 'Tipo ', tipo),
    h('div', {}, h('small', {}, 'Frente '), frBox, frAviso),
    h('div', { class: 'di-form', id: 'proxInf' }, h('label', {}, 'Informado em (em branco = agora) ', xi), xw),
    ed ? null : h('div', {}, h('small', {}, 'Recorrência (opcional): dias da semana'), semBox), hoje,
    h('datalist', { id: 'dlEmpresas' }, [...empresasCad(), A_CONFIRMAR].map(v => h('option', { value: v }))),
    h('button', { type: 'button', class: 'primary', id: ed ? 'btnPlanSalvar' : 'btnProxNova', onclick: () => salvar(false) }, ed ? 'Salvar' : '📅 Planejar'));
}
function secPresenca(dia, re) {
  const hj = isoDia(), ehHoje = dia === hj, cad = diLista('pessoa', r => !r.inativa && String(r.nome || '').trim()), ult = ultPresenca();
  const doDia = presDoDia(dia), regDe = pid => diReg()[`pres-${dia}-${pid}`];
  const agora = doDia.filter(r => !String(r.sai || '').trim()), sairamL = doDia.filter(r => String(r.sai || '').trim()), ant = diLista('pres', r => r.dia < dia && presAberta(r));
  const pts = diLista('ponto', r => r.dia === dia), lastP = pts[pts.length - 1];
  const nova = S._presNova; S._presNova = null;   // a confirmação aparece uma vez, no desenho logo depois de lançar
  const campo = (r, c, tipo, rot) => c === 'sai' ? h('label', {}, rot + ' ', aoMudarSaida(h('input', { type: tipo, value: r.sai || '', 'data-pres': `sai:${r.id}` }), r, async v => { await setDiario('pres', r.id, { sai: v, ...(r.sai_fech ? { sai_fech: 0 } : {}) }, 'sai', v); re(); })) : h('label', {}, rot + ' ', h('input', { type: tipo, value: r[c] || '', min: tipo === 'number' ? 1 : null, 'data-pres': `${c}:${r.id}`,
    onchange: async ev => { await setDiario('pres', r.id, { [c]: tipo === 'number' ? Math.max(1, +ev.target.value || 1) : ev.target.value }, c, ev.target.value); if (r.dia !== dia) re(); } }));
  const completar = r => { const i = h('input', { type: 'text', maxlength: 80, placeholder: 'nome', 'data-prescompletar': r.id });
    return h('span', { class: 'di-completar' }, i, h('button', { type: 'button', class: 'mini primary', 'data-presnome': r.id, onclick: async () => { if (await completarNome(r, i.value)) re(); } }, 'Salvar nome')); };
  const tirar = r => h('button', { type: 'button', class: 'mini apagar', 'data-presapagar': r.id, title: 'Tirar desta presença (o cadastro fica)', onclick: async () => {
    if (!confirm(`Tirar "${nomePres(r)}" da presença de ${diBr(r.dia)}?`)) return; const p = r.pessoa && diReg()[r.pessoa];
    await setDiario('pres', r.id, { apagado: 1, ...(p && p.fixa ? { nao_veio: 1 } : {}) }, 'saiu da lista do dia', nomePres(r)); if (r.plano && r.vaga) await sincAtivPlano(r.plano, r.dia); re(); } }, '✕');
  // uma linha por pessoa: a presença aberta de dia anterior de quem já tem linha hoje (no site, saiu ou fixo que não chegou) aparece DENTRO dessa linha,
  // com a saída a informar; só quem não tem linha hoje fica no destaque "Sem saída de dia anterior"
  const comLinha = new Set([...doDia.map(r => r.pessoa), ...cad.filter(p => p.fixa && !regDe(p.id)).map(p => p.id)].filter(Boolean));
  const antSolta = ant.filter(a => !a.pessoa || !comLinha.has(a.pessoa));
  const avisoAnt = pid => ant.filter(a => a.pessoa && a.pessoa === pid).map(a => h('div', { class: 'di-antin', 'data-presantin': a.id },
    h('b', {}, `⚠ sem saída desde ${diBr(a.dia).slice(0, 5)}${a.ent ? ' (entrada ' + a.ent + ')' : ''}`), campo(a, 'sai', 'time', 'saída')));
  const extra = r => { const pl = planDaPres(r), x = pl ? planX(pl, dia) : null, L = ativsDe(r, dia);
    return [pl ? `${planRec(pl) ? '🔁' : '📅'} ${pl.txt || ''}` : '', planRec(pl) && x && x.exec ? (x.exec === 'concluida' ? '✔ executado' : 'não executado') : '', L.length ? `🛠 ${L.length} atividade(s)` : '', r.so_visita ? 'só visita' : '', r.pessoa && ehCasa(r.pessoa) ? '🏠 da casa' : ''].filter(Boolean).join(' · '); };
  const sel = new Set();
  const linha = (r, modo) => h('div', { class: 'di-l di-pres' + (semNome(r) || r.equipe ? ' pend' : '') + (modo === 'ant' ? ' ant' : '') + (nova && nova.id === r.id ? ' novo' : ''), 'data-presid': r.id, 'data-presmodo': modo },
    h('div', { class: 'di-txt' }, modo === 'agora' && ehHoje ? h('label', { class: 'chk di-sel' }, h('input', { type: 'checkbox', 'data-pressel': r.id, onchange: ev => { if (ev.target.checked) sel.add(r.id); else sel.delete(r.id); } }), ' ') : null,
      h('b', {}, nomePres(r)), h('small', {}, [r.empresa, r.funcao, modo === 'ant' ? `sem saída desde ${diBr(r.dia).slice(0, 5)}` : '', r.motivo].filter(Boolean).join(' · ') || '—'),
      extra(r) ? h('small', { class: 'di-virou', 'data-presextra': r.id }, extra(r)) : null,
      semNome(r) ? completar(r) : null, r.equipe ? h('small', { class: 'di-eqsem', 'data-eqsem': r.id }, 'equipe sem nomes – informe os nomes na Revisão do dia') : null,
      modo !== 'ant' && r.pessoa ? avisoAnt(r.pessoa) : null),
    h('div', { class: 'di-ac' }, r.equipe ? campo(r, 'n', 'number', 'pessoas') : null, campo(r, 'ent', 'time', 'entrada'), campo(r, 'sai', 'time', 'saída'),
      modo === 'agora' && ehHoje ? h('button', { type: 'button', class: 'mini primary', 'data-saiu': r.id, onclick: () => sairam([r], diHora(Date.now()), dia, re) }, '⬅ Saiu agora') : null,
      modo !== 'ant' ? h('button', { type: 'button', class: 'mini', 'data-presfez': r.id, title: 'Registrar o que esta pessoa fez (abre uma Atividade com ela)',
        onclick: () => formAtividade(null, { dia, pre: preFez([r]), depois: re }) }, '🛠 o que fez') : null,
      tirar(r)));
  const conf = S.meta.conferente || 'Conferente';
  const linhaConf = () => h('div', { class: 'di-l di-pres conf', id: 'presConferente', 'data-conf': lastP.tipo },
    h('div', { class: 'di-txt' }, h('b', {}, `${conf} (conferente)`), h('small', {}, pts.map(p => `${p.tipo === 'cheguei' ? 'chegou' : 'saiu'} ${diHora(p.hora)}`).join(' · ') + ' – pelo Cheguei / Saí')));
  const faltam = cad.filter(p => p.fixa && !regDe(p.id)), naoVieram = cad.filter(p => p.fixa && regDe(p.id) && regDe(p.id).apagado);
  const hEnt = h('input', { type: 'time', id: 'presHora', value: ehHoje ? diHora(Date.now()) : '', oninput: () => { hEnt.dataset.mexeu = '1'; } });
  // ciclo 22b (item 1): hoje, sem mexer no campo, a entrada é a hora do toque (antes: a hora em que a tela foi aberta)
  const hora = () => (ehHoje && !hEnt.dataset.mexeu ? diHora(Date.now()) : hEnt.value);
  const chegou = async p => { if (!ehHoje && !hEnt.value) { toast('Informe a hora de entrada'); hEnt.focus(); return; } await lancarPres(p, dia, hora()); re(); };
  const faltaL = faltam.map(p => h('div', { class: 'di-l di-pres falta', 'data-presfalta': p.id }, h('div', { class: 'di-txt' }, h('b', {}, p.nome), h('small', {}, [p.empresa, p.funcao, 'fixo'].filter(Boolean).join(' · ')), avisoAnt(p.id)),
    h('div', { class: 'di-ac' }, h('button', { type: 'button', class: 'mini primary', 'data-chegou': p.id, onclick: () => chegou(p) }, '✔ Chegou'),
      h('button', { type: 'button', class: 'mini', 'data-naoveio': p.id, onclick: async () => { await setDiario('pres', `pres-${dia}-${p.id}`, { pessoa: p.id, nome: p.nome, empresa: p.empresa || '', funcao: p.funcao || '', equipe: p.equipe ? 1 : 0, n: 1, apagado: 1, nao_veio: 1, dia }, 'não veio', p.nome); re(); } }, 'não veio'))));
  // ciclo 22b (item 6): "Esperados hoje" – fixos que não chegaram + visitas planejadas para o dia + recorrentes do dia; um "Chegou" para todos
  // ciclo 22f: a equipe fica em "Esperados" enquanto faltar alguém do nº informado; completa, sobra só o "+ mais uma pessoa"
  const eqVeio = planDoDia(dia).filter(p => planEquipe(p) && !planFim(p) && (planX(p, dia) || {}).sit === 'chegou');
  const esper = planDoDia(dia).filter(p => !planX(p, dia) || (eqVeio.includes(p) && vagasFaltam(p, dia).length)), completas = eqVeio.filter(p => !esper.includes(p)),
    naoVeioP = planDoDia(dia).filter(p => (planX(p, dia) || {}).sit === 'nao_veio');
  const planEqL = p => {
    const tem = vagasNoDia(p, dia).size, fal = vagasFaltam(p, dia).length, a = ativsPlano(p).find(atAndamento);
    const abre = () => { if (!ehHoje && !hEnt.value) { toast('Informe a hora de entrada'); hEnt.focus(); return; } telaChegada(p, dia, hora(), re); };
    return h('div', { class: 'di-l di-pres falta plan', [fal ? 'data-esperado' : 'data-plancompleto']: p.id },
      h('div', { class: 'di-txt' }, h('b', {}, `📅 ${p.empresa || '(a completar)'} · ${planEqRot(p)}`),
        h('small', {}, [p.txt, p.sala ? rotSala(p.sala, p.sala_det, p.sala_nome) : '', planPer(p) ? planQuando(p) : 'planejada', frenteRot(p.frente)].filter(Boolean).join(' · ')),
        tem ? h('small', { class: 'di-virou', 'data-planfaltam': p.id }, fal ? `chegaram ${tem} · faltam ${fal}` : `equipe completa (${tem})`)
          : a ? h('small', { class: 'di-virou' }, `🛠 em andamento desde ${diBr(a.dia).slice(0, 5)} – "Chegou" continua a mesma atividade`) : null),
      h('div', { class: 'di-ac' }, fal ? h('button', { type: 'button', class: 'mini primary', 'data-planchegou': p.id, onclick: abre }, tem ? '✔ Chegou mais gente' : '✔ Chegou')
        : h('button', { type: 'button', class: 'mini', 'data-planmais': p.id, onclick: abre }, '+ mais uma pessoa'), tem ? btnEquipeSaiu(a, dia, re) : null,
      tem ? null : h('button', { type: 'button', class: 'mini', 'data-plannaoveio': p.id, onclick: async () => { await naoVeioPlano(p, dia); re(); } }, 'não veio')));
  };
  const planL = esper.map(p => { if (planEquipe(p)) return planEqL(p); const nm = p.nome ? null : h('input', { type: 'text', maxlength: 80, placeholder: 'nome de quem chegou', 'data-plannome': p.id });
    return h('div', { class: 'di-l di-pres falta plan', 'data-esperado': p.id }, h('div', { class: 'di-txt' }, h('b', {}, `${planRec(p) ? '🔁' : '📅'} ${p.nome || p.empresa || '(a completar)'}`),
        h('small', {}, [p.nome ? p.empresa : '', p.txt, p.sala ? rotSala(p.sala, p.sala_det, p.sala_nome) : '', planRec(p) ? `toda ${semRot(p)}` : 'planejada'].filter(Boolean).join(' · ')), nm),
      h('div', { class: 'di-ac' }, planRec(p) ? h('button', { type: 'button', class: 'mini primary', 'data-planveiofez': p.id, title: 'Veio e fez: presença com entrada e saída + atividade concluída, num toque', onclick: () => formVeioFez(p, dia, re, nm ? nm.value : '') }, '✔ Veio e fez') : null,
        h('button', { type: 'button', class: 'mini' + (planRec(p) ? '' : ' primary'), 'data-planchegou': p.id, onclick: async () => {
          if (!ehHoje && !hEnt.value) { toast('Informe a hora de entrada'); hEnt.focus(); return; } if (await chegouPlano(p, dia, hora(), nm ? nm.value : '')) re(); } }, '✔ Chegou'),
        h('button', { type: 'button', class: 'mini', 'data-plannaoveio': p.id, onclick: async () => { await naoVeioPlano(p, dia); re(); } }, 'não veio'))); });
  const naoVeioL = naoVeioP.map(p => { const x = planX(p, dia), nd = h('input', { type: 'date', min: (() => { const d = new Date(+dia.slice(0, 4), +dia.slice(5, 7) - 1, +dia.slice(8, 10) + 1); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; })(), 'data-planremdata': p.id });
    return h('div', { class: 'di-l di-pres res', 'data-plannaoveiol': p.id }, h('div', { class: 'di-txt' }, h('b', {}, `não veio: ${p.empresa || ''}${planEquipe(p) ? ' · ' + planEqRot(p) : p.nome ? ' · ' + p.nome : ''}`), h('small', {}, [p.txt, x.remarcada_para ? `remarcada para ${diBr(x.remarcada_para)}` : ''].filter(Boolean).join(' · '))),
      x.remarcada_para ? null : h('div', { class: 'di-ac' }, planEquipe(p) ? h('button', { type: 'button', class: 'mini', 'data-planveio': p.id, title: 'Chegou depois: volta para os esperados', onclick: async () => { await setDiario('planx', x.id, { apagado: 1 }, 'desfeito o não veio', p.txt || ''); re(); } }, '↩ chegou depois') : null,
        planPer(p) && planComecou(p) ? h('button', { type: 'button', class: 'mini', 'data-planperiodo': p.id, onclick: () => editarPlano(p, dia, re) }, '✎ mudar período') : [nd, h('button', { type: 'button', class: 'mini primary', 'data-planremarcar': p.id, onclick: async () => { if (await remarcarPlano(p, dia, nd.value)) re(); } }, '↻ remarcar')])); });
  // lançar: lista suspensa com busca no cadastro (fixos e não fixos), quem veio por último primeiro; "+ Pessoa nova" só para quem não está na lista
  const presentes = new Set(doDia.map(r => r.pessoa).filter(Boolean));
  const ordem = [...cad].sort((a, b) => (ult[b.id] || 0) - (ult[a.id] || 0) || (a.nome || '').localeCompare(b.nome || ''));
  const busca = h('input', { type: 'search', id: 'pesBusca', placeholder: 'quem chegou? nome, empresa ou função', autocomplete: 'off', maxlength: 80 });
  const sug = h('div', { class: 'di-sugest', id: 'pesSugest', role: 'listbox' });
  const desenha = () => { const q = busNorm(busca.value).split(/\s+/).filter(Boolean);
    const L = ordem.filter(p => !presentes.has(p.id) && q.every(t => busNorm(`${p.nome} ${p.empresa || ''} ${p.funcao || ''}`).includes(t))).slice(0, 30); sug.innerHTML = '';
    for (const p of L) sug.append(h('div', { class: 'di-sug', 'data-pessugl': p.id },
      h('button', { type: 'button', class: 'di-sugbt', role: 'option', 'data-pessug': p.id, onclick: () => chegou(p) }, h('b', {}, p.nome + (p.equipe ? ' (equipe)' : '')), h('small', {}, [p.empresa, p.funcao, p.casa ? 'da casa' : '', ult[p.id] ? 'veio em ' + diBr(isoLocal(ult[p.id]).slice(0, 10)).slice(0, 5) : 'ainda não veio'].filter(Boolean).join(' · '))),
      h('button', { type: 'button', class: 'mini' + (p.fixa ? ' on' : ''), 'data-pesfixa': p.id, 'aria-pressed': String(!!p.fixa), title: 'Fixo: entra sozinho com o Cheguei', onclick: async () => { await setDiario('pessoa', p.id, { fixa: p.fixa ? 0 : 1 }, p.fixa ? 'deixou de ser fixa' : 'pessoa fixa', p.nome); re(); } }, p.fixa ? '📌 fixo' : '📌'),
      h('button', { type: 'button', class: 'mini' + (p.casa ? ' on' : ''), 'data-pescasa': p.id, 'aria-pressed': String(!!p.casa), title: 'Equipe da casa: não pergunta "o que foi feito"', onclick: async () => { await setDiario('pessoa', p.id, { casa: p.casa ? 0 : 1 }, p.casa ? 'deixou de ser da casa' : 'equipe da casa', p.nome); re(); } }, '🏠'),
      h('button', { type: 'button', class: 'mini', 'data-pesedit': p.id, title: 'Corrigir o cadastro (nome, empresa, função)', onclick: () => formPessoa(p, re) }, '✎'),
      h('button', { type: 'button', class: 'mini', 'data-pestirar': p.id, title: 'Tirar do cadastro (não apaga os dias já registrados)', onclick: async () => { if (!confirm(`Tirar "${p.nome}" do cadastro de pessoas?`)) return; await setDiario('pessoa', p.id, { inativa: 1 }, 'saiu do cadastro', p.nome); re(); } }, '✕')));
    if (!L.length) sug.append(h('p', { class: 'sub', id: 'pesSugVazio' }, q.length ? 'Não está na lista: use "+ Pessoa nova" abaixo.' : 'Ninguém no cadastro ainda: use "+ Pessoa nova" abaixo.'));
  };
  busca.oninput = desenha; desenha();
  const nn = h('input', { type: 'text', id: 'pesNome', placeholder: 'nome (ou a equipe, ex.: Eletricistas)', maxlength: 80, autocomplete: 'off' }), ne = h('input', { type: 'text', id: 'pesEmpresa', placeholder: 'empresa', maxlength: 80 }), nf = h('input', { type: 'text', id: 'pesFuncao', placeholder: 'função (opcional)', maxlength: 80 });
  const nfx = h('input', { type: 'checkbox', id: 'pesFixa' }), ncs = h('input', { type: 'checkbox', id: 'pesCasa' }), nq = h('input', { type: 'checkbox', id: 'pesEquipe' }), nx = h('input', { type: 'number', id: 'pesN', min: 1, value: 2, style: 'width:70px' });
  const nac = h('input', { type: 'checkbox', id: 'pesACompletar', onchange: () => { nn.disabled = nac.checked; if (nac.checked) nn.value = ''; } });
  // ciclo 22b (itens 1 e 2): pessoa nova = nome e empresa; confirmação visível; "nome a completar" da mesma empresa no dia = pergunta se é a mesma pessoa
  const addPes = async () => { const v = nn.value.trim(), emp = ne.value.trim(), eq = nq.checked ? 1 : 0, n = eq ? Math.max(1, +nx.value || 1) : 1;
    if (!ehHoje && !hEnt.value) { toast('Informe a hora de entrada'); hEnt.focus(); return; }
    if (nac.checked) { if (!emp) { toast('Com nome a completar, escreva ao menos a empresa'); ne.focus(); return; }
      const r = await setDiario('pres', `pres-${dia}-${diId('anon')}`, { pessoa: '', nome: '', nome_pend: 1, empresa: emp, funcao: nf.value.trim(), equipe: eq, n, apagado: 0, dia, ent: hora() }, 'entrada (nome a completar)', emp); presNova(r); re(); return; }
    if (!v) { toast('Escreva o nome (ou marque "nome a completar")'); nn.focus(); return; }
    if (!emp) { toast('Escreva a empresa'); ne.focus(); return; }
    if (cad.some(p => prepNorm(p.nome) === prepNorm(v) && prepNorm(p.empresa) === prepNorm(emp))) { toast('Essa pessoa já está no cadastro: escolha na lista'); busca.value = v; desenha(); return; }
    const anon = doDia.find(r => semNome(r) && !r.equipe && prepNorm(r.empresa) === prepNorm(emp));
    if (anon && confirm(`Já há "(nome a completar) · ${anon.empresa}" no site desde ${anon.ent || '—'}. É a mesma pessoa?\n\nOK = é a mesma (completa o nome)\nCancelar = é outra pessoa`)) {
      await completarNome(anon, v); if (nf.value.trim() && !anon.funcao) await setDiario('pres', anon.id, { funcao: nf.value.trim() }, 'funcao', nf.value.trim());
      const p = pesDe(diReg()[anon.id].pessoa); if (p && (nfx.checked || ncs.checked)) await setDiario('pessoa', p.id, { fixa: nfx.checked ? 1 : 0, casa: ncs.checked ? 1 : 0 }, 'cadastro', v);
      presNova(diReg()[anon.id]); re(); return; }
    const p = await setDiario('pessoa', diId('pessoa'), { nome: v, empresa: emp, funcao: nf.value.trim(), equipe: eq, n, fixa: nfx.checked ? 1 : 0, casa: ncs.checked ? 1 : 0 }, 'pessoa nova', v);
    await lancarPres(p, dia, hora()); re(); };
  const confAqui = lastP && lastP.tipo === 'cheguei', confSaiu = lastP && lastP.tipo === 'sai';
  const nAgora = agora.reduce((a, r) => a + (r.equipe ? +r.n || 1 : 1), 0) + (confAqui ? 1 : 0);
  // saída em grupo (item 4): marcar várias pessoas → "saíram às hh:mm" (hora editável)
  const hGr = h('input', { type: 'time', id: 'presGrupoHora', value: diHora(Date.now()) });
  const grupo = ehHoje && agora.length > 1 ? h('div', { class: 'di-form', id: 'presGrupo' }, h('small', {}, 'Saída em grupo: marque as pessoas ☑ e'), h('label', {}, 'saíram às ', hGr),
    h('button', { type: 'button', class: 'mini primary', id: 'btnPresGrupo', onclick: async () => { if (!sel.size) { toast('Marque quem saiu'); return; } if (!hGr.value) { toast('Informe a hora'); return; }
      await sairam(agora.filter(r => sel.has(r.id)), hGr.value, dia, re); } }, '⬅ Saíram')) : null;
  return h('section', { class: 'di-sec presenca', id: 'diPessoas', 'data-dia': dia }, h('h3', {}, `👥 Presença – ${nAgora} no site ${ehHoje ? 'agora' : 'em ' + diBr(dia)}`),
    nova ? h('p', { class: 'di-confirma', id: 'presConfirma', role: 'status' }, nova.txt) : null,
    antSolta.length ? h('div', { class: 'di-ant', id: 'presAnt' }, h('b', {}, `⚠ Sem saída de dia anterior (${antSolta.length}) – informe a saída`), antSolta.map(r => linha(r, 'ant'))) : null,
    h('h4', {}, ehHoje ? 'No site agora' : 'No site (sem saída)'), h('div', { class: 'di-lista', id: 'presAgora' }, confAqui ? linhaConf() : null, agora.map(r => linha(r, 'agora')),
      !agora.length && !confAqui ? h('p', { class: 'sub' }, 'Ninguém.') : null), grupo,
    faltam.length || esper.length || naoVieram.length || naoVeioP.length ? h('h4', {}, `Esperados ${ehHoje ? 'hoje' : 'no dia'} (${faltam.length + esper.length})`) : null,
    faltam.length || esper.length ? h('div', { class: 'di-lista', id: 'presFaltam' }, faltaL, planL) : null,
    completas.length ? h('div', { class: 'di-lista', id: 'planCompletas' }, completas.map(planEqL)) : null,
    naoVeioL.length ? h('div', { class: 'di-lista', id: 'planNaoVeio' }, naoVeioL) : null,
    naoVieram.length ? h('p', { class: 'sub', id: 'presNaoVieram' }, 'Não vieram: ' + naoVieram.map(p => p.nome).join(', ')) : null,
    h('h4', {}, `Saíram ${ehHoje ? 'hoje' : 'no dia'} (${sairamL.length + (confSaiu ? 1 : 0)})`), h('div', { class: 'di-lista', id: 'presSairam' }, confSaiu ? linhaConf() : null, sairamL.map(r => linha(r, 'sairam'))),
    h('div', { class: 'di-lanca', id: 'presLancar' }, h('b', {}, '+ Lançar presença'), h('label', {}, 'Entrada ', hEnt), busca, sug),
    h('div', { class: 'di-form', id: 'pesNovaForm' }, h('b', {}, '+ Pessoa nova'), nn, ne, nf, h('label', { class: 'chk' }, nac, ' nome a completar (só empresa e função)'), h('label', { class: 'chk' }, nfx, ' fixa (todos os dias com Cheguei)'),
      h('label', { class: 'chk' }, ncs, ' equipe da casa'), h('label', { class: 'chk' }, nq, ' equipe, sem nomes'), h('label', {}, 'nº ', nx), h('button', { type: 'button', id: 'btnPesNova', onclick: addPes }, '+ Pessoa nova')),
    h('p', { class: 'sub' }, 'Nome e empresa (função, se souber). Documento, telefone e foto não entram aqui.'));
}

// O que falta resolver num dia: Saí do conferente, presenças sem saída (do dia e de dias anteriores), nome a completar, fotos sem sala.
async function faltaResolver(dia) {
  const pts = diLista('ponto', r => r.dia === dia), semSai = !!pts.length && pts[pts.length - 1].tipo !== 'sai';
  const abertas = diLista('pres', r => r.dia <= dia && presAberta(r)).sort((a, b) => (a.dia || '').localeCompare(b.dia || '') || (a.nome || '').localeCompare(b.nome || ''));
  const nomes = diLista('pres', r => r.dia === dia && !r.nao_veio && semNome(r));
  const fotos = (await DB.all('fotos')).filter(f => fotoSemSala(f) && f.ts && isoLocal(f.ts).slice(0, 10) === dia);
  const equipes = diLista('pres', r => r.dia === dia && !r.nao_veio && !!r.equipe);   // equipe sem nomes: passa por aqui como o "nome a completar"
  // ciclo 21b: atividades em andamento (de qualquer dia até este): concluir ou "continua amanhã"; mais de 3 dias, com aviso
  const ativs = diLista('ativ', r => atAndamento(r) && r.dia <= dia && r.continua !== dia).sort((a, b) => (a.dia || '').localeCompare(b.dia || '') || (a.ini || 0) - (b.ini || 0));
  return { semSai, abertas, nomes, fotos, equipes, ativs };
}
// pendências que vão marcadas no pacote (pode fechar com pendência)
async function pendenciasPacote() {
  const out = [], dias = [...new Set(diLista('ponto').map(r => r.dia))].filter(d => d <= isoDia()).sort();
  for (const d of dias) { const pts = diLista('ponto', r => r.dia === d); if (pts.length && pts[pts.length - 1].tipo !== 'sai') out.push({ tipo: 'sai_conferente', dia: d, txt: `${diBr(d)}: falta o Saí do conferente` }); }
  for (const r of diLista('pres', r => presAberta(r))) out.push({ tipo: 'pres_sem_saida', dia: r.dia, id: r.id, txt: `${diBr(r.dia)}: ${nomePres(r)}${r.empresa ? ' (' + r.empresa + ')' : ''} sem saída` });
  for (const r of diLista('pres', r => !r.nao_veio && !!r.equipe)) out.push({ tipo: 'equipe_sem_nomes', dia: r.dia, id: r.id, txt: `${diBr(r.dia)}: equipe sem nomes (${+r.n || 1} pessoas${r.empresa ? ', ' + r.empresa : ''})` });
  for (const r of diLista('pres', r => !r.nao_veio && semNome(r))) out.push({ tipo: 'nome_a_completar', dia: r.dia, id: r.id, txt: `${diBr(r.dia)}: presença com nome a completar${r.empresa ? ' (' + r.empresa + ')' : ''}` });
  const fs = (await DB.all('fotos')).filter(f => fotoSemSala(f) && !f.exportado);
  if (fs.length) out.push({ tipo: 'foto_sem_sala', dia: isoDia(), txt: `${fs.length} foto(s) sem sala` });
  for (const r of diLista('ativ', r => atAndamento(r) && r.continua !== isoDia())) out.push({ tipo: 'ativ_em_andamento', dia: r.dia, id: r.id, txt: `${diBr(r.dia)}: atividade em andamento – ${r.txt || ''}${atVelha(r) ? ` (há mais de ${AT_DIAS_AVISO} dias)` : ''}` });   // ciclo 21b
  return out;
}
function abrirRevisao(dia) { if (!S.seed) return; return telaRevisao({ dia: dia || isoDia() }); }
const REV_ESPERA = 1500;   // ciclo 22h (B): ms sem mudar para a saída digitada na Revisão ser gravada
// Revisão do dia (mock-up 6). fechar = true: aberta pelo "Fechar o dia" (substitui o "Antes de fechar o dia" do ciclo 20, sem perder nada dele:
// quem não saiu já vem com a hora do último registro do dia; falta de Cheguei / Saí pede a hora, em branco = pula). Pode fechar com pendência.
// Devolve uma promessa: true = fechar (no modo fechar), false = cancelou. Trocar de dia, lançar e editar redesenham a mesma tela (a promessa é a mesma).
async function telaRevisao(o = {}) {
  let fim = null; const pr = o.res ? null : new Promise(r => { fim = r; }); const res = o.res || fim; o = { ...o, res };
  const hj = isoDia(), fechar = !!o.fechar, dia = o.dia || hj, F = await faltaResolver(dia);
  let ok = false;
  const re = d => { telaRevisao({ ...o, dia: d || dia }); };   // redesenha no mesmo modal (modal() troca o conteúdo; a promessa continua a mesma)
  const D = diReg(), todos = Object.values(D).filter(r => r && r.dia === dia && !r.apagado && !r.migrado_para);
  const dias = [...new Set([hj, dia, ...Object.values(D).filter(r => r && r.dia && !r.apagado).map(r => r.dia)])].filter(d => d <= hj).sort().reverse();
  const sel = h('select', { id: 'revDia', onchange: ev => re(ev.target.value) }, dias.map(d => h('option', { value: d, selected: d === dia }, `${diBr(d)}${d === hj ? ' (hoje)' : diaFechado(d) ? ' (fechado)' : ' (aberto)'}`)));
  const outro = h('input', { type: 'date', id: 'revOutroDia', max: hj, onchange: ev => { if (ev.target.value) re(ev.target.value); } });
  // 1. falta resolver
  const evs = (await DB.all('eventos')).filter(e => e.ts && e.tipo !== 'sistema'), doDia = d => evs.filter(e => isoLocal(e.ts).slice(0, 10) === d).map(e => e.ts);
  const ultDe = d => { const t = doDia(d); return t.length ? Math.max(...t) : (d === hj ? Date.now() : 0); };
  const pts = diLista('ponto', r => r.dia === dia), faltaChe = fechar ? !pts.some(p => p.tipo === 'cheguei') : false, faltaSai = fechar ? (!pts.length || pts[pts.length - 1].tipo !== 'sai') : F.semSai;
  // ciclo 22g (item 4): o que foi digitado em "Falta resolver" não se perde quando a tela redesenha (editar uma linha, "continua amanhã", concluir):
  // a saída é GRAVADA no evento do campo (input / change – não espera o campo perder o foco); os demais campos ficam num rascunho por dia e voltam
  // no redesenho. Em 14/12 os redesenhos do "Fechar o dia" trocaram as saídas digitadas pela hora do último registro (20:01).
  const rasc = S._revRasc && S._revRasc.dia === dia ? S._revRasc : (S._revRasc = { dia, v: {} });
  const comRasc = (inp, ch) => { if (rasc.v[ch] != null) inp.value = rasc.v[ch]; inp.addEventListener('input', () => { rasc.v[ch] = inp.value; }); inp.addEventListener('change', () => { rasc.v[ch] = inp.value; }); return inp; };
  // ciclo 22l (item 6): no "Fechar o dia" o campo de quem não saiu vem VAZIO (em 22g vinha a hora do "Saí" do conferente, e quem não a mudava mandava
  // uma hora deduzida sem perceber). Três toques ajudam: "mesma hora que a minha", "mesma da equipe" e "não sei". Só o "não sei" grava a hora deduzida
  // (sugSai: o "Saí" do conferente; sem ele, o que está sendo digitado no "Saí" que falta; sem nada, o último registro), com sai_fech: 1 – amarelo no
  // RDA. Campo que ninguém tocou continua pendente. A hora digitada ou dos dois primeiros toques é gravada na hora e não é deduzida.
  const sugSai = d => saiConf(d) || (d === dia && inSaiV() ? inSaiV() : '') || (ultDe(d) ? diHora(ultDe(d)) : '');
  let inSaiV = () => '';
  // ciclo 22h (B): gravar a cada evento do campo de hora gravava as horas do meio da digitação (18:44 passa por 18:04) e podia pedir a confirmação
  // "depois do seu Saí" no meio dela. Agora: cada tecla vai para o rascunho (um redesenho devolve o que foi digitado); grava quando o valor fica
  // estável (REV_ESPERA ms sem mudar) ou ao sair do campo. Hora depois do "Saí" do conferente nunca grava pela espera: só ao sair do campo, com a pergunta.
  const inPes = F.abertas.map(r => { const ch = 'sai:' + r.id, inp = h('input', { type: 'time', value: '', 'data-saida': r.id }); let tmr = 0;
    if (fechar && rasc.v['ded:' + r.id]) inp.dataset.ded = '1'; else if (rasc.v[ch] != null) inp.value = rasc.v[ch];
    const grava = async saindo => { clearTimeout(tmr); const v = inp.value; if (!/^\d{2}:\d{2}$/.test(v) || inp.dataset.gravada === v) return;
      if (inp.dataset.ded) return;   // "não sei": vai só ao fechar, como deduzida
      if (saidaSuspeita(v, r.dia) && !saindo) return;   // depois do "Saí" ou das 20:00: espera sair do campo
      if (!okDepoisDoSai(v, r.dia, nomePres(r))) { inp.value = inp.dataset.gravada || ''; rasc.v[ch] = inp.value; return; }
      inp.dataset.gravada = v; await setDiario('pres', r.id, { sai: v, sai_fech: 0 }, 'sai', `${v} (revisão)`); };
    inp.poe = v => { delete inp.dataset.ded; delete rasc.v['ded:' + r.id]; inp.value = v; rasc.v[ch] = v; marcaDed(inp); return grava(true); };
    inp.naoSei = () => { clearTimeout(tmr); inp.dataset.ded = '1'; rasc.v['ded:' + r.id] = 1; delete rasc.v[ch]; sugere(); };
    const digitou = () => { delete inp.dataset.ded; delete rasc.v['ded:' + r.id]; marcaDed(inp); rasc.v[ch] = inp.value; clearTimeout(tmr); tmr = setTimeout(() => grava(false), REV_ESPERA); };
    inp.addEventListener('input', digitou); inp.addEventListener('change', digitou); inp.addEventListener('blur', () => setTimeout(() => { if (inp.isConnected) grava(true); }, 0)); return inp; });   // campo tirado por um redesenho: não pergunta (fica no rascunho)
  const inChe = faltaChe ? comRasc(h('input', { type: 'time', id: 'fechChe', 'data-ponto': 'cheguei' }), 'che') : null, inSai = faltaSai ? comRasc(h('input', { type: 'time', id: 'fechSai', 'data-ponto': 'sai' }), 'sai') : null;
  if (inSai) inSaiV = () => (/^\d{2}:\d{2}$/.test(inSai.value) ? inSai.value : '');
  function marcaDed(inp) { const s = inp._ded; if (s) s.textContent = inp.dataset.ded ? `deduzida${inp.value ? ' ' + inp.value : ' – sem hora para deduzir: fica pendente'} – vai em amarelo no RDA` : ''; }
  const sugere = () => { F.abertas.forEach((r, i) => { if (inPes[i].dataset.ded) { inPes[i].value = sugSai(r.dia); marcaDed(inPes[i]); } }); };
  const btsSaida = (r, inp) => h('div', { class: 'di-ac', 'data-saidabts': r.id },
    h('button', { type: 'button', class: 'mini', 'data-saiminha': r.id, onclick: () => { const v = saiConf(r.dia) || (r.dia === dia ? inSaiV() : ''); if (!v) { toast('O seu "Saí" desse dia ainda não tem hora: informe-o primeiro'); return; } inp.poe(v); } }, 'mesma hora que a minha'),
    h('button', { type: 'button', class: 'mini', 'data-saiequipe': r.id, onclick: () => { const v = saidaDaEquipe(r); if (!v) { toast('Ninguém da equipe tem a saída informada ainda'); return; } inp.poe(v); } }, 'mesma da equipe'),
    fechar ? h('button', { type: 'button', class: 'mini', 'data-sainaosei': r.id, onclick: () => inp.naoSei() }, 'não sei') : null, inp._ded = h('small', { class: 'sub', 'data-saided': r.id }, ''));
  if (inSai) { inSai.addEventListener('input', sugere); inSai.addEventListener('change', sugere); }
  const tDia = doDia(dia), dedChe = tDia.length ? Math.min(...tDia) : 0, baseSai = dia === hj ? Date.now() : ultDe(dia);
  const usar = (inp, t, rot) => h('button', { type: 'button', class: 'mini', 'data-usar': inp.dataset.ponto, onclick: () => { inp.value = diHora(t || Date.now()); } }, `usar ${diHora(t || Date.now())}${rot ? ' (' + rot + ')' : ''}`);
  const inNome = F.nomes.map(r => comRasc(h('input', { type: 'text', maxlength: 80, placeholder: 'nome', 'data-revnome': r.id }), 'nome:' + r.id));
  const inEq = F.equipes.map(r => comRasc(h('input', { type: 'text', maxlength: 400, placeholder: `até ${+r.n || 1} nomes, separados por vírgula`, 'data-revequipe': r.id }), 'eq:' + r.id));
  const nada = !F.abertas.length && !inChe && !inSai && !F.nomes.length && !F.fotos.length && !F.equipes.length && !F.ativs.length;
  const contHoje = diLista('ativ', r => atAndamento(r) && !r.prep && r.continua === dia && (r.dia || '') <= dia);   // ciclo 22g (item 1a)
  const aplicar = async () => {
    for (let i = 0; i < F.abertas.length; i++) if (inPes[i].value && inPes[i].dataset.gravada !== inPes[i].value) {
      const sug = !!inPes[i].dataset.ded;   // ciclo 22l: só o "não sei" é deduzida
      // ciclo 22h (B): digitada depois do "Saí" e ainda não confirmada (o botão foi tocado direto do campo): pergunta aqui, uma vez
      if (!sug && !okDepoisDoSai(inPes[i].value, F.abertas[i].dia, nomePres(F.abertas[i]))) { inPes[i].value = inPes[i].dataset.gravada || ''; continue; }
      inPes[i].dataset.gravada = inPes[i].value;
      await setDiario('pres', F.abertas[i].id, { sai: inPes[i].value, sai_fech: sug ? 1 : 0 }, 'sai', `${inPes[i].value}${sug ? ' (no fechamento: "não sei", deduzida)' : ' (revisão)'}`); }
    for (const [inp, tipo] of [[inChe, 'cheguei'], [inSai, 'sai']]) if (inp && inp.value) {
      const ts = diTsDia(inp.value, dia); await setDiario('ponto', diId('ponto'), { tipo, hora: ts, dia, ...(fechar ? { no_fech: 1 } : { na_revisao: 1 }) }, tipo === 'cheguei' ? 'Cheguei' : 'Saí', `${diHora(ts)}${fechar ? ' (no fechamento)' : ' (revisão)'}`); }
    const juntadas = [];   // ciclo 22b (item 1): o nome completado é de quem já está no dia → junta e AVISA (antes juntava calado)
    for (let i = 0; i < F.nomes.length; i++) if (inNome[i].value.trim()) { const m = await completarNome(F.nomes[i], inNome[i].value); if (typeof m === 'string') juntadas.push(m); }
    if (juntadas.length) alert(juntadas.join(' · '));
    for (let i = 0; i < F.equipes.length; i++) if (inEq[i].value.trim()) await nomearEquipe(diReg()[F.equipes[i].id], inEq[i].value);   // depois das saídas: os nomes levam a saída
    S._revRasc = null;
  };
  setTimeout(sugere);   // o "não sei" já tocado antes de um redesenho mostra de novo a hora deduzida
  const secFalta = h('section', { class: 'di-sec rev-falta', id: 'revFalta' }, h('h3', {}, '⚠ Falta resolver'),
    nada ? h('p', { class: 'sub', id: 'revNada' }, '✔ Nada a resolver.') : null,
    F.abertas.length ? h('div', { id: 'fechSaidas' }, h('b', {}, `Presenças sem saída (${F.abertas.length})`),
      h('p', { class: 'sub', id: 'fechSaidasTxt' }, fechar ? 'Informe a hora de saída de cada um: digite, ou use um dos botões. "Não sei" manda a hora DEDUZIDA (amarelo no RDA). Em branco = fica pendente (vai marcado no pacote).' : 'Informe a hora de saída (grava ao digitar).'),
      h('div', { class: 'di-lista' }, F.abertas.map((r, i) => h('div', { class: 'di-l', 'data-semsaida': r.id },
        h('div', { class: 'di-txt' }, h('b', {}, nomePres(r)), h('small', {}, [r.empresa, r.dia !== dia ? `sem saída desde ${diBr(r.dia).slice(0, 5)}` : '', r.ent ? `entrada ${r.ent}` : ''].filter(Boolean).join(' · ') || '—')),
        h('label', {}, 'saída ', inPes[i]), btsSaida(r, inPes[i]))))) : null,
    inChe || inSai ? h('div', { id: 'fechPonto' }, h('b', {}, `Faltou ${[inChe ? '"Cheguei"' : '', inSai ? '"Saí"' : ''].filter(Boolean).join(' e ')} do conferente${dia === hj ? ' hoje' : ' em ' + diBr(dia)}`),
      h('p', { class: 'sub' }, 'Informe a hora, ou deixe em branco para pular: aí o escritório usa a 1ª e a última ação do dia, como antes.'),
      inChe ? h('div', { class: 'di-l' }, h('b', {}, 'Cheguei'), inChe, dedChe ? usar(inChe, dedChe, '1ª ação') : null) : null,
      inSai ? h('div', { class: 'di-l' }, h('b', {}, 'Saí'), inSai, usar(inSai, baseSai, dia === hj ? 'agora' : 'último registro')) : null) : null,
    F.equipes.length ? h('div', { id: 'revEquipes' }, h('b', {}, `Equipes sem nomes (${F.equipes.length})`), F.equipes.map((r, i) => h('div', { class: 'di-l', 'data-equipe': r.id },
      h('div', { class: 'di-txt' }, h('b', {}, `${r.nome || 'Equipe'} – ${+r.n || 1} pessoa(s)`), h('small', {}, [r.empresa, r.funcao, r.ent ? `entrada ${r.ent}` : ''].filter(Boolean).join(' · '))), inEq[i]))) : null,
    F.nomes.length ? h('div', { id: 'revNomes' }, h('b', {}, `Presenças com nome a completar (${F.nomes.length})`), F.nomes.map((r, i) => h('div', { class: 'di-l', 'data-semnome': r.id },
      h('div', { class: 'di-txt' }, h('b', {}, r.empresa || '—'), h('small', {}, [r.funcao, r.ent ? `entrada ${r.ent}` : ''].filter(Boolean).join(' · '))), inNome[i]))) : null,
    F.fotos.length ? h('p', { id: 'revFotos', class: 'rev-fotos' }, `📷 ${F.fotos.length} foto(s) sem sala neste dia – abra a foto e escolha a sala.`) : null,
    F.ativs.length ? h('div', { id: 'revAtiv' }, h('b', {}, `Atividades em andamento (${F.ativs.length})`), h('p', { class: 'sub' }, 'Concluir, ou "continua amanhã" (fica em andamento, sem pendência no pacote).'),
      F.ativs.map(r => h('div', { class: 'di-l' + (atVelha(r, dia) ? ' velha' : ''), 'data-revativ': r.id },
        h('div', { class: 'di-txt' }, h('b', {}, `🛠 ${atRot(r)}`), h('small', {}, [atSit(r), atSobre(r)].filter(Boolean).join(' · ')),
          atVelha(r, dia) ? h('small', { class: 'di-velha', 'data-revvelha': r.id }, `⚠ em andamento há ${diasEntre(r.dia, dia)} dias (mais de ${AT_DIAS_AVISO})`) : null),
        h('div', { class: 'di-ac' }, h('button', { type: 'button', class: 'mini primary', 'data-revconcluir': r.id, onclick: () => formConcluir(r, { dia, depois: () => re() }) }, '✔ Concluir'),
          h('button', { type: 'button', class: 'mini', 'data-revcontinua': r.id, onclick: async () => { await setDiario('ativ', r.id, { continua: dia }, 'continua amanhã', r.txt); toast('Continua amanhã'); re(); } }, 'continua amanhã'))))) : null,
    contHoje.length ? h('div', { id: 'revRegDia' }, h('b', {}, `Continuam amanhã – registro do dia (${contHoje.length})`),
      contHoje.map(r => h('div', { class: 'di-l' + (lancsDe(r.id, dia).length ? ' res' : ''), 'data-revrd': r.id }, h('div', { class: 'di-txt' }, h('b', {}, `🛠 ${atRot(r)}`), rdInline(r, dia, () => re()))))) : null,
    !fechar && !nada ? h('button', { type: 'button', class: 'primary', id: 'btnRevAplicar', onclick: async () => { await aplicar(); toast('Registrado'); re(); } }, '✔ Registrar o que foi preenchido') : null);
  // 2. o que entra no dia – tudo em ordem de hora; cada linha editável; "lançada às" só aqui
  const hora = r => r.k === 'pres' ? (diTsDia(r.ent, r.dia) || diTsDia(r.sai, r.dia) || r.h_fato || r.ts) : r.k === 'fato' || r.k === 'ponto' ? r.hora
    : r.k === 'ativ' ? (r.dia === dia ? r.ini : r.dia_fim === dia ? r.fim : 0) : r.k === 'ocor' ? (r.dia === dia ? r.visto : r.enc_dia === dia ? r.enc_ts : 0) : r.h_fato || r.ts;
  // ciclo 21b: também a atividade aberta antes e ainda em andamento (ou concluída neste dia) e a ocorrência aberta antes (ou encerrada neste dia)
  const deAntes = Object.values(D).filter(r => r && !r.apagado && r.dia < dia && ((r.k === 'ativ' && !r.prep && r.sit !== 'na' && (atAndamento(r) || (r.dia_fim || '') >= dia)) || (r.k === 'ocor' && (ocAberta(r) || (r.enc_dia || '') >= dia))));
  const linhas = [...todos.filter(r => ['ponto', 'pres', 'fato', 'pend', 'prox', 'clima', 'dest', 'ativ', 'ocor'].includes(r.k) && !(r.k === 'pres' && r.nao_veio) && !(r.k === 'ativ' && (r.prep || r.sit === 'na'))), ...deAntes]
    .sort((a, b) => (hora(a) || 0) - (hora(b) || 0));
  const sitDia = r => r.k === 'ativ' ? (r.dia === dia ? (r.sit === 'concluida' && r.dia_fim === dia ? 'concluída no dia' : r.sit === 'nao_feita' ? 'não feita' : 'aberta – em andamento') : r.dia_fim === dia ? `concluída (desde ${diBr(r.dia).slice(0, 5)})` : `em andamento (desde ${diBr(r.dia).slice(0, 5)})`)
    : r.dia === dia ? (ocAberta(r) ? 'vista no dia – aberta' : r.enc_dia === dia ? `vista e encerrada: ${r.enc_txt || ''}` : 'vista no dia') : r.enc_dia === dia ? `encerrada: ${r.enc_txt || ''}` : `em aberto (desde ${diBr(r.dia).slice(0, 5)})`;
  const edita = (r, c, tipo, rot) => c === 'sai' ? aoMudarSaida(h('input', { type: tipo, value: r.sai || '', 'data-revcampo': `sai:${r.id}`, title: rot }), r, async v => { await setDiario('pres', r.id, { sai: v, ...(r.sai_fech ? { sai_fech: 0 } : {}) }, 'sai', v); re(); }) : h('input', { type: tipo, value: tipo === 'time' && r.k === 'ponto' ? diHora(r.hora) : (r[c] || ''), 'data-revcampo': `${c}:${r.id}`, title: rot, maxlength: tipo === 'text' ? 300 : null,
    onchange: async ev => { const v = ev.target.value; if (!v && r.k === 'ponto') return; await setDiario(r.k, r.id, r.k === 'ponto' ? { hora: diTsDia(v, r.dia) } : { [c]: v }, c, v); re(); } });
  const desc = r => { const [ic, nm] = DI_FATO[r.tipo] || ['•', r.tipo || ''];
    return r.k === 'ponto' ? [h('b', {}, r.tipo === 'cheguei' ? '🟢 Cheguei' : '🔴 Saí'), edita(r, 'hora', 'time', 'hora')]
      : r.k === 'pres' ? [h('b', {}, `👥 ${nomePres(r)}`), h('small', {}, [r.empresa, r.funcao].filter(Boolean).join(' · ')), h('label', {}, 'entrada ', edita(r, 'ent', 'time', 'entrada')), h('label', {}, 'saída ', edita(r, 'sai', 'time', 'saída'))]
      : r.k === 'fato' ? [h('b', {}, `${ic} ${nm}`), h('span', {}, [r.oque, r.quem, r.txt].filter(Boolean).join(' · ') || '(sem texto)'), r.interno ? h('small', {}, r.nota_app ? '📱 nota do app' : '🔒 interno') : null,
        h('button', { type: 'button', class: 'mini', 'data-revedit': r.id, onclick: () => formFato(r.tipo, r, '', { depois: () => re() }) }, '✎')]
      : r.k === 'pend' ? [h('b', {}, '📌 Pendência'), edita(r, 'desc', 'text', 'descrição')]
      : r.k === 'prox' ? [h('b', {}, planRec(r) ? `📅 Planejada (toda ${semRot(r)})` : `📅 Planejada (${planPer(r) ? planQuando(r) : diBr(r.data).slice(0, 5)})`), r.empresa ? h('small', {}, [r.empresa, planEquipe(r) ? planEqRot(r) : r.nome, frenteRot(r.frente)].filter(Boolean).join(' · ')) : null, edita(r, 'txt', 'text', 'atividade')]
      : r.k === 'ativ' ? [h('b', {}, `🛠 ${atRot(r)}`), h('small', { 'data-revsit': r.id }, [sitDia(r), atSobre(r)].filter(Boolean).join(' · ')), h('button', { type: 'button', class: 'mini', 'data-revedit': r.id, onclick: () => formAtividade(r, { depois: () => re() }) }, '✎')]
      : r.k === 'ocor' ? [h('b', {}, OC_NOME[r.cat] || 'Ocorrência'), h('span', {}, r.txt || ''), h('small', { 'data-revsit': r.id }, [sitDia(r), ocLocal(r)].filter(Boolean).join(' · ')), h('button', { type: 'button', class: 'mini', 'data-revedit': r.id, onclick: () => formOcorrencia(r, { depois: () => re() }) }, '✎')]
      : r.k === 'clima' ? [h('b', {}, '☁ Clima'), h('span', {}, [r.manha && 'manhã ' + r.manha, r.tarde && 'tarde ' + r.tarde, r.parou === 'S' ? 'a chuva parou o trabalho' : ''].filter(Boolean).join(' · ') || '—')]
      : [h('b', {}, '★ Foto destaque'), h('span', {}, r.foto || '')]; };
  const secLinhas = h('section', { class: 'di-sec', id: 'revLinhas' }, h('h3', {}, `O que entra no dia (${linhas.length})`),
    linhas.length ? h('div', { class: 'di-lista' }, linhas.map(r => h('div', { class: 'di-l rev-l' + (r.dia < dia ? ' rev-antes' : ''), 'data-revlinha': r.id, 'data-revk': r.k, ...(r.dia < dia ? { 'data-revantes': r.k } : {}) },
      h('span', { class: 'rev-h' }, r.k === 'clima' || !hora(r) ? '—' : diHora(hora(r))), h('div', { class: 'di-txt' }, desc(r), lancadaDepois(r) ? h('small', { class: 'rev-lanc', 'data-lancada': r.id }, rotLancada(r)) : null,
        r.corr_fechado ? h('small', { class: 'rev-corr' }, 'correção de dia fechado – vai no próximo pacote') : null)))) : h('p', { class: 'sub' }, 'Nenhum registro neste dia.'));
  // ciclo 22b (item 14): revisar os textos ditados do dia (atividades, ocorrências, anotações) antes de fechar – editáveis aqui mesmo
  const textos = [...diLista('ativ', r => !r.prep && r.sit !== 'na' && (r.dia === dia || r.dia_fim === dia)), ...diLista('ocor', r => r.dia === dia || r.enc_dia === dia), ...diLista('fato', r => r.dia === dia && !r.migrado_para && !!r.txt)];
  const caixa = (r, c, rot) => h('label', { class: 'full' }, rot, h('textarea', { rows: 2, maxlength: 600, 'data-revtexto': `${c}:${r.id}`, onchange: async ev => { const v = ev.target.value.trim(); if (!v && c === 'txt') { toast('O texto não pode ficar vazio'); return; } await setDiario(r.k, r.id, { [c]: v }, `texto revisado (${c})`, v); toast('Texto alterado'); } }, r[c] || ''));
  const secTextos = h('section', { class: 'di-sec', id: 'revTextos' }, h('h3', {}, `📝 Revisar textos ditados (${textos.length})`),
    textos.length ? h('p', { class: 'sub' }, 'Confira o que o ditado escreveu (nomes, siglas, tags) antes de fechar. O que mudar aqui guarda o texto anterior no histórico.') : h('p', { class: 'sub' }, 'Nenhum texto ditado neste dia.'),
    textos.map(r => h('div', { class: 'di-l rev-texto', 'data-revtextoid': r.id }, h('div', { class: 'di-txt' }, h('b', {}, r.k === 'ativ' ? `🛠 ${AT_NOME[r.tipo] || 'Atividade'}` : r.k === 'ocor' ? (OC_NOME[r.cat] || 'Ocorrência') : `📝 ${(DI_FATO[r.tipo] || ['', 'Anotação'])[1]}`),
      caixa(r, 'txt', ''), r.k === 'ativ' && (r.quem_livre || (!r.quem_pessoas && !r.quem_pessoa && r.quem)) && String(r.quem_livre || r.quem).length > 40 ? caixa(r, r.quem_livre ? 'quem_livre' : 'quem', '⚠ "quem faz" longo – é descrição ditada?') : null,
      r.k === 'ocor' && r.enc_txt ? caixa(r, 'enc_txt', 'encerramento') : null))));
  // 3. lançar com hora passada: Presença, Atividade, Ocorrência ou Anotação (ciclo 21b: os quatro), em qualquer dia
  const telaPres = () => { const st = ($('#modal .mbox') || {}).scrollTop || 0;
    modal(h('div', { class: 'ficha diario', id: 'revPresenca', 'data-dia': dia }, h('h2', {}, `👥 Presença · ${diBr(dia)}`), secPresenca(dia, telaPres),
      h('div', { class: 'acts' }, h('button', { type: 'button', class: 'primary', id: 'btnRevPresVoltar', onclick: () => re() }, '← Voltar à revisão'))), () => res(false));
    const bx = $('#modal .mbox'); if (bx && $('#revPresenca')) bx.scrollTop = st; };
  const lanc = h('div', { class: 'di-bts', id: 'revLancOpcoes', hidden: true },
    h('button', { type: 'button', id: 'revLancPres', onclick: telaPres }, '👥 Presença'),
    h('button', { type: 'button', id: 'revLancAtiv', onclick: () => formAtividade(null, { dia, depois: () => re() }) }, '🛠 Atividade'),
    h('button', { type: 'button', id: 'revLancOcor', onclick: () => formOcorrencia(null, { dia, depois: () => re() }) }, '⚠ Ocorrência'),
    h('button', { type: 'button', id: 'revLancAnot', onclick: () => formFato('anotacao', null, '', { dia, depois: () => re() }) }, '📝 Anotação'));
  const secLanc = h('section', { class: 'di-sec', id: 'revLancar' }, h('button', { type: 'button', id: 'btnRevLancar', onclick: () => { lanc.hidden = !lanc.hidden; } }, '+ Lançar registro com hora passada'), lanc,
    diaFechado(dia) ? h('p', { class: 'sub', id: 'revFechadoAviso' }, `${diBr(dia)} já foi fechado neste aparelho: o que mudar vai no próximo pacote como correção daquele dia (o escritório não reabre o dia).`) : null);
  const form = h('form', { class: 'ficha revisao', id: 'revisao', 'data-dia': dia, 'data-fechar': fechar ? '1' : '0', onsubmit: async ev => {
    ev.preventDefault();
    try { await aplicar(); } catch (x) { if (x && (x.inativo || x.espelho)) { fecharModal(); return; } throw x; }
    S._pendFech = await pendenciasPacote(); ok = true; fecharModal();
  } },
    h('h2', {}, `🗓 Revisão do dia${fechar ? ' – antes de fechar' : ''}`), h('div', { class: 'grid' }, h('label', {}, 'Dia ', sel), h('label', {}, 'Outro dia ', outro)),
    secFalta, secTextos, secLinhas, secLanc,
    fechar ? h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnAntesCancelar', onclick: () => fecharModal() }, 'Cancelar'),
      h('button', { type: 'submit', class: 'primary', id: 'btnAntesOk' }, '⬇ Registrar e fechar o dia'))
      : h('div', { class: 'acts' }, h('button', { type: 'button', class: 'primary', id: 'btnRevFechar', onclick: () => fecharModal() }, 'Fechar')));
  const st = $('#revisao') ? ($('#modal .mbox') || {}).scrollTop || 0 : 0;
  modal(form, () => res(ok)); if (st) { const bx = $('#modal .mbox'); if (bx) bx.scrollTop = st; }
  return pr;
}

// ---------- ciclo 21b (v1.15.0) – Atividade, Ocorrência e Grupos de equipamentos ----------
// Atividade (registro "ativ"): tipo, frase, sobre (0..N equipamentos OU 1 sala OU nada), quem faz (cadastro ou texto livre), início (foto opcional),
// fim (foto opcional), situação (andamento / concluida / nao_feita / na). Fica "em andamento" de um dia para o outro ("desde dd/mm"); mais de 3 dias:
// aviso na lista e na Revisão do dia. "Mover": ao concluir pede o destino de cada equipamento e atualiza o "onde está" dos volumes (só aí).
// Não mexe em etapa do kanban, salvo "conclui Preparado" marcado. Atividade sobre grupo grava a lista de equipamentos do momento.
// Recorrente: modelo ("ativmod") com dias da semana; no dia, "feito / não feito / N/A" (não feito não é erro). Preparação do site: atividade
// "preparar" ligada ao item (prep); concluir marca o item como feito (o registro da Preparação continua indo no pacote, para o escritório antigo).
// Ocorrência ("ocor"): categoria, onde (sala; equipamento opcional), visto em, texto descritivo, fotos, aberta / encerrada (encerrar pede uma
// frase); aberta aparece no Diário de cada dia até encerrar. "Nota ao gestor (OC-nn)" só marca: nada é enviado nem numerado.
// Grupo ("grupo"): nome + lista de equipamentos; vai e volta nos pacotes; editável; um equipamento pode estar em mais de um grupo. Grupos
// automáticos: os prefixos de tag que a sala já filtra (HTAN, HTBP…), sem precisar salvar.
const AT_TIPOS = [['identificar', 'Identificar'], ['separar', 'Separar'], ['mover', 'Mover'], ['preparar', 'Preparar'], ['embalar', 'Embalar'], ['limpar', 'Limpar'], ['organizar', 'Organizar'], ['inspecionar', 'Inspecionar / avaliar'], ['outro', 'Outro']];   // ciclo 22b (item 13): inspecionar / avaliar
const AT_NOME = Object.fromEntries(AT_TIPOS);
const OC_CAT = [['seguranca', '⛑ Segurança'], ['ambiental', '🌿 Ambiental'], ['dano', '💥 Dano'], ['acesso', '🚪 Acesso'], ['outro', '• Outro']];
const OC_NOME = Object.fromEntries(OC_CAT);
const AT_DIAS_AVISO = 3;
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const diasEntre = (a, b) => { const u = x => Date.UTC(+x.slice(0, 4), +x.slice(5, 7) - 1, +x.slice(8, 10)); return /^\d{4}-\d{2}-\d{2}$/.test(a || '') && /^\d{4}-\d{2}-\d{2}$/.test(b || '') ? Math.round((u(b) - u(a)) / 864e5) : 0; };
const semanaDe = dia => new Date(+dia.slice(0, 4), +dia.slice(5, 7) - 1, +dia.slice(8, 10)).getDay();
const atAndamento = r => !!r && r.k === 'ativ' && !r.apagado && r.sit === 'andamento';
const atVelha = (r, dia = isoDia()) => atAndamento(r) && diasEntre(r.dia, dia) > AT_DIAS_AVISO;
const ocAberta = r => !!r && r.k === 'ocor' && !r.apagado && r.sit !== 'encerrada';
const atSobre = r => (r.tags || []).length ? `${r.tags.length === 1 ? 'equipamento' : r.tags.length + ' equipamentos'}: ${r.tags.slice(0, 6).join(', ')}${r.tags.length > 6 ? '…' : ''}${r.grupo && r.grupo.nome ? ' (grupo ' + r.grupo.nome + ')' : ''}`
  : r.sala || r.sala_det ? rotSala(r.sala, r.sala_det, r.sala_nome) : r.prep ? 'Preparação do site' : '';
const atRot = r => `${AT_NOME[r.tipo] || 'Atividade'}: ${r.txt || '(sem frase)'}`;
const QUEM_CONF = 'conferente';   // ciclo 22b (item 24): o conferente na lista de quem faz
const atQuem = r => (r.quem ? `quem faz: ${r.quem}` : '');
const atSit = r => (r.sit === 'concluida' ? `concluída${r.dia_fim && r.dia_fim !== r.dia ? ' em ' + diBr(r.dia_fim).slice(0, 5) : ''}${r.fim ? ' às ' + diHora(r.fim) : ''}` : r.sit === 'nao_feita' ? 'não feita' : r.sit === 'na' ? 'N/A'
  : `em andamento desde ${diBr(r.dia).slice(0, 5)}${r.ini ? ' ' + diHora(r.ini) : ''}`);
const ocLocal = r => [rotSala(r.sala, r.sala_det, r.sala_nome), r.tag ? `equipamento ${r.tag}` : ''].filter(Boolean).join(' · ');
// grupos: os salvos (registro "grupo") e os automáticos (prefixo da tag, como os botões do filtro da sala)
const gruposSalvos = () => diLista('grupo', g => (g.tags || []).length).sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
const gruposAuto = () => { const m = new Map(); for (const e of (S.seed && S.seed.equips) || []) { if (!e.tag) continue; const p = prefixo(e.tag); if (!m.has(p)) m.set(p, []); m.get(p).push(e.tag); }
  return [...m.entries()].filter(([, l]) => l.length > 1).sort().map(([p, l]) => ({ id: 'auto:' + p, nome: `${p} (automático)`, tags: [...new Set(l)].sort(), auto: 1 })); };
const grupoPorId = id => (String(id || '').startsWith('auto:') ? gruposAuto().find(g => g.id === id) : diReg()[id]) || null;
const gruposDaTag = tag => [...gruposSalvos(), ...gruposAuto()].filter(g => (g.tags || []).includes(tag));
const selGrupo = (id, val, rot, onch) => h('select', { id, onchange: onch }, h('option', { value: '' }, rot),
  gruposSalvos().length ? h('optgroup', { label: 'Grupos salvos' }, gruposSalvos().map(g => h('option', { value: g.id, selected: g.id === val }, `${g.nome} (${g.tags.length})`))) : null,
  h('optgroup', { label: 'Pelo prefixo da tag' }, gruposAuto().map(g => h('option', { value: g.id, selected: g.id === val }, `${g.nome} – ${g.tags.length}`))));
async function salvarGrupo(id, nome, tags) {
  const v = String(nome || '').trim(), l = [...new Set((tags || []).filter(Boolean))];
  if (!v) { toast('Dê um nome ao grupo'); return null; } if (!l.length) { toast('O grupo precisa de ao menos um equipamento'); return null; }
  const g = await setDiario('grupo', id || diId('grupo'), { nome: v, tags: l, apagado: 0 }, id ? 'grupo editado' : 'grupo novo', `${v} (${l.length})`);
  toast(`Grupo "${v}" salvo com ${l.length} equipamento(s)`); return g;
}
// editar um grupo salvo: nome, tirar e pôr equipamentos, apagar (a atividade antiga guardou a lista do momento: não muda)
function formGrupo(g, depois) {
  let tags = [...((g && g.tags) || [])]; const volta = depois || (() => modal(telaDiario()));
  const nome = h('input', { type: 'text', id: 'grNome', maxlength: 80, value: (g && g.nome) || '', placeholder: 'nome do grupo (ex.: Fornos da doca)' });
  const lista = h('div', { class: 'at-tags', id: 'grTags' }), add = h('input', { type: 'text', id: 'grAdd', list: 'dlTagsGr', placeholder: 'tag do equipamento', autocomplete: 'off', maxlength: 60 });
  const desenha = () => { lista.innerHTML = ''; for (const t of tags) lista.append(h('span', { class: 'chip on', 'data-grtag': t }, t, h('button', { type: 'button', class: 'mini', 'data-grtira': t, onclick: () => { tags = tags.filter(x => x !== t); desenha(); } }, '✕'))); };
  const por = () => { const t = tagOk(add.value); if (!t) { toast('Tag não encontrada'); return; } if (!tags.includes(t)) tags.push(t); add.value = ''; desenha(); };
  modal(h('div', { class: 'ficha', id: 'formGrupo', 'data-grupo': (g && g.id) || '' }, h('h2', {}, g ? `✎ Grupo: ${g.nome}` : '+ Grupo de equipamentos'),
    h('p', { class: 'sub' }, 'Um equipamento pode estar em mais de um grupo. Mudar o grupo não muda as atividades já registradas (elas guardaram a lista do momento).'),
    h('label', {}, 'Nome ', nome), lista, h('div', { class: 'di-form' }, add, h('button', { type: 'button', id: 'btnGrAdd', onclick: por }, '+ pôr')),
    h('datalist', { id: 'dlTagsGr' }, ((S.seed && S.seed.equips) || []).map(e => h('option', { value: e.tag }, e.nome || ''))),
    h('div', { class: 'acts' }, g ? h('button', { type: 'button', id: 'btnGrApagar', onclick: async () => { if (!confirm(`Apagar o grupo "${g.nome}"?`)) return; await setDiario('grupo', g.id, { apagado: 1 }, 'grupo apagado', g.nome); volta(); } }, '🗑 Apagar') : null,
      h('button', { type: 'button', id: 'btnGrVoltar', onclick: volta }, 'Voltar'),
      h('button', { type: 'button', class: 'primary', id: 'btnGrSalvar', onclick: async () => { if (await salvarGrupo(g && g.id, nome.value, tags)) volta(); } }, 'Salvar grupo'))));
  desenha();
}
// fotos de um registro do Diário (atividade: fase "ini" / "fim"; ocorrência: sem fase)
async function fotosDo(id, fase) { return (await DB.all('fotos')).filter(f => f.diario === id && !f.desc && (!fase || (f.fase || 'ini') === fase)); }
// ciclo 22b (item 17): sem limite de fotos por registro (atividade de vários dias: as fotos vão sendo juntadas; cada uma leva a data dela)
function blocoFotos(id, fase, _max, rot) {
  const max = Infinity, box = h('span', { class: 'prep-th', 'data-fotosde': `${id}:${fase || ''}` }), cont = h('span', {}, '');
  const desenha = async () => { const fs = await fotosDo(id, fase); box.innerHTML = ''; cont.textContent = ` ${fs.length} foto(s)`;
    for (const f of fs) { const im = h('img', { alt: f.id }); urlFoto(f.id).then(u => { if (u) im.src = u; }); box.append(h('figure', { 'data-foto': f.id }, im, btnApagar(f.id, desenha))); } };
  const pega = async (fl, gx) => { const ja = (await fotosDo(id, fase)).length; for (const f1 of fl.slice(0, Math.max(0, max - ja))) await addFoto(f1, null, 'DIARIO', { diario: id, ...(fase ? { fase } : {}), ...(gx || {}) }); if (fl.length > max - ja) toast(`Até ${max} foto(s)`); desenha(); };
  const inId = fase === 'fim' ? 'inFotoAtFim' : fase === 'ini' ? 'inFotoAtIni' : 'inFotoOc';
  const inp = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, id: inId, onchange: async ev => { const fl = [...ev.target.files]; ev.target.value = ''; await pega(fl); } });
  const labG = c20('galeria') ? btnGaleria(`${inId}Gal`, async (f1, gx) => pega([f1], gx)) : null;
  desenha();
  return { el: h('div', { class: 'fotos' }, h('b', {}, rot), cont, box, h('label', { class: 'btn' }, c20('galeria') ? '📷 Câmera' : '📷 Foto', inp), labG), desenha };
}
const salasDl = () => h('datalist', { id: 'dlSalas' }, todasSalas().filter(s => s.tipo !== 'bloco' && s.tipo !== 'marca' && s.codigo && s.codigo !== '?').slice(0, 400).map(s => h('option', { value: s.codigo }, s.nome || '')));
const tagsDl = () => h('datalist', { id: 'dlTags' }, ((S.seed && S.seed.equips) || []).map(e => h('option', { value: e.tag }, e.nome || '')));
const tagsDl2 = () => h('datalist', { id: 'dlTags' }, [...((S.seed && S.seed.equips) || []), ...eqsL117()].map(e => h('option', { value: e.tag }, `${e.nome || ''}${e.etapas ? ' (Lote 117)' : ''}`)));   // ciclo 22l: na Atividade, também os do Lote 117
const tagOk = v => { const e = ((S.seed && S.seed.equips) || []).find(x => x.tag.toLowerCase() === String(v || '').trim().toLowerCase()); return e ? e.tag : ''; };
// Atividade: abrir (em andamento), registrar já concluída, editar. opt.dia: lançar com hora passada; opt.prep: item da Preparação do site; opt.pre: campos iniciais
function formAtividade(r, opt = {}) {
  const novo = !r, id = r ? r.id : (opt.id || diId('ativ')), dia = r ? r.dia : (opt.dia || isoDia()), outroDia = dia !== isoDia(), volta = opt.depois || (() => modal(telaDiario()));
  const pre = r || opt.pre || {}; let tags = [...(pre.tags || [])], grupo = pre.grupo || null;
  const tipo = h('select', { id: 'atTipo' }, AT_TIPOS.map(([v, t]) => h('option', { value: v, selected: v === (pre.tipo || 'outro') }, t)));
  const txt = h('textarea', { id: 'atTxt', rows: 2, maxlength: 400, placeholder: `uma frase: o que está sendo feito – ${DITAR}` }, pre.txt || '');
  const modo0 = tags.length ? 'eq' : pre.sala ? 'sala' : 'nada';
  let form = null;
  const mostra = () => { const m = ((form && form.querySelector('input[name=atSobre]:checked')) || {}).value || 'nada'; boxEq.hidden = m !== 'eq'; boxSala.hidden = m !== 'sala'; };
  const rad = (v, rot) => h('label', { class: 'chk' }, h('input', { type: 'radio', name: 'atSobre', value: v, id: 'atSobre_' + v, checked: modo0 === v, onchange: () => mostra() }), ' ' + rot);
  const boxEq = h('div', { id: 'atBoxEq' }), boxSala = h('div', { id: 'atBoxSala' });
  const lista = h('div', { class: 'at-tags', id: 'atTags' }), addT = h('input', { type: 'text', id: 'atTagAdd', list: 'dlTags', placeholder: 'tag do equipamento', autocomplete: 'off', maxlength: 60 });
  const gNome = h('input', { type: 'text', id: 'atGrupoNome', maxlength: 80, placeholder: 'nome do grupo novo', hidden: true });
  const desenhaT = () => { lista.innerHTML = ''; for (const t of tags) lista.append(h('span', { class: 'chip on', 'data-attag': t }, t, h('button', { type: 'button', class: 'mini', 'data-attira': t, onclick: () => { tags = tags.filter(x => x !== t); desenhaT(); } }, '✕')));
    if (!tags.length) lista.append(h('small', { class: 'sub' }, 'nenhum equipamento escolhido')); };
  // ciclo 22l (item E): equipamento do Lote 117 → a atividade é da frente L117; não se mistura com equipamento da MD (cada frente vai a um relatório)
  const misto = l => l.some(eqL117) && l.some(t => !eqL117(t)), avisaMisto = () => toast('Equipamento do Lote 117 e da MD não vão na mesma atividade: abra duas');
  const poeL117 = () => { if (tags.some(eqL117) && frenteAt !== 'L117') frAt.querySelector('[data-atfrente="L117"]').click(); };
  const porT = () => { const e1 = eqL117(addT.value), t = e1 ? e1.tag : tagOk(addT.value); if (!t) { toast('Tag não encontrada'); return; } if (misto([...tags, t])) { avisaMisto(); return; } if (!tags.includes(t)) tags.push(t); addT.value = ''; desenhaT(); poeL117(); };
  const sg = selGrupo('atGrupo', '', '+ equipamentos de um grupo…', ev => { const g = grupoPorId(ev.target.value); ev.target.value = ''; if (!g) return; if (misto([...tags, ...g.tags])) { avisaMisto(); return; } tags = [...new Set([...tags, ...g.tags])]; grupo = { id: g.id, nome: g.nome }; desenhaT(); toast(`${g.tags.length} equipamento(s) do grupo ${g.nome}`); });
  boxEq.append(lista, h('div', { class: 'di-form' }, addT, h('button', { type: 'button', id: 'btnAtTagAdd', onclick: porT }, '+ pôr'), sg),
    h('div', { class: 'di-form' }, h('button', { type: 'button', id: 'atSalvarGrupo', onclick: async () => { if (gNome.hidden) { gNome.hidden = false; gNome.focus(); return; } const g = await salvarGrupo('', gNome.value, tags); if (g) { grupo = { id: g.id, nome: g.nome }; gNome.hidden = true; gNome.value = ''; } } }, '💾 Salvar como grupo'), gNome));
  const lc = campoLocal('atSala', pre.sala || '', pre.sala_det || ''); boxSala.append(lc.el); const sala = lc.inp;
  // ciclo 22b (item 24): quem faz = várias pessoas (cadastro, equipe da casa e o próprio conferente) + texto livre; guarda os ids e os nomes do momento
  const cad = diLista('pessoa', p => !p.inativa && String(p.nome || '').trim()), conf = S.meta.conferente || 'Conferente';
  const nomeQ = id => (id === QUEM_CONF ? conf : (pesDe(id) || {}).nome || ((pre.quem_nomes || [])[(pre.quem_pessoas || []).indexOf(id)]) || '');
  let quemIds = [...new Set((pre.quem_pessoas && pre.quem_pessoas.length ? pre.quem_pessoas : pre.quem_pessoa ? [pre.quem_pessoa] : []).filter(Boolean))];
  const quemLista = h('div', { class: 'at-tags', id: 'atQuemLista' });
  const desenhaQ = () => { quemLista.innerHTML = ''; for (const q of quemIds) quemLista.append(h('span', { class: 'chip on', 'data-atquem': q }, nomeQ(q) + (q === QUEM_CONF ? ' (conferente)' : ''), h('button', { type: 'button', class: 'mini', 'data-atquemtira': q, onclick: () => { quemIds = quemIds.filter(x => x !== q); desenhaQ(); } }, '✕'))); };
  const optP = p => h('option', { value: p.id }, `${p.nome}${p.empresa ? ' · ' + p.empresa : ''}`);
  const quemP = h('select', { id: 'atQuemPessoa', onchange: ev => { const v = ev.target.value; ev.target.value = ''; if (v && !quemIds.includes(v)) { quemIds.push(v); desenhaQ(); } } }, h('option', { value: '' }, '+ pessoa (cadastro, casa, conferente)'),
    h('option', { value: QUEM_CONF }, `${conf} (conferente)`), cad.some(p => p.casa) ? h('optgroup', { label: 'Equipe da casa' }, cad.filter(p => p.casa).map(optP)) : null, h('optgroup', { label: 'Cadastro' }, cad.filter(p => !p.casa).map(optP)));
  const livre0 = pre.quem_pessoas && pre.quem_pessoas.length ? (pre.quem_livre || '') : pre.quem_pessoa ? '' : (pre.quem || '');
  const quem = h('input', { type: 'text', id: 'atQuem', maxlength: 120, placeholder: 'e/ou texto livre (ex.: equipe da transportadora)', value: livre0 });
  const ini = h('input', { type: 'time', id: 'atIni', value: r && r.ini ? diHora(r.ini) : (outroDia ? '' : diHora(Date.now())) });
  const fimH = h('input', { type: 'time', id: 'atFimJa', value: '' });
  const concPrep = h('input', { type: 'checkbox', id: 'atConcluiPrep', checked: !!pre.conclui_preparado });
  const l117 = pre.frente === 'L117', interno = h('input', { type: 'checkbox', id: 'atInterno', checked: !!pre.interno || l117, disabled: l117 });   // ciclo 22f: frente L117 = fora do RDA da MD
  // ciclo 22g (item 5a): a frente aparece e troca na atividade (L02 / L117 / SITE); o "interno" segue a regra do 22f: L117 = interno, marcado e travado;
  // sair do L117 desmarca. Atividade antiga sem frente continua sem frente até alguém escolher.
  let frenteAt = pre.frente || '';
  const intRot = h('span', {}, l117 ? ' Lote 117 – não vai ao RDA da MD' : ' Interno – não vai ao RDA da MD');
  const frAt = h('div', { class: 'di-seg', id: 'atFrente' }, FRENTES.map(([v, t]) => h('button', { type: 'button', class: 'chip' + (v === frenteAt ? ' on' : ''), 'data-atfrente': v, 'aria-pressed': String(v === frenteAt),
    onclick: () => { const era = frenteAt; frenteAt = v; for (const b of frAt.children) { const on = b.dataset.atfrente === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
      if (v === 'L117') { interno.checked = true; interno.disabled = true; } else { interno.disabled = false; if (era === 'L117') interno.checked = false; }
      intRot.textContent = v === 'L117' ? ' Lote 117 – não vai ao RDA da MD' : ' Interno – não vai ao RDA da MD'; } }, t)));
  const sem = new Set(), semBox = h('div', { class: 'di-seg', id: 'atSemana', hidden: true }, SEMANA.map((d, k) => h('button', { type: 'button', class: 'chip', 'data-atsem': k, 'aria-pressed': 'false',
    onclick: ev => { if (sem.has(k)) sem.delete(k); else sem.add(k); ev.target.classList.toggle('on', sem.has(k)); ev.target.setAttribute('aria-pressed', String(sem.has(k))); } }, d)));
  const rec = h('input', { type: 'checkbox', id: 'atRec', onchange: () => { semBox.hidden = !rec.checked; } });
  const fIni = blocoFotos(id, 'ini', 0, novo ? 'Fotos do início (opcionais)' : 'Fotos do início e do acompanhamento (opcionais, sem limite)');
  const valores = () => { const m = (form.querySelector('input[name=atSobre]:checked') || {}).value || 'nada', l = lc.valor(), nomes = quemIds.map(nomeQ), livre = quem.value.trim();
    return { tipo: tipo.value, txt: txt.value.trim(), tags: m === 'eq' ? [...tags] : [], grupo: m === 'eq' && grupo && tags.length ? grupo : null, sala: m === 'sala' ? l.sala : '', sala_det: m === 'sala' ? l.sala_det : '', sala_nome: m === 'sala' ? l.sala_nome : '',
      quem_pessoa: quemIds.find(x => x !== QUEM_CONF) || '', quem_pessoas: [...quemIds], quem_nomes: nomes, quem_livre: livre, quem: [...nomes, livre].filter(Boolean).join(', '),
      ...(pre.plano ? { plano: pre.plano, txt_plano: pre.txt_plano || '' } : {}), ...(frenteAt ? { frente: frenteAt } : {}),
      conclui_preparado: concPrep.checked ? 1 : 0, interno: interno.checked ? 1 : 0, ...(opt.prep || pre.prep ? { prep: opt.prep || pre.prep } : {}) }; };
  const confere = v => { if (!v.txt) { toast('Escreva a frase da atividade'); txt.focus(); return false; } if (outroDia && !ini.value) { toast('Informe a hora do início'); ini.focus(); return false; }
    if ((form.querySelector('input[name=atSobre]:checked') || {}).value === 'eq' && !v.tags.length) { toast('Escolha ao menos um equipamento (ou "nada")'); return false; }
    if (v.tags.some(eqL117) && v.frente !== 'L117') { toast('Equipamento do Lote 117: a frente é Lote 117'); poeL117(); return false; } return true; };
  const salvar = async jaConcluida => {
    // ciclo 22b (item 19c): o "quem faz" de texto livre recebeu a continuação da descrição ditada? (01/12) – pergunta e junta à frase
    if (quem.value.trim().length > 60 && confirm(`O "quem faz" parece a continuação da descrição:\n"${quem.value.trim().slice(0, 120)}"\n\nOK = juntar à frase "O que é"\nCancelar = deixar como "quem faz"`)) { txt.value = `${txt.value.trim()} ${quem.value.trim()}`.trim(); quem.value = ''; }
    const v = valores(); if (!confere(v)) return;
    if (rec.checked && novo) { if (!sem.size) { toast('Escolha os dias da semana'); return; }
      await setDiario('ativmod', diId('ativmod'), { ...v, sem: [...sem].sort(), ativo: 1, dia }, 'atividade recorrente', v.txt);
      for (const f of await fotosDo(id)) await apagarFoto(f.id); toast(`Atividade recorrente: ${[...sem].sort().map(k => SEMANA[k]).join(', ')}`); volta(); return; }
    // ciclo 22b (item 23b): hora não mexida = a mesma (diTsDia arredonda para o minuto e o ✎ sem mudança virava alteração do dia passado)
    const tIni = r && r.ini && ini.value === diHora(r.ini) ? r.ini : diTsDia(ini.value, dia) || (r ? r.ini : Date.now());
    if (jaConcluida) { const tFim = diTsDia(fimH.value, dia) || tIni; if (tFim < tIni) { toast('O fim é antes do início'); return; }
      if ((v.tipo === 'mover' || c22('etapa')) && v.tags.length) { await setDiario('ativ', id, { ...v, ini: tIni, sit: 'andamento', apagado: 0, dia }, 'atividade', v.txt); formConcluir(diReg()[id], { depois: volta, fim: fimH.value || diHora(tIni), dia }); return; }
      await setDiario('ativ', id, { ...v, ini: tIni, fim: tFim, dia_fim: dia, sit: 'concluida', apagado: 0, dia }, 'atividade concluída', v.txt); await aoConcluir(diReg()[id]);
    } else await setDiario('ativ', id, { ...v, ini: tIni, ...(r ? {} : { sit: 'andamento' }), apagado: 0, dia }, novo ? 'atividade aberta' : 'atividade editada', v.txt);
    toast(jaConcluida ? 'Atividade registrada (concluída)' : novo ? `Atividade aberta às ${diHora(tIni)} – fica em andamento até concluir` : 'Atividade alterada'); volta(); };
  form = h('form', { class: 'ficha', id: 'formAtiv', 'data-dia': dia, 'data-atid': id, onsubmit: async ev => { ev.preventDefault(); await salvar(false); } },
    h('h2', {}, `🛠 ${novo ? 'Atividade' : 'Atividade – editar'}${outroDia ? ' · ' + diBr(dia) : ''}`),
    h('div', { class: 'grid' }, h('label', {}, 'Tipo ', tipo), h('label', {}, outroDia ? `Início (${diBr(dia)})` : 'Início', ini), h('label', { class: 'full' }, 'O que é', txt)),
    h('fieldset', { class: 'at-sobre' }, h('legend', {}, 'Sobre'), rad('eq', 'equipamentos'), rad('sala', '1 sala / área externa'), rad('nada', 'nada'), boxEq, boxSala),
    h('div', { class: 'at-quem' }, h('b', {}, 'Quem faz'), quemLista, h('div', { class: 'grid' }, h('label', {}, ' ', quemP), h('label', {}, ' ', quem))),
    fIni.el,
    c22('etapa') ? null : h('label', { class: 'chk full' }, concPrep, ' conclui "Preparado" (ao concluir, marca a etapa 2 nos volumes dos equipamentos)'),   // ciclo 22d: a etapa é escolhida ao concluir
    h('div', { class: 'full at-frente' }, h('b', {}, 'Frente '), frAt), h('label', { class: 'chk full' }, interno, intRot),
    novo && !opt.prep ? h('label', { class: 'chk full' }, rec, ' recorrente (modelo para os dias da semana; guarda a equipe do "quem faz")') : null, semBox,
    salasDl(), tagsDl2(),
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnAtCancelar', onclick: async () => { if (novo) for (const f of await fotosDo(id)) await apagarFoto(f.id); volta(); } }, 'Cancelar'),
      novo ? h('span', { class: 'at-ja' }, h('label', {}, 'fim ', fimH), h('button', { type: 'button', id: 'btnAtConcluida', onclick: () => salvar(true) }, '✔ Já concluída')) : null,
      h('button', { type: 'submit', class: 'primary', id: 'btnAtSalvar' }, novo ? '▶ Abrir (em andamento)' : 'Salvar')));
  modal(form); desenhaT(); desenhaQ(); mostra();
}
// ao concluir: "conclui Preparado" marca a etapa 2; o item da Preparação do site fica feito ("mover" já atualizou o onde está)
async function aoConcluir(r) {
  if (!r || r.sit !== 'concluida') return;
  if (r.conclui_preparado && !r.conclui_etapa) { let n = 0; for (const t of r.tags || []) for (const it of ativos(itensDoEquip(t))) { const c = [...est(it.id).c]; if (!c[1]) { c[1] = 1; await setEstado(it.id, { c }, ETAPAS[1], 1); n++; } }
    if (n) toast(`${n} volume(s) marcado(s) "Preparado"`); }
  if (r.prep) { const b = prepItens().find(x => x.id === r.prep); if (b && !(S.meta.prep[b.id] || {}).feito) await setPrep(b, { feito: 1, data: r.dia_fim || isoDia(), reg: isoDia(), ativ: r.id }, 'feito', 1); }
}
// concluir (fim, foto do fim, destino de cada equipamento se "mover") ou marcar "não feita"
function formConcluir(r, opt = {}) {
  const volta = opt.depois || (() => modal(telaDiario())), dia = opt.dia || (r.dia > isoDia() ? r.dia : isoDia()), outroDia = dia !== isoDia();
  // ciclo 22h (D): atividade de dia anterior concluída hoje sem ninguém dela no site hoje (ex.: o chaveiro de 14/12 concluído em 15/12) – pergunta
  // em que dia ela terminou; padrão: o último dia com presença de alguém dela. "Dela" = quem faz (pessoas) e as presenças da planejada. Sem ninguém
  // ligado, não pergunta (como antes).
  const pesAt = [...new Set([...(r.quem_pessoas || []), r.quem_pessoa, ...(r.plano ? diLista('pres', p => p.plano === r.plano && !p.anulado).map(p => p.pessoa) : [])].filter(Boolean))];
  const presDe = d => diLista('pres', p => p.dia === d && pesAt.includes(p.pessoa) && !p.anulado);
  const perg = !opt.dia && (r.dia || dia) < dia && pesAt.length > 0 && !presDe(dia).length;
  const diasP = perg ? [...new Set(diLista('pres', p => pesAt.includes(p.pessoa) && !p.anulado && (p.dia || '') >= (r.dia || '') && (p.dia || '') < dia).map(p => p.dia))].sort().reverse() : [];
  const ultSai = d => presDe(d).map(p => p.sai || '').filter(x => /^\d{2}:\d{2}$/.test(x)).sort().pop() || '';
  const selDia = perg ? h('select', { id: 'atDiaFim' }, ...(diasP.length ? diasP : [r.dia]).map((d, k) => h('option', { value: d }, `${diBr(d)}${k === 0 && diasP.length ? ' – último dia com presença' : ''}`)),
    h('option', { value: dia }, `hoje (${diBr(dia)})`)) : null;
  const dF = () => (selDia ? selDia.value : dia);
  const fim = h('input', { type: 'time', id: 'atFimHora', value: opt.fim || (perg ? ultSai(dF()) : outroDia ? '' : diHora(Date.now())) });
  const rotFim = h('span', {}, perg ? (dF() === isoDia() ? 'Fim' : `Fim (${diBr(dF())})`) : outroDia ? `Fim (${diBr(dia)})` : 'Fim');
  if (selDia) selDia.addEventListener('change', () => { fim.value = dF() === isoDia() ? diHora(Date.now()) : ultSai(dF()); rotFim.textContent = dF() === isoDia() ? 'Fim' : `Fim (${diBr(dF())})`; });
  const fFim = blocoFotos(r.id, 'fim', 0, 'Fotos do fim (opcionais)');
  const mover = r.tipo === 'mover' && (r.tags || []).length;
  const dest = mover ? r.tags.map(t => h('input', { type: 'text', list: 'dlSalas', 'data-atdest': t, maxlength: 80, placeholder: 'destino (sala ou local)', autocomplete: 'off', value: ((r.destinos || {})[t]) || '' })) : [];
  const nao = h('input', { type: 'text', id: 'atNaoMotivo', maxlength: 200, placeholder: 'por quê? (opcional)' });
  // ciclo 22b (item 12): ao concluir, confirmar ou reescrever "o que foi feito de fato" – o relatório descreve o que o fiscal viu, não o que se
  // pretendia; a frase do plano não conclui sem um toque de confirmação
  const feito = h('textarea', { id: 'atFeitoTxt', rows: 2, maxlength: 400, placeholder: `o que foi feito de fato – ${DITAR}` }, r.txt || '');
  const doPlano = !!(r.plano && r.txt_plano), confFeito = h('input', { type: 'checkbox', id: 'atFeitoConf' });
  const bEt = c22('etapa') && (r.tags || []).length ? blocoConcluiEtapa(r) : null;   // ciclo 22d (item 5)
  const conclui = async () => {
    const dia_ = dF(); if (dia_ !== isoDia() && !fim.value) { toast('Informe a hora do fim'); fim.focus(); return; }
    const fd = feito.value.trim(); if (!fd) { toast('Escreva o que foi feito de fato'); feito.focus(); return; }
    if (doPlano && fd === r.txt_plano.trim() && !confFeito.checked) { toast('Confirme (☑) que foi feito o que estava planejado, ou reescreva o que foi feito de fato'); feito.focus(); return; }
    const tFim = diTsDia(fim.value, dia_) || Date.now(); if (dia_ === r.dia && r.ini && tFim < r.ini) { toast('O fim é antes do início'); return; }
    const ds = {}; for (const i of dest) { if (!i.value.trim()) { toast(`Informe o destino de ${i.dataset.atdest}`); i.focus(); return; } ds[i.dataset.atdest] = i.value.trim(); }
    // ciclo 22g (item 1): atividade de vários dias – o "o que foi feito de fato" vai para o registro do dia da conclusão; o txt da atividade não muda
    const varios = (r.dia || dia_) < dia_ || lancsDe(r.id, dia_).length || diLista('ativd', x => x.ativ === r.id && !x.apagado).length;
    if (varios && fd !== (r.txt || '').trim()) await addLanc(r, dia_, { txt: fd, concl: 1, ...(fim.value ? { hora: fim.value } : {}) });
    await setDiario('ativ', r.id, { sit: 'concluida', fim: tFim, dia_fim: dia_, ...(varios ? {} : { txt: fd }), feito_conf: 1, ...(mover ? { destinos: ds } : {}) }, 'atividade concluída', fd);
    if (mover) for (const [t, v] of Object.entries(ds)) { const s = todasSalas().find(x => x.codigo === v || x.id === v), onde = s ? s.id : v;
      if (eqL117(t)) await setL117(t, { sala: v, sala_det: '' }, 'onde está (L117)', v);   // ciclo 22l
      for (const it of ativos(itensDoEquip(t))) if (est(it.id).onde !== onde) await setEstado(it.id, { onde }, 'onde', `${s ? rotuloSala(s) : v} (atividade mover)`); }
    const et = bEt ? await bEt.aplicar(diReg()[r.id], tFim) : null;
    await aoConcluir(diReg()[r.id]); toast((mover ? `Concluída – "onde está" atualizado (${Object.keys(ds).length} equipamento(s))` : 'Atividade concluída') + (et ? ` · ${nomeK(et.k)}: ${et.ids.length} unidade(s)${et.nJunto ? ` (${juntoTxt(et.nJunto)})` : ''}` : '')); volta(); };
  modal(h('div', { class: 'ficha', id: 'formConcluir', 'data-atid': r.id, 'data-dia': dia }, h('h2', {}, `✔ Concluir · ${atRot(r)}`),
    h('p', { class: 'sub' }, [atSobre(r), atQuem(r), atSit(r)].filter(Boolean).join(' · ')),
    perg ? h('div', { class: 'aviso-dia', id: 'atDiaFimBloco' }, h('p', {}, 'Ninguém desta atividade esteve no site hoje. Em que dia ela terminou?'), h('label', {}, 'Terminou em ', selDia)) : null,
    h('label', { class: 'full' }, doPlano ? 'O que foi feito de fato (a frase do plano é só o ponto de partida)' : 'O que foi feito de fato', feito),
    doPlano ? h('label', { class: 'chk full', id: 'atFeitoConfL' }, confFeito, ` confirmo: foi feito o que estava planejado ("${r.txt_plano}")`) : null,
    h('label', {}, rotFim, ' ', fim), fFim.el,
    bEt ? bEt.el : null,
    mover ? h('div', { id: 'atDestinos' }, h('b', {}, 'Destino de cada equipamento (atualiza o "onde está" dos volumes)'), r.tags.map((t, k) => h('div', { class: 'di-l', 'data-atdestl': t }, h('b', {}, t), dest[k]))) : null,
    salasDl(),
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnAtConcVoltar', onclick: volta }, 'Voltar'),
      h('span', { class: 'at-ja' }, nao, h('button', { type: 'button', id: 'btnAtNaoFeita', onclick: async () => { await setDiario('ativ', r.id, { sit: 'nao_feita', fim: diTsDia(fim.value, dF()) || Date.now(), dia_fim: dF(), motivo: nao.value.trim() }, 'atividade não feita', r.txt); toast('Marcada como não feita'); volta(); } }, 'não feita')),
      h('button', { type: 'button', class: 'primary', id: 'btnAtConcluir', onclick: conclui }, '✔ Concluir'))));
}
// recorrente: no dia, feito / não feito / N/A (um registro por modelo e dia; não feito não é erro; tocar de novo desfaz)
const equipeDe = m => [...new Set((m.quem_pessoas && m.quem_pessoas.length ? m.quem_pessoas : m.quem_pessoa ? [m.quem_pessoa] : []).filter(x => x && x !== QUEM_CONF && pesDe(x)))];
// ciclo 22l (item F): "feito" numa recorrente com equipe lança junto a presença de cada um; a tela pede só as horas
function formRecFeito(m, dia, re) {
  const h0 = dia === isoDia() ? diHora(Date.now()) : '', ent = h('input', { type: 'time', id: 'rfEnt', value: h0 }), sai = h('input', { type: 'time', id: 'rfSai', value: h0 });
  const L = equipeDe(m).map(id => ({ p: pesDe(id), ck: h('input', { type: 'checkbox', checked: true, 'data-rfpes': id }) }));
  const ok = async ev => {
    if (!ent.value || !sai.value) { toast('Informe a entrada e a saída'); return; } if (sai.value < ent.value) { toast('A saída é antes da entrada'); sai.focus(); return; }
    const V = L.filter(x => x.ck.checked).map(x => x.p); if (!V.length) { toast('Marque quem veio'); return; } if (!okDepoisDoSai(sai.value, dia, V.map(p => p.nome).join(', '))) return;
    ev.target.disabled = true; const novas = [];
    for (const p of V) { const ja = diReg()[`pres-${dia}-${p.id}`]; if (ja && !ja.apagado) { if (!String(ja.sai || '').trim()) await setDiario('pres', ja.id, { sai: sai.value }, 'sai', `${sai.value} (recorrente feita)`); continue; }   // quem já estava na presença fica com a entrada dele
      const r = await lancarPres(p, dia, ent.value); await setDiario('pres', r.id, { sai: sai.value, rec: m.id }, 'sai', `${sai.value} (recorrente feita)`); novas.push(r.id); }
    S._presNova = null; await marcarRecorrente(m, dia, 'concluida', { ini: diTsDia(ent.value, dia), fim: diTsDia(sai.value, dia), quem_pessoas: V.map(p => p.id), quem_pessoa: V[0].id, quem_nomes: V.map(p => p.nome), quem: [...V.map(p => p.nome), m.quem_livre].filter(Boolean).join(', '), pres_rec: novas });
    toast(`✔ feito: ${V.map(p => p.nome).join(', ')} · ${ent.value}–${sai.value}`); re();
  };
  modal(h('div', { class: 'ficha', id: 'recFeito', 'data-mod': m.id }, h('h2', {}, `✔ Feito · ${m.txt || ''}`), h('p', { class: 'sub' }, 'Lança a atividade e a presença da equipe. Desmarque quem não veio.'),
    h('div', { class: 'di-form' }, h('label', {}, 'Entrada ', ent), h('label', {}, 'Saída ', sai)), h('div', { class: 'di-lista' }, L.map(x => h('label', { class: 'chk full' }, x.ck, ` ${x.p.nome}`, h('small', { class: 'sub' }, x.p.empresa ? ` · ${x.p.empresa}` : '')))),
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnRfVoltar', onclick: () => re() }, 'Voltar'), h('button', { type: 'button', class: 'primary', id: 'btnRfOk', onclick: ok }, '✔ Feito'))));
}
async function marcarRecorrente(m, dia, sit, com) {
  const id = `ativ-rec-${m.id}-${dia}`, at = diReg()[id], t = dia === isoDia() ? Date.now() : diTsDia('12:00', dia);
  const presRec = at && !at.apagado && at.sit === 'concluida' && !com ? (at.pres_rec || []).map(i => diReg()[i]).filter(r => r && !r.apagado) : [];
  if (presRec.length && confirm(`Tirar também a presença de ${presRec.map(r => r.nome).join(', ')}?\n\nEla foi lançada junto com esta recorrente.`)) for (const r of presRec) await setDiario('pres', r.id, { apagado: 1 }, 'saiu da lista do dia', `${nomePres(r)} (recorrente desfeita)`);
  if (!com && at && !at.apagado && at.sit === sit) { await setDiario('ativ', id, { apagado: 1 }, 'recorrente desfeito', m.txt); return; }
  await setDiario('ativ', id, { tipo: m.tipo, txt: m.txt, tags: [...(m.tags || [])], grupo: m.grupo || null, sala: m.sala || '', quem: m.quem || '', quem_pessoa: m.quem_pessoa || '', interno: m.interno ? 1 : 0, ...(m.frente ? { frente: m.frente } : {}), rec: m.id,
    dia, ini: t, fim: t, dia_fim: dia, sit, apagado: 0, ...(equipeDe(m).length ? { quem_pessoas: m.quem_pessoas || [], quem_nomes: m.quem_nomes || [], pres_rec: [] } : {}), ...(com || {}) }, `recorrente: ${sit}`, m.txt);
}
const modelosDoDia = dia => diLista('ativmod', m => m.ativo !== 0 && (m.sem || []).includes(semanaDe(dia)) && (m.dia || '') <= dia);
function linhaAtiv(r, re, dia = isoDia()) {
  const velha = atVelha(r, dia), n = diasEntre(r.dia, dia);
  return h('div', { class: 'di-l di-ativ' + (velha ? ' velha' : '') + (r.sit === 'concluida' ? ' res' : ''), 'data-atid': r.id, 'data-atsit': r.sit },
    h('div', { class: 'di-txt' }, h('b', {}, `🛠 ${atRot(r)}`), h('small', {}, [atSit(r), atSobre(r), atQuem(r)].filter(Boolean).join(' · ')),
      velha ? h('small', { class: 'di-velha', 'data-atvelha': r.id }, `⚠ em andamento há ${n} dias (mais de ${AT_DIAS_AVISO})`) : null,
      r.interno ? h('small', { class: 'di-interno' }, '🔒 interno') : null),
    h('div', { class: 'di-ac' }, atAndamento(r) ? h('button', { type: 'button', class: 'mini primary', 'data-atconcluir': r.id, onclick: () => formConcluir(r, { depois: re }) }, '✔ Concluir') : null,
      atAndamento(r) ? h('button', { type: 'button', class: 'mini', 'data-rdabrir': r.id, title: 'O que foi feito hoje (texto, fotos, volumes) – sem concluir', onclick: () => formRegistroDia(r, dia, { depois: re }) }, `📝 Registro do dia${lancsDe(r.id, dia).length ? ` (${lancsDe(r.id, dia).length})` : ''}`) : null,
      btnEquipeSaiu(r, dia, re), h('button', { type: 'button', class: 'mini', 'data-atedit': r.id, onclick: () => formAtividade(r, { depois: re }) }, '✎')));
}
function linhaOcor(r, re, dia = isoDia()) {
  return h('div', { class: 'di-l di-ocor' + (ocAberta(r) ? ' pend' : ' res'), 'data-ocid': r.id, 'data-ocsit': ocAberta(r) ? 'aberta' : 'encerrada' },
    h('div', { class: 'di-txt' }, h('b', {}, `${OC_NOME[r.cat] || '• Ocorrência'} · ${diHora(r.visto || r.ts)}${r.dia !== dia ? ' de ' + diBr(r.dia).slice(0, 5) : ''}`), h('span', {}, r.txt || '(sem texto)'),
      h('small', {}, [ocLocal(r), ocAberta(r) ? (r.dia < dia ? `aberta desde ${diBr(r.dia).slice(0, 5)}` : 'aberta') : `encerrada${r.enc_dia ? ' em ' + diBr(r.enc_dia).slice(0, 5) : ''}: ${r.enc_txt || ''}`,
        r.nota_gestor ? 'nota ao gestor (OC-nn)' : '', r.interno ? '🔒 interno' : ''].filter(Boolean).join(' · '))),
    h('div', { class: 'di-ac' }, ocAberta(r) ? h('button', { type: 'button', class: 'mini primary', 'data-ocencerrar': r.id, onclick: () => formEncerrar(r, { depois: re }) }, 'Encerrar') : null,
      h('button', { type: 'button', class: 'mini', 'data-ocedit': r.id, onclick: () => formOcorrencia(r, { depois: re }) }, '✎')));
}
// Ocorrência: descrever, sem recomendar
function formOcorrencia(r, opt = {}) {
  const novo = !r, id = r ? r.id : diId('ocor'), dia = r ? r.dia : (opt.dia || isoDia()), outroDia = dia !== isoDia(), volta = opt.depois || (() => modal(telaDiario()));
  const cat = h('select', { id: 'ocCat' }, OC_CAT.map(([v, t]) => h('option', { value: v, selected: v === ((r && r.cat) || opt.cat || 'outro') }, t)));
  const hora = h('input', { type: 'time', id: 'ocHora', value: r ? diHora(r.visto || r.ts) : (outroDia ? '' : diHora(Date.now())) });
  const lc = campoLocal('ocSala', (r && r.sala) || '', (r && r.sala_det) || ''), sala = lc.inp;
  const tag = h('input', { type: 'text', id: 'ocTag', list: 'dlTags', maxlength: 60, placeholder: 'equipamento (opcional)', autocomplete: 'off', value: (r && r.tag) || '' });
  const txt = h('textarea', { id: 'ocTxt', rows: 3, maxlength: 800, placeholder: `descreva o que foi visto, sem recomendar – ${DITAR}` }, (r && r.txt) || '');
  const nota = h('input', { type: 'checkbox', id: 'ocNota', checked: !!(r && r.nota_gestor) }), interno = h('input', { type: 'checkbox', id: 'ocInterno', checked: !!(r && r.interno) });
  const fts = blocoFotos(id, '', 0, 'Fotos (opcionais)');
  modal(h('form', { class: 'ficha', id: 'formOcor', 'data-dia': dia, 'data-ocid': id, onsubmit: async ev => { ev.preventDefault();
    if (!txt.value.trim()) { toast('Descreva o que foi visto'); txt.focus(); return; } if (!sala.value.trim()) { toast('Informe onde (a sala)'); sala.focus(); return; }
    if (outroDia && !hora.value) { toast('Informe a hora em que foi visto'); hora.focus(); return; }
    const v = { cat: cat.value, visto: r && r.visto && hora.value === diHora(r.visto) ? r.visto : diTsDia(hora.value, dia) || (r ? r.visto : Date.now()), ...lc.valor(), tag: tagOk(tag.value) || tag.value.trim(), txt: txt.value.trim(), nota_gestor: nota.checked ? 1 : 0, interno: interno.checked ? 1 : 0, dia, apagado: 0, ...(r ? {} : { sit: 'aberta' }) };
    await setDiario('ocor', id, v, novo ? `ocorrência: ${OC_NOME[v.cat]}` : 'ocorrência editada', v.txt); toast(novo ? 'Ocorrência aberta – fica no Diário até encerrar' : 'Ocorrência alterada'); volta(); } },
    h('h2', {}, `⚠ Ocorrência${outroDia ? ' · ' + diBr(dia) : ''}`),
    h('div', { class: 'grid' }, h('label', {}, 'Categoria ', cat), h('label', {}, outroDia ? `Visto às (${diBr(dia)})` : 'Visto às', hora), h('label', { class: 'full' }, 'Onde (sala ou área externa)', lc.el), h('label', {}, 'Equipamento (opcional)', tag),
      h('label', { class: 'full' }, 'O que foi visto', txt)), fts.el,
    h('label', { class: 'chk full' }, nota, ' nota ao gestor (OC-nn) – só marca; nada é enviado'), h('label', { class: 'chk full' }, interno, ' Interno – não vai ao RDA da MD'),
    salasDl(), tagsDl(),
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnOcCancelar', onclick: async () => { if (novo) for (const f of await fotosDo(id)) await apagarFoto(f.id); volta(); } }, 'Cancelar'),
      h('button', { type: 'submit', class: 'primary', id: 'btnOcSalvar' }, 'Salvar'))));
}
function formEncerrar(r, opt = {}) {
  const volta = opt.depois || (() => modal(telaDiario())), dia = opt.dia || (r.dia > isoDia() ? r.dia : isoDia());
  const fr = h('input', { type: 'text', id: 'ocEncTxt', maxlength: 300, placeholder: 'uma frase: como ficou (ex.: área isolada e limpa)' });
  modal(h('div', { class: 'ficha', id: 'formEncerrar', 'data-ocid': r.id }, h('h2', {}, `Encerrar ocorrência · ${OC_NOME[r.cat] || ''}`), h('p', { class: 'sub' }, `${r.txt || ''} · ${ocLocal(r)} · aberta em ${diBr(r.dia)}`),
    h('label', { class: 'full' }, 'Frase do encerramento', fr),
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnOcEncVoltar', onclick: volta }, 'Voltar'),
      h('button', { type: 'button', class: 'primary', id: 'btnOcEncerrar', onclick: async () => { const v = fr.value.trim(); if (!v) { toast('Escreva a frase do encerramento'); fr.focus(); return; }
        await setDiario('ocor', r.id, { sit: 'encerrada', enc_txt: v, enc_dia: dia, enc_ts: dia === isoDia() ? Date.now() : diTsDia('12:00', dia) }, 'ocorrência encerrada', v); toast('Ocorrência encerrada'); volta(); } }, 'Encerrar'))));
}
// seções do Diário: Atividades (em andamento de qualquer dia, as do dia, as recorrentes do dia) e Ocorrências (abertas de qualquer dia, encerradas no dia)
function secAtividades(dia, re) {
  const and = diLista('ativ', r => atAndamento(r) && r.dia <= dia && !r.prep).sort((a, b) => (a.dia || '').localeCompare(b.dia || '') || (a.ini || 0) - (b.ini || 0));
  const doDia = diLista('ativ', r => !atAndamento(r) && !r.rec && !r.prep && r.sit !== 'na' && (r.dia_fim || r.dia) === dia);
  const recPl = planDoDia(dia).filter(p => planRec(p) && !planX(p, dia));   // ciclo 22l: as planejadas que se repetem, com o mesmo "Veio e fez" de "Esperados hoje"
  const mods = modelosDoDia(dia), recDe = m => diReg()[`ativ-rec-${m.id}-${dia}`];
  const nV = and.filter(r => atVelha(r, dia)).length;
  return h('section', { class: 'di-sec', id: 'diAtiv' }, h('h3', {}, `🛠 Atividades – ${and.length} em andamento${nV ? ` (⚠ ${nV} há mais de ${AT_DIAS_AVISO} dias)` : ''}`),
    h('div', { class: 'di-lista', id: 'atAndamento' }, and.map(r => linhaAtiv(r, re, dia)), !and.length ? h('p', { class: 'sub' }, 'Nenhuma em andamento.') : null),
    doDia.length ? h('h4', {}, `Concluídas / não feitas ${dia === isoDia() ? 'hoje' : 'no dia'} (${doDia.length})`) : null, doDia.length ? h('div', { class: 'di-lista', id: 'atHoje' }, doDia.map(r => linhaAtiv(r, re, dia))) : null,
    mods.length || recPl.length ? h('h4', {}, `Recorrentes do dia (${mods.length + recPl.length})`) : null,
    mods.length ? h('div', { class: 'di-lista', id: 'atRecorrentes' }, mods.map(m => { const x = recDe(m), s = x && !x.apagado ? x.sit : '';
      return h('div', { class: 'di-l', 'data-atmod': m.id, 'data-atrecsit': s }, h('div', { class: 'di-txt' }, h('b', {}, `🔁 ${atRot(m)}`), h('small', {}, [(m.sem || []).map(k => SEMANA[k]).join(', '), atSobre(m), equipeDe(m).length ? `👥 ${equipeDe(m).map(i => pesDe(i).nome).join(', ')}` : ''].filter(Boolean).join(' · '))),
        h('div', { class: 'di-seg' }, [['concluida', 'feito'], ['nao_feita', 'não feito'], ['na', 'N/A']].map(([v, t]) => h('button', { type: 'button', class: 'chip' + (s === v ? ' on' : ''), 'data-atrec': `${m.id}:${v}`, 'aria-pressed': String(s === v), onclick: async () => { if (v === 'concluida' && s !== v && equipeDe(m).length) { formRecFeito(m, dia, re); return; } await marcarRecorrente(m, dia, v); re(); } }, t)),
          h('button', { type: 'button', class: 'mini', 'data-atmodoff': m.id, title: 'Parar de repetir', onclick: async () => { if (!confirm(`Parar a recorrente "${m.txt}"?`)) return; await setDiario('ativmod', m.id, { ativo: 0 }, 'recorrente parada', m.txt); re(); } }, '✕'))); })) : null,
    recPl.length ? h('div', { class: 'di-lista', id: 'atRecPlan' }, recPl.map(p => h('div', { class: 'di-l', 'data-atrecplan': p.id }, h('div', { class: 'di-txt' }, h('b', {}, `🔁 ${p.txt || ''}`), h('small', {}, [p.nome, p.empresa, `toda ${semRot(p)}`].filter(Boolean).join(' · '))),
      h('div', { class: 'di-ac' }, h('button', { type: 'button', class: 'mini primary', 'data-atveiofez': p.id, onclick: () => formVeioFez(p, dia, re) }, '✔ Veio e fez'))))) : null,
    lotesDe(dia).length ? h('details', { id: 'diLotes' }, h('summary', {}, `☑ Marcações em lote (${lotesDe(dia).length})`), ...listaLotes(dia, re)) : null,
    h('div', { class: 'di-bts' }, h('button', { type: 'button', id: 'btnAtNova', onclick: () => formAtividade(null, { dia, depois: re }) }, '+ Atividade'),
      h('button', { type: 'button', id: 'btnGrupos', onclick: () => telaGrupos(re) }, `🗂 Grupos (${gruposSalvos().length})`)));
}
function secOcorrencias(dia, re) {
  const ab = diLista('ocor', r => ocAberta(r) && r.dia <= dia).sort((a, b) => (a.dia || '').localeCompare(b.dia || '') || (a.visto || 0) - (b.visto || 0)), enc = diLista('ocor', r => !ocAberta(r) && r.enc_dia === dia);
  return h('section', { class: 'di-sec', id: 'diOcor' }, h('h3', {}, `⚠ Ocorrências – ${ab.length} aberta${ab.length === 1 ? '' : 's'}`),
    h('div', { class: 'di-lista', id: 'ocAbertas' }, ab.map(r => linhaOcor(r, re, dia)), !ab.length ? h('p', { class: 'sub' }, 'Nenhuma aberta.') : null),
    enc.length ? h('h4', {}, `Encerradas ${dia === isoDia() ? 'hoje' : 'no dia'} (${enc.length})`) : null, enc.length ? h('div', { class: 'di-lista', id: 'ocEncHoje' }, enc.map(r => linhaOcor(r, re, dia))) : null,
    h('div', { class: 'di-bts' }, h('button', { type: 'button', id: 'btnOcNova', onclick: () => formOcorrencia(null, { dia, depois: re }) }, '+ Ocorrência')));
}
function telaGrupos(re) {
  const volta = () => telaGrupos(re);
  modal(h('div', { class: 'ficha', id: 'telaGrupos' }, h('h2', {}, '🗂 Grupos de equipamentos'),
    h('p', { class: 'sub' }, 'Para não marcar um a um o mesmo conjunto. Salvo aqui ou no escritório; vai e volta nos pacotes. Os automáticos são os prefixos de tag.'),
    h('div', { class: 'di-lista', id: 'grSalvos' }, gruposSalvos().map(g => h('div', { class: 'di-l', 'data-grupoid': g.id }, h('div', { class: 'di-txt' }, h('b', {}, g.nome), h('small', {}, `${g.tags.length}: ${g.tags.slice(0, 8).join(', ')}${g.tags.length > 8 ? '…' : ''}`)),
      h('button', { type: 'button', class: 'mini', 'data-gredit': g.id, onclick: () => formGrupo(g, volta) }, '✎'))), !gruposSalvos().length ? h('p', { class: 'sub' }, 'Nenhum grupo salvo.') : null),
    h('details', {}, h('summary', {}, `Automáticos (${gruposAuto().length})`), h('p', { class: 'sub' }, gruposAuto().map(g => `${g.nome.replace(' (automático)', '')}: ${g.tags.length}`).join(' · '))),
    h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnGrNovo', onclick: () => formGrupo(null, volta) }, '+ Grupo'), h('button', { type: 'button', class: 'primary', id: 'btnGruposVoltar', onclick: () => re() }, 'Voltar'))));
}

// ---------- ciclo 18 (v1.12.0): "Receber do escritório" – o que o PC registrou volta para o aparelho (tools/pacote_volta.py) ----------
// Regra por campo: vale o registro mais recente. Se o aparelho mexeu no mesmo campo DEPOIS do PC, fica o do aparelho e a tela lista "mantido o do aparelho".
// Nada se perde: os eventos do PC entram no histórico. Nada aqui conta como "alteração a fechar" (exportado: 1). O mesmo pacote duas vezes não muda nada.
const tipoPacote = z => { try { return z['meta.json'] ? JSON.parse(new TextDecoder().decode(z['meta.json'])).tipo || '' : ''; } catch { return ''; } };
const CAMPO_EV = { Conferido: c => c === 'Conferido', com: c => c.split(',').includes('com'), partes_n: c => c === 'partes vistas' || c.split(',').includes('partes_n') };
const ROT_CAMPO = { Conferido: 'Conferido', com: 'comentário', partes_n: 'partes vistas', sala: 'sala da foto', equip: 'equipamento da foto', diario: 'registro do Diário' };
async function receberEscritorio(file, zPronto) {
  if (espelho()) throw new Error('ESPELHO – só leitura. O pacote do escritório entra no aparelho de campo.');
  if (!S.seed) throw new Error('Carregue primeiro o pacote de dados.');
  const z = zPronto || await readZip(file), td = n => z[n] ? JSON.parse(new TextDecoder().decode(z[n])) : null, meta = td('meta.json'), v = td('volta.json');
  if (!meta || meta.tipo !== 'volta' || !v) throw new Error('Este ZIP não é um pacote de volta do escritório (PACOTE_VOLTA_…).');
  if (!!meta.demo !== !!S.seed.demo) throw new Error('Pacote de volta e dados deste aparelho não são do mesmo tipo (demonstração × controle).');
  const voltas = (await DB.get('meta', 'voltas')) || [];
  if (voltas.some(x => x.id === meta.volta_id)) { const r = { repetido: true, aplicados: 0, mantidos: [], fotos: 0 }; window.__VOLTA__ = r; modal(h('div', { class: 'ficha', id: 'voltaResumo' }, h('h2', {}, 'Já recebido'), h('p', { id: 'voltaTxt' }, 'Este pacote do escritório já foi recebido neste aparelho. Nada mudou.'), h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnVoltaOk', onclick: fecharModal }, 'Fechar')))); return r; }
  const evs = await DB.all('eventos'), tsLocal = (id, campo) => evs.reduce((m, e) => (e.tipo === 'item' && e.id === id && !e.pc && CAMPO_EV[campo](String(e.campo || '')) ? Math.max(m, e.ts || 0) : m), 0);
  const mantidos = [], sem = []; let aplicados = 0, nFotos = 0; const nomeIt = id => { const i = S.byId.get(id); return i ? `${id} ${i.tag || ''}`.trim() : id; };
  for (const c of v.campos || []) {
    if (!S.byId.has(c.id)) { sem.push(c.id); continue; }
    const e = { ...est(c.id), c: [...est(c.id).c] }, depois = tsLocal(c.id, c.campo) > (c.ts || 0);
    const igual = c.campo === 'Conferido' ? !!e.c[0] === !!c.valor : c.campo === 'com' ? String(e.com || '').includes(c.valor) : (+e.partes_n || 0) === +c.valor;
    if (igual) continue;
    if (depois || (c.campo === 'Conferido' && c.valor && (e.fora || e.diverg))) { mantidos.push({ id: c.id, campo: c.campo, txt: `${nomeIt(c.id)} – ${ROT_CAMPO[c.campo]}` }); continue; }
    if (c.campo === 'Conferido') { e.c[0] = c.valor ? 1 : 0; if (c.valor && !e.enc) e.enc = 'S'; }
    else if (c.campo === 'com') e.com = e.com ? `${e.com} | ${c.valor}` : c.valor;
    else e.partes_n = +c.valor;
    e.ts = Math.max(e.ts || 0, c.ts || 0); S.estado.set(c.id, e); await DB.put('estado', e); aplicados++;
  }
  for (const f of v.fotos || []) {   // só fotos originadas no PC; a que já está aqui não entra de novo
    const dado = z['fotos/' + f.nome]; if (!dado || await DB.get('fotos', f.id)) continue;
    await DB.put('fotos', { ...f, blob: new Blob([dado], { type: 'image/jpeg' }), exportado: 1, do_pc: 1 }); nFotos++;
    if (f.item && !String(f.item).startsWith('SALA:') && S.byId.has(f.item)) { const e = { ...est(f.item) }; e.fotos = [...new Set([...(e.fotos || []), f.id])]; e.ts = Math.max(e.ts || 0, f.ts || 0); S.estado.set(f.item, e); await DB.put('estado', e); }
  }
  const salasOk = new Set(todasSalas().map(x => x.id));
  for (const c of v.correcoes || []) {
    const f = await DB.get('fotos', c.id); if (!f) continue;
    const dif = ('sala_id' in c && String(f.item || '').startsWith('SALA:') && f.sala_id !== c.sala_id) || ('equip' in c && (f.equip || '') !== (c.equip || '')); if (!dif) continue;
    if ((f.ts_edit || 0) > (c.ts || 0)) { mantidos.push({ id: c.id, campo: 'sala', txt: `foto ${c.id} – sala/equipamento` }); continue; }
    const pt = {}; if ('equip' in c) pt.equip = c.equip;
    if ('sala_id' in c && String(f.item || '').startsWith('SALA:')) { if (salasOk.has(c.sala_id)) Object.assign(pt, { sala_id: c.sala_id, item: 'SALA:' + c.sala_id, sala: c.sala }); else sem.push(c.sala_id); }
    if (Object.keys(pt).length) { await DB.put('fotos', { ...f, ...pt, corr_pc: c.ts || 1 }); aplicados++; }
  }
  // ciclo 22e (item 9): foto do Diário religada no PC (corrigir_fato --religar-foto; ex.: FT-0711 presa a uma atividade que não existe) – passa ao registro
  // novo; se o aparelho mexeu na foto depois, fica a do aparelho. O próximo pacote leva a ligação nova (a lista de fotos do Diário vai sempre inteira).
  let nRelig = 0;
  for (const c of v.religacoes || []) {
    const f = await DB.get('fotos', c.id); if (!f || f.diario === c.diario) continue;
    if ((f.ts_edit || 0) > (c.ts || 0)) { mantidos.push({ id: c.id, campo: 'diario', txt: `foto ${c.id} – registro do Diário` }); continue; }
    await DB.put('fotos', { ...f, diario: c.diario, fase: c.fase || f.fase || 'ini', corr_pc: c.ts || 1, religada_de: f.diario || '' }); nRelig++; aplicados++;
  }
  const prep = { ...(S.meta.prep || {}) }; let nConv = 0;   // convertido para o Diário: fica marcado (o histórico e as fotos ficam), só sai da lista
  for (const c of v.convertidos || []) if (prep[c.id] && !prep[c.id].convertido) { prep[c.id] = { ...prep[c.id], convertido: 1, convertido_em: c.quando || '' }; nConv++; }
  if (nConv) { S.meta.prep = prep; await DB.put('meta', prep, 'prep'); }
  if (v.apelidos) { S.meta.apelidosPC = v.apelidos; await DB.put('meta', v.apelidos, 'apelidosPC'); }
  // ciclo 21a: registros do Diário feitos no escritório (migração Entrou/Saiu → Presença e cadastro de pessoas, fato lançado no PC): por registro,
  // vale o mais recente; se o aparelho mexeu nele depois, fica o do aparelho ("mantido"). Não conta como alteração a fechar.
  let nDi = 0; const di = { ...diReg() };
  for (const r of v.diario || []) {
    if (!r || !r.id) continue; const at = di[r.id], tPc = r.ts_edit || r.ts || 0, tAp = at ? (at.ts_edit || at.ts || 0) : -1;
    if (r.k === 'ativd' && at) {   // ciclo 22g: registro do dia – une os lançamentos pelo id (nada se perde), o resto vale o mais recente
      const u = unirLanc(at.lanc, r.lanc), base = tAp >= tPc ? at : { ...r, hist: r.hist || at.hist || [] };
      if (JSON.stringify(u) !== JSON.stringify(at.lanc || []) || base !== at) { di[r.id] = { ...base, lanc: u }; nDi++; } continue; }
    if (tAp > tPc) { mantidos.push({ id: r.id, campo: 'diario', txt: `Diário – ${r.nome || r.empresa || r.txt || r.id}` }); continue; }
    if (tAp === tPc) continue;
    di[r.id] = { ...r, hist: r.hist || (at && at.hist) || [] }; nDi++;
  }
  if (nDi) { S.meta.diario = di; await DB.put('meta', di, 'diario'); }
  const chave = e => `${e.ts}|${e.tipo}|${e.id}|${e.campo}`, tem = new Set(evs.map(chave));
  for (const e of v.eventos || []) if (!tem.has(chave(e))) { tem.add(chave(e)); await DB.put('eventos', { ...e, exportado: 1, pc: 1 }); }
  for (const m of mantidos) await DB.put('eventos', { ts: Date.now(), tipo: 'sistema', id: m.id, campo: 'mantido o do aparelho', valor: ROT_CAMPO[m.campo], exportado: 1, pc: 1 });
  await DB.put('eventos', { ts: Date.now(), tipo: 'sistema', id: null, campo: 'recebido do escritório', valor: `${file.name} (${aplicados} campos, ${nFotos} fotos, ${nDi} do Diário, ${mantidos.length} mantidos)`, exportado: 1, pc: 1 });
  S.meta.voltas = [...voltas, { id: meta.volta_id, nome: file.name, ts: Date.now(), aplicados, fotos: nFotos, convertidos: nConv, mantidos: mantidos.length }]; await DB.put('meta', S.meta.voltas, 'voltas');
  // ciclo 22b (item 15): o escritório tem dados oficiais mais novos que os deste aparelho → avisa "importe o pacote de dados de dd/mm" (até importar)
  if (meta.seed && S.seed.versao && String(meta.seed) > String(S.seed.versao)) { S.meta.dadosNovos = String(meta.seed); await DB.put('meta', S.meta.dadosNovos, 'dadosNovos'); }
  await carregar(); render();
  const r = { aplicados, fotos: nFotos, convertidos: nConv, diario: nDi, religadas: nRelig, mantidos, sem: [...new Set(sem)] }; window.__VOLTA__ = r;
  modal(h('div', { class: 'ficha', id: 'voltaResumo' }, h('h2', {}, 'Recebido do escritório'),
    h('p', { id: 'voltaTxt' }, `${aplicados} registro(s) atualizado(s) · ${nFotos} foto(s) · ${nConv} item(ns) da Preparação convertido(s) para o Diário · ${nDi} registro(s) do Diário (presenças, pessoas, fatos)${nRelig ? ` · ${nRelig} foto(s) religada(s) a outro registro` : ''}.`),
    mantidos.length ? h('div', { id: 'voltaMantidos' }, h('b', {}, `Mantido o do aparelho (${mantidos.length}):`), h('ul', {}, ...mantidos.map(m => h('li', {}, m.txt)))) : null,
    r.sem.length ? h('p', { class: 'sub' }, `Não existem nos dados deste aparelho (importe o pacote de dados novo): ${r.sem.join(', ')}`) : null,
    avisoDadosVelhos('voltaDadosVelhos'),
    h('p', { class: 'sub' }, 'Isto não conta como alteração a fechar.'), h('div', { class: 'acts' }, h('button', { type: 'button', class: 'primary', id: 'btnVoltaOk', onclick: fecharModal }, 'Fechar'))));
  return r;
}

// ---------- ciclo 18: modo ESPELHO (tools/pacote_espelho.py) – o dono navega no PC; não grava, não gera pacote, não vira aparelho ativo ----------
// Só entra num navegador SEM registros de campo: o espelho substitui o que há no aparelho, e num celular de trabalho isso apagaria dados.
async function entrarEspelho(file, z) {
  const td = n => z[n] ? JSON.parse(new TextDecoder().decode(z[n])) : null, meta = td('meta.json'), e = td('espelho.json'), seed = td('seed.json');
  if (!meta || meta.tipo !== 'espelho' || !e || !seed) throw new Error('Este ZIP não é um pacote espelho.');
  if (!espelho()) {
    const evs = await DB.all('eventos'), tem = evs.some(x => x.tipo !== 'sistema') || (await DB.all('fotos')).length || (await DB.all('estado')).length || (await DB.all('novos')).length || (await DB.all('salas')).length;
    if (tem) throw new Error('Este aparelho tem registros de campo: o espelho não entra aqui, para não apagar nada. Abra o espelho no Chrome do PC. Nada foi alterado.');
  }
  DB.soLeitura(false);
  for (const st of ['meta', 'estado', 'fotos', 'eventos', 'novos', 'arquivos', 'salas']) await DB.clear(st);
  await DB.put('meta', seed, 'seed');
  for (const nv of Object.keys(seed.plantas)) {
    const k = Object.keys(z).find(n => n.endsWith(`plantas/${nv}.jpg`)); if (k) await DB.put('arquivos', new Blob([z[k]], { type: 'image/jpeg' }), 'planta_' + nv);
    const alt = seed.plantas[nv].img_sem_eq, k2 = alt && Object.keys(z).find(n => n.endsWith(alt)); if (k2) await DB.put('arquivos', new Blob([z[k2]], { type: 'image/jpeg' }), 'planta_' + nv + '~sem');
  }
  for (const x of e.estado || []) await DB.put('estado', x);
  for (const x of e.novos || []) await DB.put('novos', x);
  for (const f of e.fotos || []) { const d = z['fotos/' + f.nome]; if (d) await DB.put('fotos', { ...f, blob: new Blob([d], { type: 'image/jpeg' }), exportado: 1 }); }
  await DB.put('meta', Object.fromEntries((e.preparacao || []).filter(p => p && p.id).map(p => [p.id, p])), 'prep');
  await DB.put('meta', Object.fromEntries((e.seriais || []).filter(r => r && r.tag).map(r => [r.tag, r])), 'sn');
  await DB.put('meta', Object.fromEntries((e.diario || []).filter(r => r && r.id).map(r => [r.id, r])), 'diario');
  await DB.put('meta', { gerado: meta.gerado, arquivo: file.name, n_fotos: (e.fotos || []).length }, 'espelho');
  DB.soLeitura(true); await carregar(); fecharModal(); S.view = 'planta'; S.zoom._nv = null;
  if (document.querySelector('nav button')) await iniciar();
  return 'espelho';
}
async function sairEspelho() {
  if (!confirm('Sair do espelho? A cópia de leitura sai deste navegador. Os dados do escritório não mudam.')) return;
  DB.soLeitura(false); for (const st of ['meta', 'estado', 'fotos', 'eventos', 'novos', 'arquivos', 'salas']) await DB.clear(st);
  location.reload();
}

// ---------- inicialização ----------
function telaSemDados() {
  const main = $('#main'); main.innerHTML = '';
  const inp = h('input', { type: 'file', accept: ACEITA_PACOTE, id: 'seedfile', onchange: async ev => {
    try { await importarArquivo(ev.target.files[0]); await iniciar(); } catch (x) { alert('Erro: ' + x.message); } } });
  const box = h('div', { class: 'boas' }, h('h2', {}, 'Bem-vindo ao App de Campo'),
    h('p', {}, 'Para começar, carregue o pacote de dados (arquivo .zip gerado pela Miana: itens, equipamentos e plantas). Os dados ficam só neste aparelho.'),
    h('label', { class: 'btn primary big' }, 'Selecionar pacote de dados', inp),
    h('button', { id: 'btnIncluidos', onclick: async () => {
      try { const r = await fetch('data/seed.json', { cache: 'no-store' }); if (!r.ok) throw new Error('sem dados incluídos');
        await importarSeed(await r.json()); await iniciar(); } catch (x) { alert(x.message); } } }, 'Usar dados incluídos (instalação de teste)'));
  // na versão publicada não há data/seed.json: o botão só aparece no servidor local (ou na visualização, com dados embutidos)
  const btn = box.querySelector('#btnIncluidos'); btn.hidden = !window.__SEED__;
  if (!window.__SEED__) fetch('data/seed.json', { method: 'HEAD', cache: 'no-store' }).then(r => { btn.hidden = !r.ok; }).catch(() => { btn.hidden = true; });
  main.append(box);
}
export async function iniciar() {
  try { await navigator.storage?.persist?.(); } catch (_) { }
  const ok = await carregar();
  document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
    const v = b.dataset.v; if (!S.seed) return;
    if (S.seed.plantas[v]) { substituir([]); S.planta = v; S.view = 'planta'; S.zoom._nv = null; S.edit = false; S.draw = null; render(); }
    else nav(v);
  });
  if (!ok) { telaSemDados(); return; }
  const bp = $('#brandProj'); if (bp) bp.textContent = S.seed.projeto || 'App de Campo'; document.title = `App de Campo · ${S.seed.projeto || ''}`;
  S.meta.edHist = ((await DB.get('meta', 'edHist')) || []).length;
  // recarregou no meio de uma pilha de camadas: volta o histórico até a guarda
  if (history.state && history.state.appcampo) { NAV.guarda = true; if (history.state.d > 0) recuar(history.state.d); }
  pararRepetir(S._tique); S._tique = repetir(tique, 15e3, 'janela da sala');
  render();
  if (S.meta.lembDrive && !S.meta.lembDrive.ok && bloqueiaDrive()) telaBloqueioDrive();
  if (espelho()) return;   // ciclo 18: só leitura – sem pedir conferente e sem aviso de fechamento
  if (!S.meta.conferente) pedirConferente(); else setTimeout(avisoSemFechar, 300);
}
// nome do conferente: pedido na primeira abertura (dá para trocar no Resumo); pacote sem conferente sai com aviso
function pedirConferente(motivo) {
  return new Promise(res => {
    const inp = h('input', { id: 'inConferente', name: 'nome', placeholder: 'Seu nome', autocomplete: 'name', value: S.meta.conferente || '' });
    const form = h('form', { class: 'ficha', id: 'pedeConferente', onsubmit: async ev => {
      ev.preventDefault(); const v = inp.value.trim(); if (!v) { toast('Informe o nome'); return; }
      S.meta.conferente = v; await DB.put('meta', v, 'conferente'); fecharModal(); toast(`Conferente: ${v}`);
    } }, h('h2', {}, 'Quem está conferindo?'),
      h('p', { class: 'sub' }, `${motivo ? motivo + ' ' : ''}O nome vai em cada pacote do dia. Dá para trocar depois, no Resumo.`),
      h('div', { class: 'grid' }, h('label', { class: 'full' }, 'Nome do conferente', inp)),
      h('div', { class: 'acts' }, h('button', { type: 'button', id: 'btnConferenteDepois', onclick: fecharModal }, 'Depois'), h('button', { type: 'submit', class: 'primary', id: 'btnConferente' }, 'Salvar')));
    modal(form, () => res(S.meta.conferente || ''));
  });
}
// atalho para os testes: abre a edição de forma de uma sala (o mesmo que ficha da sala → "Editar forma")
function editarForma(id) { const s = salasDe(S.planta).find(x => x.id === id); if (!s) return false; S.edit = true; S.draw = null; S.edModo = 'vertices'; S.edTmp = { sala: s, poly: s.poly.map(p => [...p]) }; render(); return true; }
window.__APP__ = { c22lEm, grupoDe, contaGrupo, agrupar, telaLote, marcarLote, alvoLote, desfazerLote, semLocal, ofereceLocal, fotoPlaqueta, saidaSuspeita, saidaDaEquipe, formRecFeito, eqL117, fichaL117, setL117, regL117, lerItem, lerItens, criarVolume, editarVolume, cancelarVolume, sitVolume, fecharEquip, reabrirEquip, volAberto, embDe, embResumo, embTxt, kbEdital, rotV, rotUn, formVolume, formFecharEquip, formItensCaixa, ehCompleto, c20Em, c22Em, FRENTES, frentePadrao, diaUtil, planPer, planEquipe, planFim, planVagas, vagasNoDia, chegouEquipe, telaChegada, ativsPlano, editarPlano, hashReg, textoEq, pendentesParaDados, c22eEm, hostTeste, rotDiK, inspLigada, setInspecao, alternarInspecao, juntoTxt, unMapa, unDe, caixaDe, pecasDe, desmontado, desmontar, juntarPecas, criarCaixa, abrirCaixa, etapaUM, umsDoEquip, unIt, itOuUn, fichaUM, formDesmontar, formCaixa, migrarCaixasProvisorias, notaUM, desmTxt, c22, ROT_ETAPAS, pularia, aoConcluir, formPlanejar, chegouPlano, naoVeioPlano, remarcarPlano, execPlano, planDoDia, planos, planX, fotosDoDia, telaOqueFeito, sairam, precisaOque, formPessoa, juntarPres, rotSala, areasExternas, QUEM_CONF, dadosVelhos, formAtividade, formConcluir, formOcorrencia, formEncerrar, formGrupo, salvarGrupo, gruposSalvos, gruposAuto, gruposDaTag, grupoPorId, marcarRecorrente, modelosDoDia, atAndamento, atVelha, ocAberta, diasEntre, secAtividades, secOcorrencias, prepAnd, renderPainel, telaEquip, addFoto, nomearEquipe, telaRevisao, abrirRevisao, secPresenca, lancarPres, completarNome, faltaResolver, pendenciasPacote, diaFechado, lancadaDepois, FORMATO_DIARIO, DI_FATO_NOVOS, c20, encDe, porDistancia, centroSala, foraDaTroca, antesDeFechar, extraGaleria, caixaPredio, celular, fit, entrarPlanta, idAtual, formFato, partesFaltam, prepComs, conferirTodos, setDiario, diLista, abrirDiario, alternarDestaque, snTxt, setSN, snVerif, snNorm, telaSN, SN_TXT, toggleEtapa, marcarFora, apagarFoto, apagarComConfirmacao, loteFora, volumesKanban, kbModelo, kbPos, horasEtapas, S, NAV, est, proxima, montarPacote, DB, salasDe, distSeg, pxPorMetro, editarForma, abrirSala, salaPorId, abrirEquip, ondeEsta, encerrarVistoria, tique, nomeArq, nomeFoto, importarSeed, receberEscritorio, entrarEspelho, espelho,
  oficialDe, mostrarQR, entrouSala, diferenca, etAtual, crPend, setCrated, crateTodos, entregarAparelho, restaurar, inativo, prepItens, ficha, fecharDia, enviarPacote, anexarRecebidas, telaRecebidas, dataExif, estadoBateria, prepFotos, unificarPrep, gerarDeNovo, telaAbertura, telaCalibrar, fotosDaSala, addFotoSala, editarFoto, compartilhar, lembretes, isoLocal, qrSvg };
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => { });
iniciar();
