/* Triagem (checklist) do paciente: quadro lateral no "Novo agendamento" e
   editável nos detalhes do agendamento. Grava em slots/{chave}.triagem:
   { alergiaContraste, diabetes, metformina, gravidez, irc, renal65, creatinina, creatininaData, alergiaAlimentar, contrastadoAntes, oncologico,
     hipertensao, controlado, controladoQual, guia } — valores 'sim' | 'nao' | ... | '' */
(function () {
  const App = window.App;
  if (!App) return;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const SN = [['sim', 'Sim'], ['nao', 'Não']];

  // alerta: respostas que pedem atenção (ficam destacadas)
  const PERGUNTAS = [
    { c: 'alergiaContraste', t: 'Teve alergia a contraste iodado em algum exame anterior?', ops: SN, alerta: ['sim'] },
    { c: 'diabetes', t: 'É diabético?', ops: SN, alerta: ['sim'] },
    { c: 'metformina', t: 'Faz uso de metformina?', ops: SN, alerta: ['sim'] },
    { c: 'gravidez', t: 'Há possível suspeita de gravidez?', ops: SN, alerta: ['sim'] },
    { c: 'irc', t: 'É insuficiente renal crônico? Faz diálise?', ops: [['nao', 'Não'], ['sem_dialise', 'Sim, sem diálise'], ['dialise', 'Sim, faz diálise']], alerta: ['sem_dialise', 'dialise'] },
    { c: 'renal65', t: 'Tem problema renal ou mais de 65 anos?', ops: SN, alerta: ['sim'] },
    { c: 'creatinina', t: 'Tem exame de creatinina atual (até 3 meses)?', ops: SN, qual: 'creatininaData', qualRot: 'Data do exame', qualTipo: 'date',
      nota: 'Orientação: paciente com problema renal ou acima de 65 anos deve trazer creatinina de até 3 meses.' },
    { c: 'alergiaAlimentar', t: 'Tem alergia a algum alimento ou a frutos do mar?', ops: SN, alerta: ['sim'] },
    { c: 'contrastadoAntes', t: 'Já realizou algum exame contrastado?', ops: SN },
    { c: 'oncologico', t: 'É exame oncológico?', ops: SN },
    { c: 'hipertensao', t: 'Tem pressão alta?', ops: SN, alerta: ['sim'] },
    { c: 'controlado', t: 'Faz uso de medicamento controlado?', ops: SN, qual: 'controladoQual' },
    { c: 'guia', t: 'Tem guia autorizada?', ops: SN, alerta: ['nao'] }
  ];
  App.TRIAGEM = PERGUNTAS;

  const limpa = t => {
    const o = {};
    // agendamentos antigos: diabetes e metformina eram uma pergunta só
    if (t && (t.diabetes === 'diabetico' || t.diabetes === 'metformina')) {
      t = Object.assign({}, t, t.diabetes === 'metformina' ? { diabetes: '', metformina: t.metformina || 'sim' } : { diabetes: 'sim' });
    }
    for (const p of PERGUNTAS) {
      const v = t && t[p.c];
      o[p.c] = p.ops.some(([x]) => x === v) ? v : '';
      if (p.qual) {
        let x = o[p.c] === 'sim' ? String((t && t[p.qual]) || '').trim().slice(0, 120) : '';
        if (p.qualTipo === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(x)) x = '';
        o[p.qual] = x;
      }
    }
    return o;
  };
  const rotulo = (p, v) => (p.ops.find(([x]) => x === v) || [, ''])[1];
  const brData = x => x ? x.split('-').reverse().join('/') : '';
  const extraTxt = (p, t) => p.qual && t[p.qual] ? ' (' + (p.qualTipo === 'date' ? brData(t[p.qual]) : t[p.qual]) + ')' : '';
  // Creatinina com mais de 3 meses na data de hoje
  const creatVelha = d => {
    if (!d) return false;
    const lim = new Date(); lim.setHours(0, 0, 0, 0); lim.setMonth(lim.getMonth() - 3);
    const [a, m, dd] = d.split('-').map(Number);
    return new Date(a, m - 1, dd) < lim;
  };
  App.triagemTexto = t => {
    if (!t) return '';
    return PERGUNTAS.filter(p => t[p.c]).map(p => p.t.replace(/\?$/, '') + ': ' + rotulo(p, t[p.c]) + extraTxt(p, t)).join('; ');
  };

  // Desenha o checklist dentro de "box"; nome único por caixa para os rádios
  let seq = 0;
  function montar(box, valores, editavel, aoMudar) {
    const v = limpa(valores), id = 'tg' + (++seq);
    box.innerHTML = PERGUNTAS.map(p => {
      const opts = p.ops.map(([x, r]) => `<label class="tg-op"><input type="radio" name="${id}_${p.c}" value="${x}"${v[p.c] === x ? ' checked' : ''}${editavel ? '' : ' disabled'}><span>${r}</span></label>`).join('');
      const qual = p.qual ? `<label class="tg-qual"${v[p.c] === 'sim' ? '' : ' hidden'}>${esc(p.qualRot || 'Qual?')}<input type="${p.qualTipo || 'text'}" data-qual="${p.qual}" maxlength="120" autocomplete="off" value="${esc(v[p.qual])}"${editavel ? '' : ' readonly'}></label>` : '';
      const nota = p.nota ? `<small class="tg-nota">${esc(p.nota)}</small>` : '';
      return `<fieldset class="tg-q" data-c="${p.c}"><legend>${esc(p.t)}</legend>${nota}<div class="tg-ops">${opts}</div>${qual}<small class="tg-aviso" hidden></small></fieldset>`;
    }).join('');
    const marcar = () => {
      for (const p of PERGUNTAS) {
        const fs = box.querySelector(`fieldset[data-c="${p.c}"]`);
        const r = fs.querySelector('input:checked'), val = r ? r.value : '';
        fs.classList.toggle('tg-alerta', !!(p.alerta && p.alerta.includes(val)));
        fs.classList.toggle('tg-ok', !!val && !(p.alerta && p.alerta.includes(val)));
        const q = fs.querySelector('.tg-qual');
        if (q) q.hidden = val !== 'sim';
      }
      // Creatinina: exigida para problema renal / acima de 65 anos e precisa ter até 3 meses
      const fsC = box.querySelector('fieldset[data-c="creatinina"]'), fsR = box.querySelector('fieldset[data-c="renal65"]');
      if (fsC) {
        const rC = fsC.querySelector('input:checked'), vC = rC ? rC.value : '';
        const fsI = box.querySelector('fieldset[data-c="irc"]');
        const risco = !!((fsR && fsR.querySelector('input[value="sim"]:checked')) || (fsI && fsI.querySelector('input:checked:not([value="nao"])')));
        const dt = fsC.querySelector('[data-qual]'), av = fsC.querySelector('.tg-aviso');
        let msg = '';
        if (vC === 'sim' && dt && creatVelha(dt.value)) msg = 'Exame com mais de 3 meses: pedir uma creatinina nova.';
        else if (risco && vC !== 'sim') msg = 'Paciente com problema renal ou acima de 65 anos: precisa de creatinina de até 3 meses.';
        av.textContent = msg; av.hidden = !msg;
        if (msg) { fsC.classList.add('tg-alerta'); fsC.classList.remove('tg-ok'); }
        else if (vC === 'nao') { fsC.classList.remove('tg-alerta'); fsC.classList.add('tg-ok'); }
      }
    };
    marcar();
    box.oninput = box.onchange = () => { marcar(); aoMudar && aoMudar(); };
    // tocar de novo numa resposta marcada desmarca (volta a "sem resposta")
    box.onclick = e => {
      const r = e.target.closest('input[type=radio]');
      if (!r || !editavel) return;
      if (r.dataset.era === '1') { r.checked = false; r.dataset.era = ''; marcar(); aoMudar && aoMudar(); }
      for (const x of box.querySelectorAll(`input[name="${r.name}"]`)) x.dataset.era = x.checked ? '1' : '';
    };
    for (const x of box.querySelectorAll('input[type=radio]')) x.dataset.era = x.checked ? '1' : '';
  }
  function ler(box) {
    const o = {};
    for (const p of PERGUNTAS) {
      const fs = box.querySelector(`fieldset[data-c="${p.c}"]`);
      const r = fs && fs.querySelector('input:checked');
      o[p.c] = r ? r.value : '';
      if (p.qual) { const q = fs && fs.querySelector('[data-qual]'); o[p.qual] = q ? q.value : ''; }
    }
    return limpa(o);
  }
  const vazia = t => !PERGUNTAS.some(p => t[p.c]);

  // ---------- Quadro lateral no "Novo agendamento" ----------
  const form = $('fNovo'), db = form && form.querySelector('.db');
  let boxNovo = null;
  if (db) {
    const corpo = document.createElement('div');
    corpo.className = 'novo-corpo';
    db.parentNode.insertBefore(corpo, db);
    const aside = document.createElement('aside');
    aside.className = 'triagem';
    aside.setAttribute('aria-label', 'Triagem do paciente');
    aside.innerHTML = '<h3>Triagem do paciente</h3><p class="tg-dica">Marque Sim ou Não. Toque de novo para desmarcar.</p><div id="triagemNovo"></div>';
    corpo.append(db, aside);
    $('dlgNovo').classList.add('com-triagem');
    boxNovo = $('triagemNovo');
    montar(boxNovo, {}, true);
  }
  if (!App.extraCampos) App.extraCampos = [];
  App.extraCampos.push(() => {
    if (!boxNovo) return {};
    const t = ler(boxNovo);
    return vazia(t) ? {} : { triagem: t };
  });
  App.on('form-open', () => { if (boxNovo && !$('paciente').value) montar(boxNovo, {}, true); });
  App.on('form-close', () => { if (boxNovo) montar(boxNovo, {}, true); });

  // ---------- Nos detalhes do agendamento ----------
  App.on('details-open', p => desenharVer(p.key, p.doc || {}));
  function desenharVer(key, doc) {
    const anexos = $('anexosVer');
    let box = $('triagemVer');
    if (!box) {
      box = document.createElement('section');
      box.id = 'triagemVer';
      box.className = 'triagem tg-ver';
      anexos.parentNode.insertBefore(box, anexos);
    }
    const ed = !App.pode || App.pode('agendar');
    const t0 = limpa(doc.triagem);
    const quem = doc.triagemPor ? `<small class="tg-dica">Última alteração: ${esc(doc.triagemPor)}${doc.triagemEm ? ', ' + new Date(doc.triagemEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}</small>` : '';
    box.innerHTML = `<h3>Triagem do paciente</h3>${quem}<div class="tg-lista"></div>` +
      (ed ? '<div class="obs-acoes"><button type="button" class="tg-salvar" disabled>Salvar triagem</button><small class="tg-msg"></small></div>' : '');
    const lista = box.querySelector('.tg-lista'), btn = box.querySelector('.tg-salvar'), msg = box.querySelector('.tg-msg');
    const mudou = () => JSON.stringify(ler(lista)) !== JSON.stringify(t0);
    montar(lista, t0, ed, () => { if (btn) { btn.disabled = !mudou(); msg.textContent = mudou() ? 'Triagem alterada, não salva.' : ''; } });
    if (!btn) return;
    btn.addEventListener('click', async () => {
      const novo = ler(lista);
      btn.disabled = true; msg.textContent = 'Salvando…';
      try {
        const ref = App.db.collection('slots').doc(key);
        const s = await ref.get();
        if (!s.exists || s.data().status !== 'booked') { msg.textContent = 'Este agendamento não existe mais.'; return; }
        const d0 = s.data(), antes = limpa(d0.triagem), campos = [];
        for (const q of PERGUNTAS) {
          const a = rotulo(q, antes[q.c]) + extraTxt(q, antes);
          const b = rotulo(q, novo[q.c]) + extraTxt(q, novo);
          if (a !== b) campos.push({ campo: 'triagem.' + q.c, rotulo: 'Triagem — ' + q.t, de: a, para: b });
        }
        if (!campos.length) { msg.textContent = 'Nada mudou.'; return; }
        const agora = Date.now(), por = (App.sessao && App.sessao.nome) || 'Sem nome';
        const historico = (Array.isArray(d0.historico) ? d0.historico : [])
          .concat([{ em: agora, por, login: (App.sessao && App.sessao.login) || '', campos }]).slice(-100);
        await ref.update({ triagem: novo, triagemPor: por, triagemEm: agora, historico });
        App.util.toast('Triagem salva.');
        desenharVer(key, Object.assign({}, d0, { triagem: novo, triagemPor: por, triagemEm: agora, historico }));
      } catch (e) {
        msg.textContent = 'Não foi possível salvar. Tente de novo.';
        btn.disabled = false;
      }
    });
  }
})();
