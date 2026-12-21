/* Painel de administração da Agenda de tomografia.
 * Visível só para App.isAdmin (decidido pela plataforma; sem login próprio).
 * Depende apenas do CONTRATO: App.on, App.isAdmin, App.db, App.bloqueios,
 * App.horarios, App.util, App.abrirDetalhes. */
{
  // ---------- utilitários ----------
  const $ = (id) => document.getElementById(id);
  const hoje = () => App.util.ymd(new Date());
  const semAcento = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const brData = (s) => { const [y, m, d] = String(s).split('-'); return `${d}/${m}/${y}`; };
  const diaDaSemana = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getDay(); };
  const chaveBloqueio = (date, time) => (time ? `${date}_${time.replace(':', '')}` : date);
  const operador = () => { const o = $('operador'); return (o && o.value && o.value.trim()) || 'Administrador'; };

  const el = (tag, props, ...kids) => {
    const n = document.createElement(tag);
    if (props) for (const k of Object.keys(props)) {
      const v = props[k];
      if (k === 'text') n.textContent = v;
      else if (k === 'on') for (const ev of Object.keys(v)) n.addEventListener(ev, v[ev]);
      else n.setAttribute(k, v);
    }
    for (const c of kids) if (c != null && c !== false) n.append(c);
    return n;
  };
  const th = (t) => el('th', { text: t });
  const td = (v) => el('td', { text: v == null ? '' : String(v) });

  const msgErro = (e) => (e && e.code === 'invalid_argument')
    ? 'Sem permissão para esta ação.'
    : ((e && e.message) || 'Erro inesperado. Tente novamente.');
  const mostraMsg = (box, msg) => { box.textContent = msg || ''; box.hidden = !msg; };

  // Remoção em dois cliques: o botão muda para textoConfirma; o segundo clique executa.
  function confirmarDuplo(btn, textoConfirma, acao) {
    if (!btn.dataset.rot) btn.dataset.rot = btn.textContent;
    clearTimeout(btn._t);
    if (btn.dataset.conf !== '1') {
      btn.dataset.conf = '1';
      btn.textContent = textoConfirma;
      btn._t = setTimeout(() => { btn.dataset.conf = ''; btn.textContent = btn.dataset.rot; }, 4000);
      return;
    }
    btn.dataset.conf = '';
    btn.textContent = btn.dataset.rot;
    acao();
  }

  // ---------- estilos ----------
  if (!$('admStyle')) {
    const st = el('style', { id: 'admStyle' });
    st.textContent = `
#admDlg [hidden]{display:none!important}
#admDlg .adm-tabs{display:flex;gap:4px;border-bottom:1px solid var(--line);margin-bottom:12px;flex-wrap:wrap}
#admDlg .adm-tab{background:none;border:0;padding:8px 12px;cursor:pointer;color:var(--mut);font:inherit;border-bottom:2px solid transparent;margin-bottom:-1px}
#admDlg .adm-tab[aria-selected="true"]{color:var(--teal);border-bottom-color:var(--teal);font-weight:600}
#admDlg .adm-sec{margin:0 0 14px}
#admDlg .adm-sec h3{font-size:14px;margin:0 0 8px;color:var(--ink)}
#admDlg .adm-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;align-items:end}
#admDlg .adm-l{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--mut)}
#admDlg .adm-l input,#admDlg .adm-l select{font:inherit;font-size:14px;padding:6px;border:1px solid var(--line);border-radius:6px;color:var(--ink);background:#fff}
#admDlg .adm-tbl{width:100%;border-collapse:collapse;font-size:13px}
#admDlg .adm-tbl th,#admDlg .adm-tbl td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:middle}
#admDlg .adm-tbl th{color:var(--mut);font-weight:600;font-size:12px}
#admDlg .adm-wrap{overflow-x:auto}
#admDlg .adm-vazio{color:var(--mut);font-size:13px;padding:10px 0}
#admDlg .adm-tot{font-size:13px;color:var(--mut);margin:6px 0}
#admDlg .adm-sm{font-size:12px;padding:4px 8px}
#admDlg .adm-txt{color:var(--ink);font-size:14px;line-height:1.5}
#admDlg .adm-txt p{margin:0 0 10px}
#admDlg .rel-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px;margin:12px 0}
#admDlg .rel-card{border:1px solid var(--line);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:2px}
#admDlg .rel-card b{font-size:26px;line-height:1.1;color:var(--ink)}
#admDlg .rel-card span{font-size:12px;color:var(--mut)}
#admDlg .rel-barra{height:8px;border-radius:4px;background:var(--teal);min-width:2px}
#admDlg details{margin:10px 0}#admDlg summary{cursor:pointer;font-weight:600;font-size:14px;padding:6px 0}
`;
    document.head.append(st);
  }

  // ---------- estado e diálogo ----------
  const estado = { aba: 'bloq', dia: hoje(), agendamentos: [] };
  let ui = null;
  const fechaDlg = () => { const d = $('admDlg'); if (d && d.open) d.close(); };

  function criaDialogo() {
    const dlg = el('dialog', {
      id: 'admDlg',
      class: 'dialog',
      'aria-labelledby': 'admTitulo',
      style: 'max-width:720px;width:calc(100% - 24px)'
    });

    // ===== Aba 1: Bloqueios =====
    const pBloq = el('div', { role: 'tabpanel' });
    const errB = el('div', { class: 'err' }); errB.hidden = true;
    const inData = el('input', { type: 'date', 'aria-label': 'Data do bloqueio' });
    const selTipo = el('select', { 'aria-label': 'Tipo de bloqueio' },
      el('option', { value: 'dia', text: 'Dia inteiro' }),
      el('option', { value: 'hora', text: 'Um horário' }));
    const selHora = el('select', { 'aria-label': 'Horário do bloqueio' },
      ...App.horarios.map((h) => el('option', { value: h, text: h })));
    const boxHora = el('label', { class: 'adm-l' }, 'Horário', selHora);
    boxHora.hidden = true;
    selTipo.addEventListener('change', () => { boxHora.hidden = selTipo.value !== 'hora'; });
    const inMotivo = el('input', { type: 'text', maxlength: '120', placeholder: 'ex.: Feriado municipal' });
    const btnBloq = el('button', { class: 'btn pri', type: 'button', text: 'Bloquear' });
    const listaB = el('div', { class: 'adm-wrap' });

    pBloq.append(
      el('section', { class: 'adm-sec' },
        el('h3', { text: 'Novo bloqueio' }),
        el('div', { class: 'adm-grid' },
          el('label', { class: 'adm-l' }, 'Data', inData),
          el('label', { class: 'adm-l' }, 'Bloquear', selTipo),
          boxHora,
          el('label', { class: 'adm-l' }, 'Motivo', inMotivo),
          btnBloq),
        errB),
      el('section', { class: 'adm-sec' },
        el('h3', { text: 'Bloqueios de hoje e futuros' }),
        listaB));

    function renderBloq() {
      const t = hoje();
      const itens = [...App.bloqueios.entries()]
        .map(([k, v]) => ({ k, date: v.date, time: v.time || null, motivo: v.motivo || '', por: v.por || '' }))
        .filter((b) => b.date >= t)
        .sort((a, b) => (a.date + ' ' + (a.time || '')).localeCompare(b.date + ' ' + (b.time || '')));
      listaB.replaceChildren();
      if (!itens.length) {
        listaB.append(el('div', { class: 'adm-vazio', text: 'Nenhum bloqueio de hoje ou futuro.' }));
        return;
      }
      const tbody = el('tbody');
      for (const b of itens) {
        const btn = el('button', { class: 'btn del adm-sm', type: 'button', text: 'Remover' });
        btn.addEventListener('click', () => confirmarDuplo(btn, 'Confirmar remoção', () => removerBloqueio(b.k, btn)));
        tbody.append(el('tr', null,
          td(brData(b.date)), td(b.time || 'Dia inteiro'), td(b.motivo), td(b.por),
          el('td', null, btn)));
      }
      listaB.append(el('table', { class: 'adm-tbl' },
        el('thead', null, el('tr', null, th('Data'), th('Horário'), th('Motivo'), th('Por'), th(''))),
        tbody));
    }

    async function removerBloqueio(k, btn) {
      btn.disabled = true;
      try {
        await App.db.collection('bloqueios').doc(k).delete();
        App.util.toast('Bloqueio removido.');
      } catch (e) {
        mostraMsg(errB, msgErro(e));
        btn.disabled = false;
      }
    }

    btnBloq.addEventListener('click', async () => {
      mostraMsg(errB, '');
      const date = inData.value;
      const time = selTipo.value === 'hora' ? selHora.value : null;
      const motivo = inMotivo.value.trim();
      let aviso = '';
      if (!date) aviso = 'Informe a data.';
      else if (date < hoje()) aviso = 'Escolha hoje ou uma data futura.';
      else if ([0, 6].includes(diaDaSemana(date))) aviso = 'Não é possível bloquear sábado ou domingo.';
      else if (!motivo) aviso = 'Informe o motivo do bloqueio.';
      else if (App.bloqueios.has(chaveBloqueio(date, time))) aviso = 'Já existe um bloqueio para esse dia ou horário.';
      if (aviso) { mostraMsg(errB, aviso); return; }
      btnBloq.disabled = true;
      try {
        await App.db.collection('bloqueios').doc(chaveBloqueio(date, time)).set({
          date, time, motivo, por: operador(), criadoEm: Date.now()
        });
        inMotivo.value = '';
        App.util.toast('Bloqueio salvo.');
      } catch (e) {
        mostraMsg(errB, msgErro(e));
      } finally {
        btnBloq.disabled = false;
      }
    });

    // ===== Aba 2: Agendamentos =====
    const pAg = el('div', { role: 'tabpanel' });
    const errA = el('div', { class: 'err' }); errA.hidden = true;
    const inDia = el('input', { type: 'date', 'aria-label': 'Data dos agendamentos' });
    inDia.value = estado.dia;
    const busca = el('input', { type: 'search', placeholder: 'Buscar paciente pelo nome', 'aria-label': 'Buscar paciente pelo nome' });
    const total = el('div', { class: 'adm-tot' });
    const corpoA = el('div', { class: 'adm-wrap' });

    inDia.addEventListener('change', () => {
      estado.dia = inDia.value || hoje();
      inDia.value = estado.dia;
      carregarAg();
    });
    busca.addEventListener('input', () => renderAg());

    pAg.append(
      el('section', { class: 'adm-sec' },
        el('div', { class: 'adm-grid' },
          el('label', { class: 'adm-l' }, 'Data', inDia),
          el('label', { class: 'adm-l' }, 'Buscar paciente', busca)),
        errA,
        total),
      el('section', { class: 'adm-sec' }, corpoA));

    async function carregarAg() {
      const dia = estado.dia;
      mostraMsg(errA, '');
      corpoA.replaceChildren(el('div', { class: 'adm-vazio', text: 'Carregando…' }));
      try {
        const snap = await App.db.collection('slots').where('date', '==', dia).get();
        if (dia !== estado.dia) return; // resposta antiga: data já mudou
        const docs = [];
        if (snap.docs) docs.push(...snap.docs);
        else if (snap.forEach) snap.forEach((d) => docs.push(d));
        estado.agendamentos = docs
          .map((d) => ({ ...d.data(), id: d.id }))
          .filter((s) => s.status === 'booked')
          .sort((a, b) => String(a.time).localeCompare(String(b.time)));
        renderAg();
      } catch (e) {
        if (dia === estado.dia) {
          corpoA.replaceChildren();
          mostraMsg(errA, msgErro(e));
        }
      }
    }

    function renderAg() {
      const q = semAcento(busca.value.trim());
      const lista = estado.agendamentos.filter((s) => !q || semAcento(s.paciente).includes(q));
      total.textContent = `Total do dia: ${estado.agendamentos.length} agendamento(s)`
        + (q ? ` · ${lista.length} com o nome buscado` : '');
      corpoA.replaceChildren();
      if (!lista.length) {
        corpoA.append(el('div', { class: 'adm-vazio',
          text: estado.agendamentos.length ? 'Nenhum paciente com esse nome.' : 'Nenhum agendamento nesta data.' }));
        return;
      }
      const tbody = el('tbody');
      for (const s of lista) {
        const ver = el('button', { class: 'btn adm-sm', type: 'button', text: 'Ver' });
        ver.addEventListener('click', () => { fechaDlg(); App.abrirDetalhes(s.id); });
        const canc = el('button', { class: 'btn del adm-sm', type: 'button', text: 'Cancelar' });
        canc.addEventListener('click', () => confirmarDuplo(canc, 'Confirmar cancelamento', () => cancelarAgendamento(s, canc)));
        const anex = Array.isArray(s.anexos) ? s.anexos.length : (Number(s.anexos) || 0);
        tbody.append(el('tr', null,
          td(s.time), td(s.paciente), td(s.exame), td(s.telefone), td(s.operador), td(anex),
          el('td', null, ver, ' ', canc)));
      }
      corpoA.append(el('table', { class: 'adm-tbl' },
        el('thead', null, el('tr', null,
          th('Horário'), th('Paciente'), th('Exame'), th('Telefone'), th('Agendado por'), th('Anexos'), th(''))),
        tbody));
    }

    async function cancelarAgendamento(s, btn) {
      btn.disabled = true;
      try {
        await App.cancelarAgendamento(s.id);
        estado.agendamentos = estado.agendamentos.filter((x) => x.id !== s.id);
        App.util.toast('Agendamento cancelado.');
        renderAg();
      } catch (e) {
        mostraMsg(errA, msgErro(e));
        btn.disabled = false;
      }
    }

    // ===== Aba 3: Equipe e acessos =====
    const pEq = el('div', { role: 'tabpanel', class: 'adm-txt' },
      el('section', { class: 'adm-sec' },
        el('h3', { text: 'Equipe e acessos' }),
        el('p', { text: 'Para dar acesso a alguém, use o botão Compartilhar do claude.ai: Colaborador pode agendar; Editor também administra; Leitor só vê a agenda.' }),
        el('p', { text: 'Os dados de pacientes são visíveis para todos com acesso à agenda.' })));

    // ===== Aba 4: Relatórios =====
    const SITN = { a_confirmar: 'A confirmar', confirmado: 'Confirmado', chegou: 'Chegou', pronto: 'Pronto', finalizado: 'Finalizado', compareceu: 'Compareceu', faltou: 'Faltou' };
    const SITL = ['a_confirmar','confirmado','chegou','pronto','finalizado','compareceu','faltou'];
    const SITP = { a_confirmar: 'A confirmar', confirmado: 'Confirmados', chegou: 'Chegaram', pronto: 'Prontos', finalizado: 'Finalizados', compareceu: 'Compareceram', faltou: 'Faltaram' };
    const sitDe = (d) => (d && SITN[d.situacao]) ? d.situacao : 'a_confirmar';
    const agora0 = new Date();
    const inDe = el('input', { type: 'date', value: App.util.ymd(new Date(agora0.getFullYear(), agora0.getMonth(), 1)) });
    const inAte = el('input', { type: 'date', value: App.util.ymd(new Date(agora0.getFullYear(), agora0.getMonth() + 1, 0)) });
    const btnGerar = el('button', { class: 'btn pri', type: 'button', text: 'Gerar relatório' });
    const btnPdfRel = el('button', { class: 'btn', type: 'button', text: 'Baixar PDF', disabled: 'disabled' });
    const errR = el('p', { class: 'err' }); errR.hidden = true;
    const corpoR = el('div');
    let rel = null;
    const pRel = el('div', { role: 'tabpanel' },
      el('section', { class: 'adm-sec' },
        el('h3', { text: 'Período (pela data do exame)' }),
        el('div', { class: 'adm-grid' },
          el('label', { class: 'adm-l' }, 'De', inDe),
          el('label', { class: 'adm-l' }, 'Até', inAte),
          btnGerar, btnPdfRel)),
      errR, corpoR);

    async function gerarRel() {
      mostraMsg(errR, '');
      const de = inDe.value, ate = inAte.value;
      if (!de || !ate || de > ate) { mostraMsg(errR, 'Escolha um período válido.'); return; }
      btnGerar.disabled = true; corpoR.textContent = 'Carregando…';
      try {
        const [qa, qc] = await Promise.all([
          App.db.collection('slots').where('date', '>=', de).where('date', '<=', ate).get(),
          App.db.collection('cancelamentos').where('date', '>=', de).where('date', '<=', ate).get()
        ]);
        const ags = qa.docs.map((d) => d.data()).filter((d) => d && d.status === 'booked');
        const canc = qc.docs.map((d) => d.data()).filter(Boolean);
        rel = { de, ate, ags, canc };
        renderRel();
        btnPdfRel.removeAttribute('disabled');
      } catch (e) {
        corpoR.textContent = '';
        mostraMsg(errR, msgErro(e));
      } finally { btnGerar.disabled = false; }
    }

    function calcRel() {
      const { ags, canc } = rel;
      const tot = Object.fromEntries(SITL.map((x) => [x, 0]));
      const porU = new Map();
      const u = (nome) => { const k = nome || 'Sem nome'; if (!porU.has(k)) porU.set(k, Object.assign({ nome: k, ag: 0, canc: 0 }, Object.fromEntries(SITL.map((x) => [x, 0])))); return porU.get(k); };
      for (const d of ags) { const st = sitDe(d); tot[st]++; const x = u(d.operador); x.ag++; x[st]++; }
      for (const c of canc) { u(c.operador).ag++; u(c.canceladoPor).canc++; }
      const usuarios = [...porU.values()].sort((a, b) => b.ag - a.ag || a.nome.localeCompare(b.nome, 'pt-BR'));
      return { tot, usuarios, ativos: ags.length, canc: canc.length, feitos: ags.length + canc.length };
    }

    const ordem = (a, b) => (a.date + a.time).localeCompare(b.date + b.time);

    function renderRel() {
      const c = calcRel();
      corpoR.textContent = '';
      const card = (n, t) => el('div', { class: 'rel-card' }, el('b', { text: String(n) }), el('span', { text: t }));
      const pct = (n) => c.ativos ? ` (${Math.round(n * 100 / c.ativos)}%)` : '';
      corpoR.append(el('div', { class: 'rel-cards' },
        card(c.feitos, 'agendamentos feitos'),
        ...SITL.map((x) => card(c.tot[x], SITP[x].toLowerCase() + pct(c.tot[x]))),
        card(c.canc, 'cancelados')));
      corpoR.append(el('p', { class: 'adm-tot', text: `De ${brData(rel.de)} a ${brData(rel.ate)}. Percentuais sobre os ${c.ativos} agendamentos não cancelados. Cancelamentos passaram a ser registrados a partir de 18/12/2026.` }));

      const max = Math.max(1, ...c.usuarios.map((x) => x.ag));
      const tb = el('tbody');
      for (const x of c.usuarios) tb.append(el('tr', null, td(x.nome),
        el('td', null, el('div', { style: 'display:flex;align-items:center;gap:8px' }, el('b', { text: String(x.ag) }), el('div', { class: 'rel-barra', style: `width:${Math.round(x.ag * 90 / max)}px` }))),
        ...SITL.map((s) => td(x[s])), td(x.canc)));
      corpoR.append(el('h3', { text: 'Agendamentos por usuário' }),
        c.usuarios.length ? el('div', { class: 'adm-wrap' }, el('table', { class: 'adm-tbl' },
          el('thead', null, el('tr', null, th('Usuário'), th('Agendou'), ...SITL.map((s) => th(SITP[s])), th('Cancelou'))), tb))
          : el('p', { class: 'adm-vazio', text: 'Nenhum agendamento no período.' }));

      const lista = (titulo, itens, cols) => {
        const t = el('tbody');
        for (const d of itens.slice().sort(ordem)) t.append(el('tr', null, ...cols.map((f) => td(f(d)))));
        return el('details', null, el('summary', { text: `${titulo} (${itens.length})` }),
          itens.length ? el('div', { class: 'adm-wrap' }, el('table', { class: 'adm-tbl' },
            el('thead', null, el('tr', null, ...cols.map((f) => th(f.rot)))), t)) : el('p', { class: 'adm-vazio', text: 'Nenhum.' }));
      };
      const col = (rot, f) => Object.assign(f, { rot });
      const base = [col('Data', (d) => brData(d.date)), col('Horário', (d) => d.time), col('Paciente', (d) => d.paciente), col('Exame', (d) => d.exame), col('Telefone', (d) => d.telefone || '—')];
      corpoR.append(
        lista('Pacientes a confirmar', rel.ags.filter((d) => sitDe(d) === 'a_confirmar'), base.concat([col('Agendado por', (d) => d.operador)])),
        lista('Pacientes confirmados', rel.ags.filter((d) => sitDe(d) === 'confirmado'), base.concat([col('Confirmado por', (d) => d.situacaoPor || '—')])),
        lista('Pacientes que cancelaram', rel.canc, base.concat([col('Agendado por', (d) => d.operador), col('Cancelado por', (d) => d.canceladoPor), col('Cancelado em', (d) => d.canceladoEm ? new Date(d.canceladoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '')])));
    }

    async function pdfRel() {
      if (!rel || !window.jspdf || !App.downloads) { mostraMsg(errR, 'Download indisponível nesta visualização.'); return; }
      const c = calcRel();
      const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
      doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text('Relatório — Agenda de Tomografia Computadorizada 24 Horas Unimed', 14, 18);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.text(`Período: ${brData(rel.de)} a ${brData(rel.ate)}`, 14, 25);
      doc.autoTable({ startY: 31, head: [['Feitos', ...SITL.map((s) => SITP[s]), 'Cancelados']],
        body: [[c.feitos, ...SITL.map((s) => c.tot[s]), c.canc]], headStyles: { fillColor: [11, 93, 99] }, styles: { fontSize: 10 } });
      doc.autoTable({ startY: doc.lastAutoTable.finalY + 8, head: [['Usuário', 'Agendou', ...SITL.map((s) => SITP[s]), 'Cancelou']],
        body: c.usuarios.map((x) => [x.nome, x.ag, ...SITL.map((s) => x[s]), x.canc]), headStyles: { fillColor: [11, 93, 99] }, styles: { fontSize: 9 } });
      const sec = (t, itens, extra) => {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
        let y = doc.lastAutoTable.finalY + 10; if (y > 270) { doc.addPage(); y = 18; }
        doc.text(`${t} (${itens.length})`, 14, y);
        doc.autoTable({ startY: y + 3, head: [['Data', 'Horário', 'Paciente', 'Exame', 'Telefone', extra[0]]],
          body: itens.slice().sort(ordem).map((d) => [brData(d.date), d.time, d.paciente, d.exame, d.telefone || '', extra[1](d)]),
          headStyles: { fillColor: [11, 93, 99] }, styles: { fontSize: 8 } });
      };
      sec('Pacientes a confirmar', rel.ags.filter((d) => sitDe(d) === 'a_confirmar'), ['Agendado por', (d) => d.operador || '']);
      sec('Pacientes confirmados', rel.ags.filter((d) => sitDe(d) === 'confirmado'), ['Confirmado por', (d) => d.situacaoPor || '']);
      sec('Pacientes que cancelaram', rel.canc, ['Cancelado por', (d) => d.canceladoPor || '']);
      try { await App.downloads.save({ filename: `relatorio-agenda-${rel.de}-a-${rel.ate}.pdf`, data: doc.output('blob') }); App.util.toast('PDF do relatório gerado.'); }
      catch (e) { mostraMsg(errR, 'O download foi cancelado ou não pôde ser feito.'); }
    }
    btnGerar.addEventListener('click', gerarRel);
    btnPdfRel.addEventListener('click', pdfRel);

    // ===== Aba 5: Edições (quem alterou o quê) =====
    const eDe = el('input', { type: 'date', value: App.util.ymd(new Date(agora0.getFullYear(), agora0.getMonth(), 1)) });
    const eAte = el('input', { type: 'date', value: App.util.ymd(new Date(agora0.getFullYear(), agora0.getMonth() + 1, 0)) });
    const eBusca = el('input', { type: 'search', placeholder: 'Filtrar por paciente ou usuário' });
    const btnEd = el('button', { class: 'btn pri', type: 'button', text: 'Mostrar edições' });
    const errE = el('p', { class: 'err' }); errE.hidden = true;
    const corpoE = el('div');
    let edicoes = null;
    const pEd = el('div', { role: 'tabpanel' },
      el('section', { class: 'adm-sec' },
        el('h3', { text: 'Edições feitas nos agendamentos (pela data do exame)' }),
        el('div', { class: 'adm-grid' },
          el('label', { class: 'adm-l' }, 'De', eDe),
          el('label', { class: 'adm-l' }, 'Até', eAte),
          btnEd),
        el('label', { class: 'adm-l' }, 'Busca', eBusca)),
      errE, corpoE);
    const quandoE = (t) => t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    async function carregarEd() {
      mostraMsg(errE, '');
      if (!eDe.value || !eAte.value || eDe.value > eAte.value) { mostraMsg(errE, 'Escolha um período válido.'); return; }
      btnEd.disabled = true; corpoE.textContent = 'Carregando…';
      try {
        const q = await App.db.collection('slots').where('date', '>=', eDe.value).where('date', '<=', eAte.value).get();
        edicoes = [];
        for (const d of q.docs) {
          const a = d.data();
          if (!a || a.status !== 'booked') continue;
          const hist = App.historicoDe ? App.historicoDe(a) : (a.historico || []);
          for (const h of hist) for (const c of (h.campos || [])) edicoes.push({ id: d.id, em: h.em, por: h.por || '', paciente: a.paciente || '', date: a.date, time: a.time, rotulo: c.rotulo || c.campo, de: c.de || '', para: c.para || '' });
        }
        edicoes.sort((x, y) => (y.em || 0) - (x.em || 0));
        renderEd();
      } catch (e) { corpoE.textContent = ''; mostraMsg(errE, msgErro(e)); }
      finally { btnEd.disabled = false; }
    }
    function renderEd() {
      corpoE.textContent = '';
      if (!edicoes) return;
      const f = semAcento(eBusca.value.trim());
      const lista = f ? edicoes.filter((x) => semAcento(x.paciente + ' ' + x.por).includes(f)) : edicoes;
      corpoE.append(el('p', { class: 'adm-tot', text: `${lista.length} alteração(ões) de campos.` }));
      if (!lista.length) { corpoE.append(el('p', { class: 'adm-vazio', text: 'Nenhuma edição no período.' })); return; }
      const tb = el('tbody');
      for (const x of lista) {
        const ver = el('button', { class: 'btn', type: 'button', text: 'Ver' });
        ver.addEventListener('click', () => { dlg.close(); App.abrirDetalhes(x.id); });
        tb.append(el('tr', null, td(quandoE(x.em)), td(x.por), td(x.paciente), td(brData(x.date) + ' ' + x.time), td(x.rotulo), td(x.de || '(vazio)'), td(x.para || '(vazio)'), el('td', null, ver)));
      }
      corpoE.append(el('div', { class: 'adm-wrap' }, el('table', { class: 'adm-tbl' },
        el('thead', null, el('tr', null, th('Quando'), th('Quem'), th('Paciente'), th('Exame em'), th('Campo'), th('Antes'), th('Depois'), th(''))), tb)));
    }
    btnEd.addEventListener('click', carregarEd);
    eBusca.addEventListener('input', renderEd);

    // ===== abas =====
    const painel = { bloq: pBloq, ag: pAg, rel: pRel, ed: pEd, eq: pEq };
    const tabBtns = {};
    const tabBar = el('div', { class: 'adm-tabs', role: 'tablist' });
    for (const [id, rotulo] of [['bloq', 'Bloqueios'], ['ag', 'Agendamentos'], ['rel', 'Relatórios'], ['ed', 'Edições'], ['eq', 'Equipe e acessos']]) {
      tabBtns[id] = el('button', {
        class: 'adm-tab', type: 'button', role: 'tab', 'aria-selected': 'false', text: rotulo
      });
      tabBtns[id].addEventListener('click', () => mostraAba(id));
      tabBar.append(tabBtns[id]);
    }

    function mostraAba(id) {
      estado.aba = id;
      for (const k of Object.keys(painel)) {
        tabBtns[k].setAttribute('aria-selected', String(k === id));
        painel[k].hidden = k !== id;
      }
      if (id === 'bloq') renderBloq();
      else if (id === 'ag') carregarAg();
      else if (id === 'rel' && !rel) gerarRel();
      else if (id === 'ed' && !edicoes) carregarEd();
    }

    const btnFechar = el('button', { class: 'btn', type: 'button', text: 'Fechar' });
    btnFechar.addEventListener('click', () => fechaDlg());

    dlg.append(
      el('div', { class: 'dh' }, el('h2', { id: 'admTitulo', text: 'Administração da agenda' })),
      el('div', { class: 'db' }, tabBar, pBloq, pAg, pRel, pEd, pEq),
      el('div', { class: 'acoes' }, btnFechar));
    document.body.append(dlg);

    ui = {
      renderBloq,
      abrir() {
        inData.min = hoje();
        estado.dia = hoje();
        inDia.value = estado.dia;
        mostraAba(estado.aba);
        if (typeof dlg.showModal === 'function') { if (!dlg.open) dlg.showModal(); }
        else dlg.setAttribute('open', '');
      }
    };
    mostraAba(estado.aba);
  }

  function abrirPainel() {
    if (!ui) criaDialogo();
    ui.abrir();
  }

  // ---------- integração com a plataforma ----------
  App.on('ready', () => {
    if (!App.isAdmin || !App.db) return;
    const slot = $('adminSlot');
    if (!slot || $('btnAdmin')) return;
    slot.append(el('button', { class: 'btn', id: 'btnAdmin', type: 'button', text: 'Administração' }));
    $('btnAdmin').addEventListener('click', () => abrirPainel());
  });

  App.on('data', () => { if (ui) ui.renderBloq(); });
}
