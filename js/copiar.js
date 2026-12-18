{
  const App = window.App;

  if (App) {
    let copia = null;
    let docAtual = null;
    let faixa = null;

    const pode = (acao) => (typeof App.pode === 'function' ? !!App.pode(acao) : true);

    const toast = (msg) => {
      if (App.util && typeof App.util.toast === 'function') App.util.toast(msg);
    };

    const campo = (id) => document.getElementById(id);

    // Estilos da faixa (injetados uma vez)
    if (!document.getElementById('copiarStyle')) {
      const st = document.createElement('style');
      st.id = 'copiarStyle';
      st.textContent =
        '#faixaColar{position:fixed;bottom:78px;left:50%;transform:translateX(-50%);z-index:40;' +
        'background:#0b5d63;color:#fff;padding:10px 14px;border-radius:12px;box-shadow:0 8px 24px #0004;' +
        'display:flex;gap:12px;align-items:center;max-width:calc(100vw - 24px);flex-wrap:wrap;font-size:15px;}' +
        '#faixaColar[hidden]{display:none !important;}' +
        '#faixaColar button{background:#fff;color:#0b5d63;border:0;border-radius:8px;min-height:40px;' +
        'padding:0 14px;font-weight:600;cursor:pointer;}';
      document.head.appendChild(st);
    }

    const pararDeColar = () => {
      copia = null;
      if (faixa) faixa.hidden = true;
    };

    const criarFaixa = () => {
      if (faixa) return faixa;
      faixa = document.createElement('div');
      faixa.id = 'faixaColar';
      faixa.setAttribute('role', 'status');
      faixa.hidden = true;

      const texto = document.createElement('span');
      texto.id = 'faixaTexto';

      const botao = document.createElement('button');
      botao.type = 'button';
      botao.id = 'btnPararColar';
      botao.textContent = 'Parar de colar';
      botao.addEventListener('click', pararDeColar);

      faixa.append(texto, botao);
      document.body.appendChild(faixa);
      return faixa;
    };

    const mostrarFaixa = () => {
      const f = criarFaixa();
      const texto = f.querySelector('#faixaTexto');
      texto.textContent = '';
      texto.append('Colando: ');
      const nome = document.createElement('b');
      nome.textContent = String(copia.paciente || '');
      texto.append(nome);
      texto.append(' · ' + String(copia.exame || '') + ' — clique em horários livres para duplicar.');
      f.hidden = false;
    };

    const copiarAtual = () => {
      const d = docAtual || {};
      copia = {
        paciente: d.paciente,
        exame: d.exame,
        telefone: d.telefone,
        obs: d.obs,
        solicitante: d.solicitante,
        executor: d.executor,
        anexos: Array.isArray(d.anexos) ? d.anexos.slice() : []
      };

      const dlg = document.getElementById('dlgVer');
      if (dlg && typeof dlg.close === 'function') dlg.close();

      mostrarFaixa();
      toast('Agendamento copiado. Clique num horário livre para colar.');
    };

    // Botão "Copiar agendamento" no diálogo de detalhes
    App.on('details-open', (payload) => {
      docAtual = payload && payload.doc ? payload.doc : null;

      const acoes = document.querySelector('#dlgVer .acoes');
      if (!acoes) return;

      let btn = document.getElementById('btnCopiar');
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn';
        btn.id = 'btnCopiar';
        btn.textContent = 'Copiar agendamento';
        btn.addEventListener('click', copiarAtual);
        acoes.insertBefore(btn, acoes.firstChild);
      }
      btn.style.display = pode('agendar') ? '' : 'none';
    });

    // Preenche o formulário novo com a cópia ativa
    App.on('form-open', () => {
      if (!copia) return;

      const setTexto = (id, valor) => {
        const el = campo(id);
        if (el) el.value = valor == null ? '' : String(valor);
      };

      setTexto('paciente', copia.paciente);

      const exame = campo('exame');
      if (exame && copia.exame != null) {
        const existe = Array.from(exame.options).some((o) => o.value === copia.exame);
        if (existe) exame.value = copia.exame;
      }

      setTexto('telefone', copia.telefone);
      setTexto('obs', copia.obs);
      setTexto('solicitante', copia.solicitante);
      setTexto('executor', copia.executor);

      const situacao = campo('situacao');
      if (situacao) situacao.value = 'a_confirmar';

      toast('Dados copiados de ' + String(copia.paciente || '') + '. Confira e confirme.');
    });

    // Anexos: junta os anexos enviados no formulário com os da cópia
    if (!Array.isArray(App.extraCampos)) App.extraCampos = [];
    App.extraCampos.push(() => {
      if (!copia || !copia.anexos || !copia.anexos.length) return {};
      const pend = (typeof App.anexosPendentes === 'function' ? App.anexosPendentes() : []) || [];
      const ids = new Set(pend.map((a) => a.id));
      return { anexos: pend.concat(copia.anexos.filter((a) => a && !ids.has(a.id))) };
    });
  }
}
