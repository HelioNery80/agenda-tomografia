window.App = {
  db: null,
  assets: null,
  user: null,
  downloads: null,
  isAdmin: false,
  horarios: (function () {
    const hm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    const a = [];
    for (let m = 8 * 60 + 30; m <= 11 * 60 + 15; m += 15) a.push(hm(m));
    for (let m = 14 * 60; m <= 16 * 60 + 45; m += 15) a.push(hm(m));
    return a;
  })(),
  view: 'semana',
  ref: (function () {
    const h = new Date(), x = new Date(h.getFullYear(), h.getMonth(), h.getDate());
    if (x.getDay() === 0) x.setDate(x.getDate() + 1);
    else if (x.getDay() === 6) x.setDate(x.getDate() + 2);
    return x;
  })(),
  slots: new Map(),
  bloqueios: new Map(),
  extraCampos: [],
  util: {},
  range: null,
  isBloqueado: null,
  on: null,
  emit: null,
  render: null,
  abrirDetalhes: null
};

(function () {
  const App = window.App;
  const HOLD = 180000;
  const DIAS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'];
  const ALMOCO = '<div class="almoco">Almoço 11:30–14:00</div>';
  const $ = id => document.getElementById(id);
  const tab = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now();
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const p2 = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const parse = s => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d); };
  const chave = (date, time) => date + '_' + time.replace(':', '');
  const addDias = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const diaUtil = d => d.getDay() >= 1 && d.getDay() <= 5;
  const segunda = d => {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const w = x.getDay();
    return addDias(x, w === 0 ? 1 : w === 6 ? 2 : 1 - w);
  };
  const ancora = () => {
    const h = new Date(), x = new Date(h.getFullYear(), h.getMonth(), h.getDate());
    if (x.getDay() === 0) return addDias(x, 1);
    if (x.getDay() === 6) return addDias(x, 2);
    return x;
  };
  const quandoTxt = (date, time) => parse(date).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' }) + ' às ' + time;
  const diasUteis = (ini, fim) => {
    const out = [], f = parse(fim);
    for (let x = parse(ini); x <= f; x = addDias(x, 1)) if (diaUtil(x)) out.push(ymd(x));
    return out;
  };
  const ehPassado = (d, h, agora) => {
    const x = parse(d), [hh, mm] = h.split(':').map(Number);
    return new Date(x.getFullYear(), x.getMonth(), x.getDate(), hh, mm) < agora;
  };
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const SIT = { a_confirmar: 'A confirmar', confirmado: 'Confirmado', chegou: 'Chegou', pronto: 'Pronto', finalizado: 'Finalizado', compareceu: 'Compareceu', faltou: 'Faltou' };
  const sitDe = d => (d && SIT[d.situacao]) ? d.situacao : 'a_confirmar';
  App.SITUACOES = SIT;
  // Marca à parte (não é uma situação): paciente transferido para o Unimed 24 horas
  const TU_TXT = 'Transferido para Unimed 24h';
  const TU_SVG = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M2 8h9M8 4.5 11.5 8 8 11.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M14 3v10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const iconeTU = (doc, extra) => doc && doc.transfUnimed ? `<span class="tu${extra ? ' ' + extra : ''}" title="${TU_TXT}">${TU_SVG}U24h</span>` : '';
  App.iconeTU = iconeTU;
  App.util && (App.util.sitDe = sitDe);

  function estado(d) {
    if (!d) return 'livre';
    if (d.status === 'booked') return 'ag';
    if (d.status === 'hold' && d.holdUntil > Date.now()) return d.holdBy === tab ? 'meu' : 'res';
    return 'livre';
  }

  function toast(t) {
    const e = $('toast');
    e.textContent = t;
    e.style.display = 'block';
    clearTimeout(toast.t);
    toast.t = setTimeout(() => e.style.display = 'none', 4000);
  }

  function aviso(t) {
    const e = $('aviso');
    e.textContent = t || '';
    e.style.display = t ? 'block' : 'none';
  }

  Object.assign(App.util, { esc, p2, ymd, parse, chave, quandoTxt, diasUteis, estado, toast });

  App.isBloqueado = (date, time) => {
    const dia = App.bloqueios.get(date);
    if (dia) return dia.motivo || 'Bloqueado';
    if (!time) return null;
    const h = App.bloqueios.get(chave(date, time));
    return h ? (h.motivo || 'Bloqueado') : null;
  };

  App.range = () => {
    const x = App.ref;
    if (App.view === 'dia') {
      const d = ymd(x);
      return { ini: d, fim: d };
    }
    if (App.view === 'semana') {
      const s = segunda(x);
      return { ini: ymd(s), fim: ymd(addDias(s, 4)) };
    }
    const pri = new Date(x.getFullYear(), x.getMonth(), 1);
    const ult = new Date(x.getFullYear(), x.getMonth() + 1, 0);
    while (!diaUtil(ult)) ult.setDate(ult.getDate() - 1);
    return { ini: ymd(pri), fim: ymd(ult) };
  };

  // Eventos
  const listeners = {};
  let pronto = false;
  App.on = (ev, fn) => {
    (listeners[ev] = listeners[ev] || []).push(fn);
    if (ev === 'ready' && pronto) {
      try { fn(App); } catch (e) { console.error(e); }
    }
  };
  App.emit = (ev, payload) => {
    for (const fn of (listeners[ev] || [])) {
      try { fn(payload); } catch (e) { console.error(e); }
    }
  };

  // Operador
  try { $('operador').value = localStorage.getItem('agTC.operador') || ''; } catch (e) {}
  $('operador').addEventListener('change', () => {
    try { localStorage.setItem('agTC.operador', $('operador').value.trim()); } catch (e) {}
  });
  const operador = () => (App.sessao && App.sessao.nome) || $('operador').value.trim() || 'Sem nome';
  const pode = a => (App.pode ? App.pode(a) : true);

  // Encaixes: agendamentos fora da grade (qualquer hora do expediente)
  const INI_EXP = '08:30', FIM_EXP = '17:00';
  function encaixesDe(d) {
    const r = [];
    for (const [k, v] of App.slots) if (v && v.encaixe && v.status === 'booked' && v.date === d) r.push([k, v]);
    return r.sort((a, b) => a[1].time.localeCompare(b[1].time));
  }
  // Em qual horário da grade o encaixe aparece: o último que começa até a hora dele
  const casaDe = t => { let c = App.horarios[0]; for (const h of App.horarios) if (h <= t) c = h; return c; };
  function chipsEncaixe(d, h) {
    return encaixesDe(d).filter(([, v]) => casaDe(v.time) === h).map(([k, v]) => {
      const st0 = sitDe(v);
      return `<button type="button" class="enc st-b-${st0}" data-ek="${esc(k)}" aria-label="Encaixe às ${esc(v.time)}: ${esc(v.paciente)}, ${SIT[st0]}${v.transfUnimed ? ', ' + TU_TXT : ''}"><b>Encaixe ${esc(v.time)}</b> ${iconeTU(v)}${esc(v.paciente)} · ${esc(v.exame)} <span class="st st-${st0}">${SIT[st0]}</span></button>`;
    }).join('');
  }

  // Contagem e células
  function contar(d, agora) {
    let livres = 0, ag = encaixesDe(d).length;
    for (const h of App.horarios) {
      const st = estado(App.slots.get(chave(d, h)));
      if (st === 'ag') { ag++; continue; }
      if (st !== 'livre') continue;
      if (App.isBloqueado(d, h)) continue;
      if (ehPassado(d, h, agora)) continue;
      livres++;
    }
    return { livres, ag };
  }

  function celula(d, h, agora) {
    const k = chave(d, h), doc = App.slots.get(k), st = estado(doc), bloq = App.isBloqueado(d, h);
    let tipo = 'livre', cls = 'c', lin = 'Livre', lab = 'livre', selo = '';
    if (st === 'ag') {
      tipo = 'ag'; cls += ' b';
      const st0 = sitDe(doc);
      if (st0 !== 'a_confirmar' && st0 !== 'confirmado') cls += ' ' + st0;
      lin = iconeTU(doc) + esc(doc.paciente) + ' · ' + esc(doc.exame);
      lab = 'agendado: ' + esc(doc.paciente) + ', ' + SIT[st0] + (doc.transfUnimed ? ', ' + TU_TXT : '');
      selo = iconeTU(doc, 'tu-t') + `<span class="st st-${st0}">${SIT[st0]}</span>`;
    } else if (ehPassado(d, h, agora)) {
      tipo = 'p'; cls += ' p'; lin = '—'; lab = 'horário passado';
    } else if (bloq) {
      tipo = 'bl'; cls += ' bl'; lin = esc(bloq); lab = 'bloqueado: ' + esc(bloq);
    } else if (st === 'res') {
      tipo = 'res'; cls += ' h';
      lin = 'Agendando: ' + esc(doc.operador || 'outra pessoa');
      lab = 'sendo agendado agora por ' + esc(doc.operador || 'outra pessoa');
    } else if (st === 'meu') {
      tipo = 'meu'; cls += ' m';
      lin = 'Você está reservando';
      lab = 'reservado por você';
    }
    if (trabalhando.has(k)) cls += ' w';
    const dis = tipo === 'p' || tipo === 'bl';
    return `<button class="${cls}" data-k="${k}" data-d="${d}" data-h="${h}" aria-label="${quandoTxt(d, h)}, ${lab}"${dis ? ' disabled' : ''}><span class="t">${h}${selo}</span><span class="s">${lin}</span></button>`;
  }

  // Visões
  function vistaSemana(agora) {
    const s = segunda(App.ref);
    const ds = [0, 1, 2, 3, 4].map(i => { const x = addDias(s, i); return { n: DIAS[i], d: ymd(x), x }; });
    const hoje = ymd(new Date());
    let h = '<div></div>' + ds.map(x => `<div class="dia${x.d === hoje ? ' hj' : ''}">${x.n.slice(0, 3)}<small>${x.x.getDate()}/${x.x.getMonth() + 1}</small></div>`).join('');
    for (const hr of App.horarios) {
      if (hr === '14:00') h += ALMOCO;
      h += `<div class="hr">${hr}</div>`;
      for (const x of ds) h += `<div class="cw">${celula(x.d, hr, agora)}${chipsEncaixe(x.d, hr)}</div>`;
    }
    return `<div class="grade">${h}</div>`;
  }

  function vistaDia(agora) {
    const d = ymd(App.ref);
    let h = '';
    for (const hr of App.horarios) {
      if (hr === '14:00') h += ALMOCO;
      h += celula(d, hr, agora) + chipsEncaixe(d, hr);
    }
    return `<div class="lista">${h}</div>`;
  }

  function vistaMes(agora) {
    const ano = App.ref.getFullYear(), mes = App.ref.getMonth();
    const pri = new Date(ano, mes, 1), ult = new Date(ano, mes + 1, 0), hoje = ymd(new Date());
    let h = DIAS.map(n => `<div class="dia">${n.slice(0, 3)}</div>`).join('');
    for (let w = segunda(pri); w <= ult; w = addDias(w, 7)) {
      for (let i = 0; i < 5; i++) {
        const x = addDias(w, i);
        if (x.getMonth() !== mes) {
          h += `<div class="mc fora"><span class="n">${x.getDate()}</span></div>`;
          continue;
        }
        const d = ymd(x), bloq = App.isBloqueado(d, null), c = contar(d, agora);
        const pass = d < hoje;
        const info = bloq
          ? `<span class="mb">Bloqueado: ${esc(bloq)}</span>`
          : pass ? `<span class="mi">${c.ag ? c.ag + ' agendados' : 'Encerrado'}</span>`
          : `<span class="mi">${c.livres} livres · ${c.ag} agendados</span>`;
        h += `<button class="mc${d === hoje ? ' hj' : ''}${bloq ? ' bl' : ''}${pass ? ' pas' : ''}" data-dia="${d}" aria-label="Ver o dia ${x.getDate()}/${mes + 1}"><span class="n">${x.getDate()}</span>${info}</button>`;
      }
    }
    return `<div class="mgrade">${h}</div>`;
  }

  function marcarVisao() {
    for (const [id, v] of [['vDia', 'dia'], ['vSemana', 'semana'], ['vMes', 'mes']]) {
      $(id).setAttribute('aria-pressed', String(App.view === v));
    }
  }

  function render() {
    const agora = new Date(), v = App.view, r = App.range();
    let tit;
    if (v === 'dia') {
      tit = cap(App.ref.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
    } else if (v === 'semana') {
      tit = parse(r.ini).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }) + ' – ' +
            parse(r.fim).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
    } else {
      tit = cap(App.ref.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }));
    }
    $('titulo').textContent = tit;
    $('vista').innerHTML = v === 'dia' ? vistaDia(agora) : v === 'mes' ? vistaMes(agora) : vistaSemana(agora);
    let livres = 0, ag = 0;
    for (const d of diasUteis(r.ini, r.fim)) {
      const c = contar(d, agora);
      livres += c.livres;
      ag += c.ag;
    }
    $('nLivres').textContent = App.db ? livres : '–';
    $('nAg').textContent = App.db ? ag : '–';
    marcarVisao();
  }
  App.render = render;

  // Assinaturas
  let subSlots = null, chaveRange = null, timerLoad = null;

  function assinarSlots() {
    if (!App.db) return;
    const r = App.range(), k = r.ini + '|' + r.fim;
    if (k === chaveRange) return;
    chaveRange = k;
    if (subSlots) subSlots();
    subSlots = null;
    App.slots = new Map();
    clearTimeout(timerLoad);
    timerLoad = setTimeout(() => aviso('Ainda não foi possível carregar a agenda; os horários podem estar desatualizados.'), 10000);
    subSlots = App.db.collection('slots').where('date', '>=', r.ini).where('date', '<=', r.fim).onSnapshot(s => {
      if (k !== chaveRange) return;
      App.slots = new Map(s.docs.map(x => [x.id, x.data()]));
      if (!s.metadata.fromCache) { clearTimeout(timerLoad); aviso(''); }
      render();
      App.emit('data');
    }, e => {
      if (k !== chaveRange) return;
      clearTimeout(timerLoad);
      aviso('A conexão com a agenda caiu (' + e.code + '). Recarregue a página para ver os horários atualizados.');
    });
  }

  function assinarBloqueios() {
    App.db.collection('bloqueios').onSnapshot(s => {
      App.bloqueios = new Map(s.docs.map(x => [x.id, x.data()]));
      render();
      App.emit('data');
    }, e => aviso('Não foi possível ler os bloqueios (' + e.code + ').'));
  }

  // Reserva
  let atual = null, timerCont = null, verK = null;
  const trabalhando = new Set();

  async function trava(ref) {
    for (let i = 0; i < 8; i++) {
      const r = await ref.acquire({ holder: tab, ttlMs: 5000 });
      if (r.acquired) return true;
      await sleep(400 + Math.random() * 500);
    }
    return false;
  }

  function avisoOcupado(cur) {
    const quem = (cur && cur.operador) || 'Outra pessoa';
    const falta = cur && cur.holdUntil ? Math.max(1, Math.ceil((cur.holdUntil - Date.now()) / 60000)) : 3;
    return `${quem} está agendando este horário agora. Ele fica bloqueado por até ${falta} min; escolha outro horário.`;
  }

  async function clicar(b) {
    const k = b.dataset.k, d = b.dataset.d, h = b.dataset.h, doc = App.slots.get(k), st = estado(doc);
    if (st === 'res') { toast(avisoOcupado(doc)); return; }
    if (st === 'ag') { abrirVer(k, doc); return; }
    if (st === 'meu') { abrirNovo(k, d, h, doc.holdUntil); return; }
    if (!pode('agendar')) { toast('Seu usuário pode consultar a agenda, mas não agendar.'); return; }
    if (!App.db) { toast('A agenda não está conectada.'); return; }
    const bl = App.isBloqueado(d, h);
    if (bl) { toast('Horário bloqueado: ' + bl); return; }
    if (trabalhando.has(k)) return;
    trabalhando.add(k); render();
    try {
      const ref = App.db.collection('slots').doc(k);
      if (!await trava(ref)) {
        let c0 = null;
        try { const s0 = await ref.get(); c0 = s0.exists ? s0.data() : null; } catch (e) {}
        toast(c0 && c0.operador ? avisoOcupado(c0) : 'Outra pessoa está pegando este horário agora.');
        return;
      }
      const s = await ref.get(), cur = s.exists ? s.data() : null, e = estado(cur);
      if (e === 'res') { toast(avisoOcupado(cur)); return; }
      if (e === 'ag') { toast('Este horário acabou de ser agendado por ' + (cur.operador || 'outra pessoa') + '.'); return; }
      if (App.isBloqueado(d, h)) { toast('Este horário acabou de ser bloqueado.'); return; }
      const ate = Date.now() + HOLD;
      await ref.set({ date: d, time: h, status: 'hold', holdBy: tab, holdUntil: ate, operador: operador() });
      abrirNovo(k, d, h, ate);
    } catch (e) {
      toast(e && e.code === 'invalid_argument' ? 'Você não tem permissão para agendar nesta agenda.' : 'Não foi possível reservar o horário. Tente de novo.');
    } finally {
      trabalhando.delete(k); render();
    }
  }

  // Horários extras marcados no mesmo agendamento (chave -> { d, h, ate })
  const extras = new Map();
  const ocupandoExtra = new Set();

  async function segurar(k, d, h) {
    const ref = App.db.collection('slots').doc(k);
    if (App.isBloqueado(d, h)) return { ok: false, msg: 'bloqueado' };
    if (!await trava(ref)) { let c0 = null; try { const s0 = await ref.get(); c0 = s0.exists ? s0.data() : null; } catch (e) {} return { ok: false, msg: (c0 && c0.operador ? c0.operador + ' está agendando' : 'ocupado agora') }; }
    const s = await ref.get(), cur = s.exists ? s.data() : null, e = estado(cur);
    if (e === 'res') return { ok: false, msg: (cur.operador || 'Outra pessoa') + ' está agendando' };
    if (e === 'ag') return { ok: false, msg: 'já agendado' };
    const ate = Date.now() + HOLD;
    await ref.set({ date: d, time: h, status: 'hold', holdBy: tab, holdUntil: ate, operador: operador() });
    return { ok: true, ate };
  }

  async function liberar(k) {
    try {
      const ref = App.db.collection('slots').doc(k);
      const s = await ref.get(), c = s.exists ? s.data() : null;
      if (c && c.status === 'hold' && c.holdBy === tab) await ref.delete();
    } catch (e) {}
  }

  function desenharExtras() {
    const box = $('extras');
    if (!box) return;
    if (!atual || atual.encaixe) { box.innerHTML = ''; return; }
    const agora = new Date();
    const seguintes = App.horarios.filter(h => h > atual.h);
    const itens = seguintes.map(h => {
      const k = chave(atual.d, h), doc = App.slots.get(k), st = estado(doc), bl = App.isBloqueado(atual.d, h);
      const marcado = extras.has(k);
      let obs = '', dis = false;
      if (ocupandoExtra.has(k)) { obs = 'reservando…'; dis = true; }
      else if (marcado) obs = 'reservado para você';
      else if (ehPassado(atual.d, h, agora)) { obs = 'passou'; dis = true; }
      else if (bl) { obs = 'bloqueado'; dis = true; }
      else if (st === 'ag') { obs = 'agendado'; dis = true; }
      else if (st === 'res') { obs = esc(doc.operador || 'outra pessoa') + ' agendando'; dis = true; }
      else if (st === 'meu') { obs = 'reservado por você em outra janela'; dis = true; }
      const lab = `<label class="ex${marcado ? ' on' : ''}${dis && !marcado ? ' off' : ''}"><input type="checkbox" data-k="${k}" data-h="${h}"${marcado ? ' checked' : ''}${dis && !marcado ? ' disabled' : ''}><b>${h}</b>${obs ? `<small>${obs}</small>` : ''}</label>`;
      if (!marcado) return `<div class="ex-item">${lab}</div>`;
      const escolhido = extras.get(k).exame || $('exame').value;
      const opts = [...$('exame').options].map(o => `<option value="${esc(o.value)}"${o.value === escolhido ? ' selected' : ''}>${esc(o.text)}</option>`).join('');
      return `<div class="ex-item">${lab}<select class="ex-exame" data-k="${k}" aria-label="Exame das ${esc(h)}">${opts}</select></div>`;
    }).join('');
    const n = extras.size;
    box.innerHTML = seguintes.length
      ? `<p class="ex-tit">Agendar mais horários para este paciente neste dia (escolha o exame de cada um)${n ? ` <span>(${n + 1} horários no total)</span>` : ''}</p><div class="ex-grade">${itens}</div>`
      : '';
  }

  $('extras').addEventListener('change', async ev => {
    const sel = ev.target.closest('select.ex-exame');
    if (sel) { const x = extras.get(sel.dataset.k); if (x) x.exame = sel.value; return; }
    const cb = ev.target.closest('input[type=checkbox][data-k]');
    if (!cb || !atual) return;
    const k = cb.dataset.k, h = cb.dataset.h, d = atual.d;
    if (cb.checked) {
      if (!pode('agendar')) { cb.checked = false; return; }
      ocupandoExtra.add(k); desenharExtras();
      try {
        const r = await segurar(k, d, h);
        if (r.ok && atual && atual.d === d) extras.set(k, { d, h, ate: r.ate, exame: $('exame').value });
        else { if (r.ok) liberar(k); toast(h + ': ' + r.msg + '.'); }
      } catch (e) { toast('Não foi possível reservar ' + h + '.'); }
      finally { ocupandoExtra.delete(k); desenharExtras(); }
    } else {
      extras.delete(k);
      desenharExtras();
      liberar(k);
    }
  });
  App.on('data', () => { if (atual && !(document.activeElement && document.activeElement.classList.contains('ex-exame'))) desenharExtras(); });

  function abrirNovo(k, d, h, ate) {
    if (!atual || atual.k !== k) extras.clear();
    atual = { k, d, h, ate };
    $('novoQuando').textContent = quandoTxt(d, h);
    $('erroNovo').textContent = '';
    const tick = () => {
      if (!atual) return;
      const r = Math.max(0, atual.ate - Date.now());
      $('contagem').textContent = r > 0
        ? `Horário segurado para você por ${Math.floor(r / 60000)}:${p2(Math.floor(r / 1000) % 60)}. Ninguém mais consegue usá-lo enquanto isso.`
        : 'O tempo de reserva acabou. Se ninguém pegou o horário, ainda dá para confirmar.';
    };
    tick();
    clearInterval(timerCont);
    timerCont = setInterval(tick, 1000);
    desenharExtras();
    if (!$('dlgNovo').open) $('dlgNovo').showModal();
    $('paciente').focus();
    App.emit('form-open', { container: $('anexosNovo'), key: k, date: d, time: h });
  }

  async function soltar() {
    const a = atual;
    const ex = [...extras.keys()];
    atual = null;
    extras.clear();
    desenharExtras();
    clearInterval(timerCont);
    if ($('dlgNovo').open) $('dlgNovo').close();
    App.emit('form-close');
    if (!App.db) return;
    for (const k of ex) liberar(k);
    if (a) liberar(a.k);
  }

  $('fNovo').addEventListener('submit', async ev => {
    ev.preventDefault();
    if (!atual) return;
    const a = atual;
    const pac = $('paciente').value.trim();
    if (!pac) { $('erroNovo').textContent = 'Informe o nome do paciente.'; return; }
    const btn = $('confirmar');
    btn.disabled = true;
    $('erroNovo').textContent = '';
    try {
      const alvos = [{ k: a.k, d: a.d, h: a.h, exame: $('exame').value }].concat([...extras.entries()].map(([k, x]) => ({ k, d: x.d, h: x.h, exame: x.exame || $('exame').value })))
        .sort((x, y) => x.h.localeCompare(y.h));
      const horas = alvos.map(x => x.h);
      const base = {
        status: 'booked', paciente: pac,
        exame: $('exame').value, telefone: $('telefone').value.trim(), obs: $('obs').value.trim(),
        solicitante: $('solicitante').value.trim(), executor: $('executor').value.trim(),
        situacao: SIT[$('situacao').value] ? $('situacao').value : 'a_confirmar',
        operador: operador(), operadorLogin: (App.sessao && App.sessao.login) || '', criadoEm: Date.now()
      };
      if (alvos.length > 1) { base.grupo = a.k; base.horarios = horas; }
      if (a.encaixe) base.encaixe = true;
      for (const f of App.extraCampos) Object.assign(base, f() || {});
      for (const key of Object.keys(base)) if (base[key] === undefined) delete base[key];
      const feitos = [], feitosEx = [], falhas = [];
      for (const x of alvos) {
        try {
          if (App.isBloqueado(x.d, x.h)) { falhas.push(x.h + ' (bloqueado)'); continue; }
          const ref = App.db.collection('slots').doc(x.k);
          if (!await trava(ref)) { falhas.push(x.h + ' (ocupado)'); continue; }
          const s = await ref.get(), c = s.exists ? s.data() : null, e = estado(c);
          if (e === 'res' || e === 'ag') { falhas.push(x.h + ' (' + ((c && c.operador) || 'outra pessoa') + ' pegou antes)'); continue; }
          await ref.set(Object.assign({ date: x.d, time: x.h }, base, { exame: x.exame }));
          feitos.push(x.h);
          feitosEx.push(x.h + ' ' + x.exame);
          extras.delete(x.k);
        } catch (e) { falhas.push(x.h); }
      }
      if (!feitos.length) { $('erroNovo').textContent = 'Nenhum horário foi agendado: ' + falhas.join(', ') + '. Escolha outro.'; return; }
      toast('Agendado: ' + pac + ' — ' + quandoTxt(a.d, feitos[0]) + (feitos.length > 1 ? ' (' + feitosEx.join(', ') + ')' : '') + (falhas.length ? '. Não foi possível: ' + falhas.join(', ') : ''));
      const sobra = [...extras.keys()];
      atual = null;
      extras.clear();
      clearInterval(timerCont);
      $('fNovo').reset();
      desenharExtras();
      $('dlgNovo').close();
      App.emit('form-close');
      for (const k of sobra) liberar(k);
    } catch (e) {
      $('erroNovo').textContent = 'Não foi possível salvar. Tente de novo.';
    } finally {
      btn.disabled = false;
    }
  });
  $('soltar').addEventListener('click', soltar);
  $('dlgNovo').addEventListener('cancel', ev => { ev.preventDefault(); soltar(); });

  // Detalhes
  function abrirVer(k, doc) {
    verK = k;
    $('verPac').textContent = doc.paciente || '';
    $('verQuando').textContent = quandoTxt(doc.date, doc.time);
    const linhas = [
      ['Agendado por', doc.operador || '—'],
      ['Em', doc.criadoEm ? new Date(doc.criadoEm).toLocaleString('pt-BR') : '—']
    ];
    desenharSituacao(k, doc);
    desenharTU(k, doc);
    desenharObs(k, doc);
    $('verDl').innerHTML = linhas.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('');
    $('erroVer').textContent = '';
    const c = $('cancelar');
    c.textContent = 'Cancelar agendamento';
    c.dataset.c = '';
    c.disabled = false;
    c.hidden = !pode('cancelar');
    if (!$('dlgVer').open) $('dlgVer').showModal();
    App.emit('details-open', { container: $('anexosVer'), key: k, doc });
  }

  // Todos os campos do agendamento editáveis, com histórico de quem alterou e o que mudou
  const CAMPOS = [
    { c: 'paciente', rot: 'Paciente', tipo: 'texto', max: 120, req: true },
    { c: 'exame', rot: 'Exame', tipo: 'exame' },
    { c: 'solicitante', rot: 'Médico solicitante', tipo: 'texto', max: 120 },
    { c: 'executor', rot: 'Médico executor', tipo: 'texto', max: 120, lista: 'listaMedicos' },
    { c: 'telefone', rot: 'Telefone', tipo: 'texto', max: 30 },
    { c: 'obs', rot: 'Observações', tipo: 'area', max: 1000, livre: true }
  ];
  App.CAMPOS_EDITAVEIS = CAMPOS;
  // Junta o histórico novo com o antigo (só da observação), do mais antigo para o mais novo
  App.historicoDe = doc => {
    const h = Array.isArray(doc.historico) ? doc.historico.slice() : [];
    for (const o of (Array.isArray(doc.obsHistorico) ? doc.obsHistorico : [])) {
      if (!h.some(x => x.em === o.em)) h.push({ em: o.em, por: o.por, login: o.login, campos: [{ campo: 'obs', rotulo: 'Observações', de: o.de, para: o.para }] });
    }
    return h.sort((a, b) => (a.em || 0) - (b.em || 0));
  };
  const quandoH = t => t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

  function desenharObs(k, doc) {
    const box = $('obsVer');
    const podeTudo = pode('agendar'), podeObs = podeTudo || pode('anexar');
    const hist = App.historicoDe(doc);
    const opcoesExame = () => {
      const ops = [...$('exame').options].map(o => o.value);
      if (doc.exame && !ops.includes(doc.exame)) ops.unshift(doc.exame);
      return ops.map(v => `<option${v === doc.exame ? ' selected' : ''}>${esc(v)}</option>`).join('');
    };
    const campoHtml = f => {
      const ed = f.livre ? podeObs : podeTudo, ro = ed ? '' : ' disabled';
      const id = 'ed_' + f.c;
      if (f.tipo === 'exame') return `<label>${f.rot}<select id="${id}" data-c="${f.c}"${ro}>${opcoesExame()}</select></label>`;
      if (f.tipo === 'area') return `<label class="larga">${f.rot}<textarea id="${id}" data-c="${f.c}" maxlength="${f.max}"${ed ? '' : ' readonly'}></textarea></label>`;
      return `<label>${f.rot}<input id="${id}" data-c="${f.c}" maxlength="${f.max}" autocomplete="off"${f.lista ? ` list="${f.lista}"` : ''}${ed ? '' : ' readonly'}></label>`;
    };
    const ult = hist[hist.length - 1];
    const resumo = h => h.campos.map(x => `${esc(x.rotulo || x.campo)}: "${esc(x.de || '(vazio)')}" → "${esc(x.para || '(vazio)')}"`).join('; ');
    box.innerHTML = `<div id="edWrap" style="display:grid;gap:8px"><p class="ed-tit">Dados do agendamento</p><div class="ed-grade">${CAMPOS.map(campoHtml).join('')}</div>` +
      (podeObs ? `<div class="obs-acoes"><button type="button" id="obsSalvar" disabled>Salvar alterações</button><small id="obsMsg"></small></div>` : '') +
      (ult ? `<p class="ed-ult"><b>Última edição:</b> ${esc(ult.por || 'alguém')} em ${esc(quandoH(ult.em))} — ${resumo(ult)}</p>` : '') +
      (hist.length ? `<details><summary>Histórico de edições (${hist.length})</summary><ol>${hist.slice().reverse().map(h =>
        `<li><span>${esc(quandoH(h.em))} · ${esc(h.por || 'alguém')}</span>${h.campos.map(x =>
          `<q><b>${esc(x.rotulo || x.campo)}</b> — antes: ${esc(x.de || '(vazio)')}<br>depois: ${esc(x.para || '(vazio)')}</q>`).join('')}</li>`).join('')}</ol></details>` : '') + '</div>';
    for (const f of CAMPOS) { const el = $('ed_' + f.c); if (el && f.tipo !== 'exame') el.value = doc[f.c] || ''; }
    if (!podeObs) return;
    const b = $('obsSalvar');
    const mudados = () => CAMPOS.filter(f => { const el = $('ed_' + f.c); return el && !el.disabled && !el.readOnly && el.value.trim() !== String(doc[f.c] || '').trim(); });
    const wrap = $('edWrap');
    wrap.addEventListener('input', () => { const m = mudados(); b.disabled = !m.length; $('obsMsg').textContent = m.length ? 'Alterações não salvas: ' + m.map(f => f.rot).join(', ') : ''; });
    wrap.addEventListener('change', () => wrap.dispatchEvent(new Event('input')));
    b.addEventListener('click', async () => {
      const m = mudados();
      if (!m.length) return;
      if (m.some(f => f.req && !$('ed_' + f.c).value.trim())) { $('obsMsg').textContent = 'O nome do paciente não pode ficar vazio.'; return; }
      b.disabled = true; $('obsMsg').textContent = 'Salvando…';
      try {
        const ref = App.db.collection('slots').doc(k);
        const s0 = await ref.get();
        if (!s0.exists || s0.data().status !== 'booked') { $('obsMsg').textContent = 'Este agendamento não existe mais.'; return; }
        const atualDoc = s0.data(), patch = {}, campos = [];
        for (const f of m) {
          const novo = $('ed_' + f.c).value.trim(), antigo = String(atualDoc[f.c] || '');
          if (novo === antigo.trim()) continue;
          patch[f.c] = novo;
          campos.push({ campo: f.c, rotulo: f.rot, de: antigo, para: novo });
        }
        if (!campos.length) { $('obsMsg').textContent = 'Nada mudou.'; return; }
        const agora = Date.now();
        const historico = (Array.isArray(atualDoc.historico) ? atualDoc.historico : [])
          .concat([{ em: agora, por: operador(), login: (App.sessao && App.sessao.login) || '', campos }]).slice(-100);
        Object.assign(patch, { historico, editadoPor: operador(), editadoEm: agora });
        await ref.update(patch);
        toast('Alterações salvas: ' + campos.map(x => x.rotulo).join(', ') + '.');
        const novoDoc = Object.assign({}, atualDoc, patch);
        if (patch.paciente) $('verPac').textContent = patch.paciente;
        desenharObs(k, novoDoc);
      } catch (e) {
        $('obsMsg').textContent = 'Não foi possível salvar. Tente de novo.';
        b.disabled = false;
      }
    });
  }

  function desenharSituacao(k, doc) {
    const atualS = sitDe(doc), pd = pode('agendar');
    const quem = doc.situacaoPor ? ` (por ${esc(doc.situacaoPor)}${doc.situacaoEm ? ', ' + new Date(doc.situacaoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''})` : '';
    $('sitVer').innerHTML = `<b>Situação${quem}</b>` + Object.entries(SIT).map(([v, t]) =>
      `<button type="button" class="st-${v}" data-sit="${v}" aria-pressed="${v === atualS}"${pd ? '' : ' disabled'}>${t}</button>`).join('');
  }

  $('sitVer').addEventListener('click', async e => {
    const b = e.target.closest('button[data-sit]');
    if (!b || !verK || !pode('agendar') || b.getAttribute('aria-pressed') === 'true') return;
    const v = b.dataset.sit, ref = App.db.collection('slots').doc(verK);
    $('erroVer').textContent = '';
    for (const x of $('sitVer').querySelectorAll('button')) x.disabled = true;
    try {
      const s = await ref.get();
      if (!s.exists || s.data().status !== 'booked') { $('erroVer').textContent = 'Este agendamento não existe mais.'; return; }
      const d0 = s.data(), agoraS = Date.now();
      const historico = (Array.isArray(d0.historico) ? d0.historico : []).concat([{ em: agoraS, por: operador(), login: (App.sessao && App.sessao.login) || '',
        campos: [{ campo: 'situacao', rotulo: 'Situação', de: SIT[sitDe(d0)], para: SIT[v] }] }]).slice(-100);
      await ref.update({ situacao: v, situacaoEm: agoraS, situacaoPor: operador(), historico });
      const novo = Object.assign({}, d0, { situacao: v, situacaoEm: agoraS, situacaoPor: operador(), historico });
      desenharObs(verK, novo);
      desenharSituacao(verK, novo);
      toast('Situação: ' + SIT[v]);
    } catch (err) {
      $('erroVer').textContent = 'Não foi possível mudar a situação.';
      desenharSituacao(verK, App.slots.get(verK) || {});
    }
  });

  // Transferido para o Unimed 24h: botão liga/desliga, separado da situação
  function desenharTU(k, doc) {
    const on = !!doc.transfUnimed, pd = pode('agendar');
    const quem = on && doc.transfUnimedPor ? ` — por ${esc(doc.transfUnimedPor)}${doc.transfUnimedEm ? ', ' + new Date(doc.transfUnimedEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}` : '';
    $('tuVer').innerHTML = `<button type="button" id="tuBtn" aria-pressed="${on}"${pd ? '' : ' disabled'}><span class="tu">${TU_SVG}U24h</span> ${on ? 'Transferido para o Unimed 24 horas' : 'Marcar como transferido para o Unimed 24 horas'}</button>` +
      `<small>${on ? 'Já foi passado para o outro sistema' + quem + '. Toque para desmarcar.' : 'Use depois de passar o agendamento para o software do Unimed 24 horas.'}</small>`;
  }

  $('tuVer').addEventListener('click', async e => {
    const b = e.target.closest('#tuBtn');
    if (!b || !verK || !pode('agendar')) return;
    const ref = App.db.collection('slots').doc(verK);
    $('erroVer').textContent = '';
    b.disabled = true;
    try {
      const s = await ref.get();
      if (!s.exists || s.data().status !== 'booked') { $('erroVer').textContent = 'Este agendamento não existe mais.'; return; }
      const d0 = s.data(), v = !d0.transfUnimed, agoraT = Date.now();
      const historico = (Array.isArray(d0.historico) ? d0.historico : []).concat([{ em: agoraT, por: operador(), login: (App.sessao && App.sessao.login) || '',
        campos: [{ campo: 'transfUnimed', rotulo: 'Transferido Unimed 24h', de: d0.transfUnimed ? 'Sim' : 'Não', para: v ? 'Sim' : 'Não' }] }]).slice(-100);
      const patch = { transfUnimed: v, transfUnimedEm: agoraT, transfUnimedPor: operador(), historico };
      await ref.update(patch);
      const novo = Object.assign({}, d0, patch);
      desenharTU(verK, novo);
      desenharObs(verK, novo);
      toast(v ? 'Marcado: transferido para o Unimed 24h.' : 'Marca de transferência para o Unimed 24h retirada.');
    } catch (err) {
      $('erroVer').textContent = 'Não foi possível salvar a transferência.';
      desenharTU(verK, App.slots.get(verK) || {});
    }
  });

  // Cancela um agendamento guardando um registro em "cancelamentos" (para os relatórios)
  App.cancelarAgendamento = async key => {
    const ref = App.db.collection('slots').doc(key);
    const s = await ref.get();
    const d = s.exists ? s.data() : null;
    if (d && d.status === 'booked') {
      const sess = App.sessao || {};
      await App.db.collection('cancelamentos').doc(key + '_' + Date.now()).set({
        date: d.date, time: d.time, paciente: d.paciente || '', exame: d.exame || '', telefone: d.telefone || '',
        solicitante: d.solicitante || '', executor: d.executor || '', situacao: sitDe(d),
        operador: d.operador || '', operadorLogin: d.operadorLogin || '', criadoEm: d.criadoEm || null,
        canceladoPor: operador(), canceladoLogin: sess.login || '', canceladoEm: Date.now()
      });
    }
    await ref.delete();
  };

  App.abrirDetalhes = async key => {
    let doc = App.slots.get(key);
    if (!doc && App.db) {
      try {
        const s = await App.db.collection('slots').doc(key).get();
        doc = s.exists ? s.data() : null;
      } catch (e) {}
    }
    if (doc && doc.status === 'booked') { abrirVer(key, doc); return true; }
    toast('Este horário não está agendado.');
    return false;
  };

  $('fechar').addEventListener('click', () => $('dlgVer').close());
  $('cancelar').addEventListener('click', async () => {
    const b = $('cancelar');
    if (!pode('cancelar')) return;
    if (!b.dataset.c) { b.dataset.c = '1'; b.textContent = 'Toque de novo para cancelar'; return; }
    b.disabled = true;
    try {
      await App.cancelarAgendamento(verK);
      $('dlgVer').close();
      toast('Agendamento cancelado; o horário voltou a ficar livre.');
    } catch (e) {
      $('erroVer').textContent = 'Não foi possível cancelar.';
    } finally {
      b.disabled = false;
    }
  });

  // Navegação
  function atualizar() {
    marcarVisao();
    assinarSlots();
    render();
  }

  function mover(s) {
    const x = App.ref;
    if (App.view === 'dia') {
      let y = new Date(x.getFullYear(), x.getMonth(), x.getDate());
      do { y = addDias(y, s); } while (!diaUtil(y));
      App.ref = y;
    } else if (App.view === 'semana') {
      App.ref = addDias(x, 7 * s);
    } else {
      App.ref = new Date(x.getFullYear(), x.getMonth() + s, 1);
    }
    atualizar();
  }

  $('ant').addEventListener('click', () => mover(-1));
  $('prox').addEventListener('click', () => mover(1));
  $('hoje').addEventListener('click', () => { App.ref = ancora(); atualizar(); });
  $('vDia').addEventListener('click', () => { App.view = 'dia'; atualizar(); });
  $('vSemana').addEventListener('click', () => { App.view = 'semana'; atualizar(); });
  $('vMes').addEventListener('click', () => { App.view = 'mes'; atualizar(); });

  $('vista').addEventListener('click', e => {
    const m = e.target.closest('button.mc');
    if (m) { App.ref = parse(m.dataset.dia); App.view = 'dia'; atualizar(); return; }
    const en = e.target.closest('button.enc');
    if (en) { App.abrirDetalhes(en.dataset.ek); return; }
    const b = e.target.closest('button.c');
    if (b && !b.disabled) clicar(b);
  });

  // Diálogo "Encaixe": data e hora livres dentro do expediente
  const dlgEnc = document.createElement('dialog');
  dlgEnc.id = 'dlgEnc';
  dlgEnc.innerHTML = `<form method="dialog" id="fEnc">
    <div class="dh"><h2>Novo encaixe</h2><p>Agendamento extra em qualquer horário entre ${INI_EXP} e ${FIM_EXP}, mesmo que o horário da grade já esteja ocupado.</p></div>
    <div class="db">
      <label>Data <input type="date" id="encData" required></label>
      <label>Horário <input type="time" id="encHora" min="${INI_EXP}" max="${FIM_EXP}" step="60" required></label>
      <p class="err" id="encErro"></p>
    </div>
    <div class="acoes"><button type="button" class="btn" id="encCancelar">Cancelar</button><button type="submit" class="btn pri">Continuar</button></div>
  </form>`;
  document.body.append(dlgEnc);
  $('encCancelar').addEventListener('click', () => dlgEnc.close());
  $('btnEncaixe').addEventListener('click', () => {
    if (!pode('agendar')) { toast('Seu usuário pode consultar a agenda, mas não agendar.'); return; }
    $('encData').value = ymd(App.ref);
    $('encHora').value = '';
    $('encErro').textContent = '';
    dlgEnc.showModal();
    $('encHora').focus();
  });
  $('fEnc').addEventListener('submit', ev => {
    ev.preventDefault();
    const d = $('encData').value, h = $('encHora').value, err = $('encErro');
    err.textContent = '';
    if (!d || !h) { err.textContent = 'Informe a data e o horário.'; return; }
    const dia = parse(d).getDay();
    if (dia === 0 || dia === 6) { err.textContent = 'Encaixes só em dias úteis.'; return; }
    if (h < INI_EXP || h > FIM_EXP) { err.textContent = `O horário precisa estar entre ${INI_EXP} e ${FIM_EXP}.`; return; }
    const bq = App.isBloqueado(d, null);
    if (bq) { err.textContent = 'Este dia está bloqueado: ' + bq + '.'; return; }
    if (ehPassado(d, h, new Date())) { err.textContent = 'Este horário já passou.'; return; }
    if (!App.db) { err.textContent = 'A agenda não está conectada.'; return; }
    dlgEnc.close();
    const k = d + '_' + h.replace(':', '') + '_e' + Date.now().toString(36);
    extras.clear();
    abrirNovo(k, d, h, Date.now() + HOLD);
    atual.encaixe = true;
    desenharExtras();
    $('novoQuando').textContent = 'Encaixe — ' + quandoTxt(d, h);
  });

  addEventListener('pagehide', () => { if (atual || extras.size) soltar(); });
  setInterval(render, 30000);

  // Inicialização
  async function iniciar() {
    if (document.readyState === 'loading') await new Promise(r => addEventListener('DOMContentLoaded', r, { once: true }));
    aviso('Conectando à agenda…');
    if (window.AGENDA_SUPABASE && window.AgendaSupabase) {
      try { await window.AgendaSupabase.instalar(window.AGENDA_SUPABASE); }
      catch (e) { document.body.classList.remove('travado'); aviso('Não foi possível conectar ao banco da agenda: ' + ((e && e.message) || e)); return; }
    }
    const t = setTimeout(() => aviso('A agenda compartilhada não respondeu. Abra pela página do artefato, conectado à sua conta.'), 15000);
    const use = async n => {
      try { return window.claude && window.claude.use ? await window.claude.use(n) : null; } catch (e) { return null; }
    };
    App.db = await use('db');
    App.assets = await use('assets');
    App.user = await use('user');
    App.downloads = await use('downloads');
    clearTimeout(t);

    let adm = false, dono = false;
    try { adm = !!(await App.user?.canEdit?.()); } catch (e) {}
    try { dono = !!(await App.user?.isOwner?.()); } catch (e) {}
    App.plataformaAdmin = adm || dono;
    App.plataformaDono = dono;
    App.isAdmin = App.plataformaAdmin;
    if (App.db && App.autenticar) {
      aviso('');
      await App.autenticar();
      App.isAdmin = App.pode('admin');
    }

    if (!App.db) {
      aviso('A agenda compartilhada não está disponível nesta visualização. Abra o link do artefato conectado à sua conta.');
    } else {
      aviso('');
      assinarBloqueios();
      assinarSlots();
    }
    pronto = true;
    App.emit('ready', App);
  }

  // Tema claro/escuro (preferência de cada pessoa, neste navegador)
  function aplicarTema(t) {
    const esc_ = t === 'escuro';
    document.documentElement.classList.toggle('escuro', esc_);
    const b = $('btnTema');
    if (b) { b.textContent = esc_ ? 'Tela clara' : 'Tela escura'; b.setAttribute('aria-pressed', String(esc_)); }
    const lg = document.querySelector('.marca .logo');
    if (lg) lg.src = esc_ ? 'logo-branco.svg' : 'logo-cor.svg';
  }
  let tema = 'claro';
  try { tema = localStorage.getItem('agTC.tema') === 'escuro' ? 'escuro' : 'claro'; } catch (e) {}
  aplicarTema(tema);
  $('btnTema').addEventListener('click', () => {
    tema = tema === 'escuro' ? 'claro' : 'escuro';
    try { localStorage.setItem('agTC.tema', tema); } catch (e) {}
    aplicarTema(tema);
  });

  App.util.toast = toast;
  render();
  iniciar();
})();
