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
        await App.db.collection('slots').doc(s.id).delete();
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

    // ===== abas =====
    const painel = { bloq: pBloq, ag: pAg, eq: pEq };
    const tabBtns = {};
    const tabBar = el('div', { class: 'adm-tabs', role: 'tablist' });
    for (const [id, rotulo] of [['bloq', 'Bloqueios'], ['ag', 'Agendamentos'], ['eq', 'Equipe e acessos']]) {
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
    }

    const btnFechar = el('button', { class: 'btn', type: 'button', text: 'Fechar' });
    btnFechar.addEventListener('click', () => fechaDlg());

    dlg.append(
      el('div', { class: 'dh' }, el('h2', { id: 'admTitulo', text: 'Administração da agenda' })),
      el('div', { class: 'db' }, tabBar, pBloq, pAg, pEq),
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
