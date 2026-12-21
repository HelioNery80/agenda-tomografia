{
  // Impressao da agenda (dia, semana ou mes) em PDF, via jsPDF + autoTable.
  const PAD = n => String(n).padStart(2, '0');
  const DIAS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const CABECALHO = ['Horário', 'Paciente', 'Exame', 'Médico solicitante', 'Médico executor', 'Situação', 'Telefone', 'Observações'];

  const fmtBR = d => PAD(d.getDate()) + '/' + PAD(d.getMonth() + 1) + '/' + d.getFullYear();
  const addDias = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const porHorario = (a, b) => (a.time || '').localeCompare(b.time || '');
  const ehFimDeSemana = d => d.getDay() === 0 || d.getDay() === 6;

  let dlg, radios, inData, impLivres, impErr, btnGerar;

  function calcularPeriodo(tipo, base) {
    let a, b;
    if (tipo === 'dia') {
      a = base; b = base;
    } else if (tipo === 'semana') {
      const seg = (base.getDay() + 6) % 7;
      a = addDias(base, -seg);
      b = addDias(a, 4);
    } else {
      a = new Date(base.getFullYear(), base.getMonth(), 1);
      b = new Date(base.getFullYear(), base.getMonth() + 1, 0);
    }
    let titulo;
    if (tipo === 'dia') titulo = 'Dia ' + fmtBR(a);
    else if (tipo === 'semana') titulo = 'Semana de ' + fmtBR(a) + ' a ' + fmtBR(b);
    else titulo = 'Mês de ' + MESES[a.getMonth()] + ' de ' + a.getFullYear() + ' (' + fmtBR(a) + ' a ' + fmtBR(b) + ')';
    return { a, b, ini: App.util.ymd(a), fim: App.util.ymd(b), titulo };
  }

  // Monta as linhas da tabela de um dia. agendados: slots com status 'booked' do dia.
  function montarLinhas(dt, agendados, livres) {
    const linhaAg = s => [(s.time || '') + (s.encaixe ? ' (encaixe)' : ''), s.paciente || '', s.exame || '', s.solicitante || '', s.executor || '', (({ a_confirmar: 'A confirmar', confirmado: 'Confirmado', chegou: 'Chegou', pronto: 'Pronto', finalizado: 'Finalizado', compareceu: 'Compareceu', faltou: 'Faltou' })[s.situacao] || 'A confirmar') + (s.transfUnimed ? ' · Transf. Unimed 24h' : ''), s.telefone || '', s.obs || ''];
    const ds = dt instanceof Date ? App.util.ymd(dt) : dt;
    const motivo = t => App.isBloqueado(ds, t) || null;
    const motivosDia = App.horarios.map(t => motivo(t));
    const diaBloqueado = motivosDia.length > 0 && motivosDia.every(m => !!m);

    if (diaBloqueado) {
      const linhas = [[{ content: 'Dia bloqueado: ' + motivosDia[0], colSpan: 8, styles: { fontStyle: 'bold' } }]];
      agendados.slice().sort(porHorario).forEach(s => linhas.push(linhaAg(s)));
      return linhas;
    }

    const porHora = {};
    agendados.forEach(s => {
      if (!porHora[s.time]) porHora[s.time] = [];
      porHora[s.time].push(s);
    });

    const horas = livres
      ? Array.from(new Set(App.horarios.concat(Object.keys(porHora)))).sort()
      : Object.keys(porHora).sort();

    if (!horas.length) {
      return [[{ content: 'Nenhum agendamento', colSpan: 8, styles: { halign: 'center', fontStyle: 'italic' } }]];
    }

    const linhas = [];
    let almocoMarcado = false;
    horas.forEach(t => {
      if (livres && !almocoMarcado && t >= '14:00') {
        linhas.push([{ content: 'Almoço', colSpan: 8, styles: { halign: 'center', fontStyle: 'italic' } }]);
        almocoMarcado = true;
      }
      const ags = porHora[t];
      if (ags) {
        ags.forEach(s => linhas.push(linhaAg(s)));
      } else if (livres) {
        const m = motivo(t);
        linhas.push(m
          ? [t, { content: 'Bloqueado: ' + m, colSpan: 7 }]
          : [t, '—', '—', '—', '—', '—', '—', '—']);
      }
    });
    return linhas;
  }

  function mostrarErro(msg) {
    impErr.textContent = msg;
    impErr.style.display = 'block';
  }

  async function gerar() {
    impErr.style.display = 'none';
    if (!App.downloads) {
      mostrarErro('Download indisponível nesta visualização');
      return;
    }
    if (!inData.value) {
      mostrarErro('Escolha uma data.');
      return;
    }
    const tipo = radios.find(r => r.checked).value;
    const base = App.util.parse(inData.value);
    if (tipo === 'dia' && ehFimDeSemana(base)) {
      mostrarErro('Sábado e domingo não têm agenda. Escolha um dia útil para imprimir o dia.');
      return;
    }

    const livres = impLivres.checked;
    btnGerar.disabled = true;
    btnGerar.textContent = 'Gerando…';
    try {
      const per = calcularPeriodo(tipo, base);
      const dias = tipo === 'dia'
        ? [per.a]
        : App.util.diasUteis(per.ini, per.fim).map(x => (x instanceof Date ? x : App.util.parse(x)));

      const snap = await App.db.collection('slots')
        .where('date', '>=', per.ini)
        .where('date', '<=', per.fim)
        .get();
      const porDia = {};
      (snap.docs || []).forEach(doc => {
        const s = doc.data();
        if (!s || s.status !== 'booked') return;
        if (!porDia[s.date]) porDia[s.date] = [];
        porDia[s.date].push(s);
      });

      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
      const agora = new Date();

      try {
        const r = await fetch('logo-cor.png');
        const b = await r.blob();
        const url = await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(b); });
        doc.addImage(url, 'PNG', 297 - 14 - 24, 8, 24, 25);
      } catch (e) {}
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.text('Agenda de Tomografia Computadorizada 24 Horas Unimed', 14, 18);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.text(per.titulo, 14, 25);
      doc.setFontSize(9);
      doc.text('Gerado em ' + fmtBR(agora) + ' ' + PAD(agora.getHours()) + ':' + PAD(agora.getMinutes()), 14, 31);

      let y = 38;
      let total = 0;
      for (const dt of dias) {
        const agendados = porDia[App.util.ymd(dt)] || [];
        total += agendados.length;
        const linhas = montarLinhas(dt, agendados, livres);

        if (y > 255) { doc.addPage(); y = 15; }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.text(DIAS[dt.getDay()] + ', ' + fmtBR(dt), 14, y);

        doc.autoTable({
          startY: y + 3,
          head: [CABECALHO],
          body: linhas,
          theme: 'grid',
          margin: { left: 14, right: 14 },
          styles: { font: 'helvetica', fontSize: 9, cellPadding: 1.5 },
          headStyles: { fillColor: [0, 128, 128] },
          columnStyles: { 0: { cellWidth: 16 }, 1: { cellWidth: 42 }, 2: { cellWidth: 30 }, 3: { cellWidth: 42 }, 4: { cellWidth: 42 }, 5: { cellWidth: 24 }, 6: { cellWidth: 26 } }
        });
        y = doc.lastAutoTable.finalY + 10;
        if (y > 260) { doc.addPage(); y = 15; }
      }

      if (y > 275) { doc.addPage(); y = 15; }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text('Total de agendamentos no período: ' + total, 14, y);

      const paginas = doc.internal.getNumberOfPages();
      for (let i = 1; i <= paginas; i++) {
        doc.setPage(i);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.text('Página ' + i + ' de ' + paginas, 105, 290, { align: 'center' });
      }

      const blob = doc.output('blob');
      await App.downloads.save({ filename: 'agenda-' + tipo + '-' + per.ini + '.pdf', data: blob });
      dlg.close();
      App.util.toast('PDF gerado — abra e imprima');
    } catch (e) {
      mostrarErro('Não foi possível gerar o PDF: ' + ((e && e.message) || e));
    } finally {
      btnGerar.disabled = false;
      btnGerar.textContent = 'Gerar PDF';
    }
  }

  function criarDialogo() {
    dlg = document.createElement('dialog');
    dlg.className = 'dialog';
    dlg.id = 'impr-dialogo';
    dlg.innerHTML =
      '<div class="dh"><h2>Imprimir agenda</h2></div>' +
      '<div class="db">' +
        '<fieldset style="border:0;padding:0;margin:0 0 10px">' +
          '<legend>Período</legend>' +
          '<label style="margin-right:12px"><input type="radio" name="impr-tipo" value="dia"> Dia</label>' +
          '<label style="margin-right:12px"><input type="radio" name="impr-tipo" value="semana"> Semana</label>' +
          '<label><input type="radio" name="impr-tipo" value="mes"> Mês</label>' +
        '</fieldset>' +
        '<label style="display:block;margin-bottom:10px">Data <input type="date" id="impr-data"></label>' +
        '<label style="display:block"><input type="checkbox" id="impr-livres"> Incluir horários livres</label>' +
        '<p class="err" id="impr-erro" style="display:none"></p>' +
      '</div>' +
      '<div class="acoes">' +
        '<button class="btn" type="button" id="impr-cancelar">Cancelar</button>' +
        '<button class="btn pri" type="button" id="impr-gerar">Gerar PDF</button>' +
      '</div>';
    document.body.appendChild(dlg);

    radios = Array.from(dlg.querySelectorAll('input[name="impr-tipo"]'));
    inData = dlg.querySelector('#impr-data');
    impLivres = dlg.querySelector('#impr-livres');
    impErr = dlg.querySelector('#impr-erro');
    btnGerar = dlg.querySelector('#impr-gerar');

    radios.forEach(r => r.addEventListener('change', () => {
      if (r.checked) impLivres.checked = (r.value === 'dia');
    }));
    dlg.querySelector('#impr-cancelar').addEventListener('click', () => dlg.close());
    btnGerar.addEventListener('click', gerar);
  }

  function abrir() {
    const v = App.view || 'dia';
    radios.forEach(r => { r.checked = (r.value === v); });
    inData.value = App.util.ymd(App.ref);
    impLivres.checked = (v === 'dia');
    impErr.style.display = 'none';
    btnGerar.disabled = false;
    btnGerar.textContent = 'Gerar PDF';
    if (dlg.showModal) dlg.showModal();
    else dlg.setAttribute('open', '');
  }

  App.on('ready', () => {
    criarDialogo();
    const btn = document.getElementById('btnImprimir');
    if (btn) btn.addEventListener('click', abrir);
  });
}
