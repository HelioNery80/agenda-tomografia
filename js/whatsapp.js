/* Mensagem de confirmação para o paciente pelo WhatsApp.
   Adiciona o botão "WhatsApp" nos detalhes do agendamento: mostra o texto pronto
   (editável), abre o WhatsApp com o número do paciente ou copia o texto. */
(function () {
  const App = window.App;
  if (!App) return;

  const LOCAL = 'Alpha Ribimagem – Tomografia 24 Horas Unimed';
  const ENDERECO = 'Av. Independência, 4000 – Ribeirão Preto/SP';

  const $ = id => document.getElementById(id);
  let chaveAtual = null;

  const css = document.createElement('style');
  css.textContent = `
#dlgZap{max-width:520px;width:calc(100% - 24px)}
#zapTexto{width:100%;min-height:290px;font:inherit;font-size:15px;line-height:1.45;padding:12px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);resize:vertical}
#zapInfo{margin:8px 0 0;font-size:13px;opacity:.8}
.btn-zap,.acoes a.btn-zap{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:0 16px;border-radius:8px;font-weight:600;text-decoration:none;background:#1f9d55;border:1px solid #1f9d55;color:#fff}
#btnZap{color:#1f7a45;border-color:#1f9d5566}`;
  document.head.appendChild(css);

  const dlg = document.createElement('dialog');
  dlg.id = 'dlgZap';
  dlg.innerHTML = `
 <div class="dh"><h2>Mensagem para o paciente</h2><p>Confira e ajuste o texto antes de enviar.</p></div>
 <div class="db"><textarea id="zapTexto" aria-label="Texto da mensagem"></textarea><p id="zapInfo"></p></div>
 <div class="acoes">
  <button type="button" id="zapFechar">Fechar</button>
  <button type="button" id="zapCopiar">Copiar texto</button>
  <a class="btn-zap" id="zapAbrir" target="_blank" rel="noopener">Abrir no WhatsApp</a>
 </div>`;
  document.body.appendChild(dlg);

  const dataBR = s => {
    const [a, m, d] = s.split('-').map(Number);
    const dt = new Date(a, m - 1, d);
    return dt.toLocaleDateString('pt-BR', { weekday: 'long' }) + ', ' +
      String(d).padStart(2, '0') + '/' + String(m).padStart(2, '0') + '/' + a;
  };

  const numero = tel => {
    let n = String(tel || '').replace(/\D/g, '');
    if (!n) return '';
    if (n.startsWith('0')) n = n.replace(/^0+/, '');
    if (n.length === 10 || n.length === 11) n = '55' + n;
    return n.length >= 12 ? n : '';
  };

  const montar = doc => {
    const nome = (doc.paciente || '').trim().split(/\s+/)[0] || '';
    return [
      `Olá${nome ? ', ' + nome : ''}! Seu exame está agendado.`,
      '',
      `🩻 Exame: ${doc.exame || 'Tomografia computadorizada'}`,
      `📅 Data: ${dataBR(doc.date)}`,
      `🕒 Horário: ${doc.time}`,
      `📍 Local: ${LOCAL}`,
      ENDERECO,
      '',
      'Por favor, chegue 15 minutos antes e traga documento com foto, a carteirinha do convênio e o pedido médico.',
      '',
      'Para confirmar sua presença, responda SIM. Se precisar remarcar, é só nos avisar por aqui.'
    ].join('\n');
  };

  const atualizarLink = tel => {
    const n = numero(tel);
    const txt = encodeURIComponent($('zapTexto').value);
    $('zapAbrir').href = n ? `https://wa.me/${n}?text=${txt}` : `https://wa.me/?text=${txt}`;
  };

  const abrir = () => {
    const doc = App.slots.get(chaveAtual);
    if (!doc) return;
    $('zapTexto').value = montar(doc);
    const n = numero(doc.telefone);
    $('zapInfo').textContent = n
      ? 'Vai abrir a conversa com o número ' + (doc.telefone || '').trim() + '.'
      : 'Sem telefone válido no agendamento: o WhatsApp vai pedir para escolher o contato.';
    $('zapInfo').dataset.tel = doc.telefone || '';
    atualizarLink(doc.telefone);
    $('zapCopiar').textContent = 'Copiar texto';
    dlg.showModal();
  };

  $('zapTexto').addEventListener('input', () => atualizarLink($('zapInfo').dataset.tel));
  $('zapFechar').addEventListener('click', () => dlg.close());
  $('zapCopiar').addEventListener('click', async () => {
    const t = $('zapTexto');
    try { await navigator.clipboard.writeText(t.value); }
    catch (e) { t.select(); try { document.execCommand('copy'); } catch (e2) {} }
    $('zapCopiar').textContent = 'Copiado!';
  });

  App.on('details-open', payload => {
    chaveAtual = payload && payload.key;
    const acoes = document.querySelector('#dlgVer .acoes');
    if (!acoes) return;
    let b = $('btnZap');
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.id = 'btnZap';
      b.textContent = 'WhatsApp';
      b.addEventListener('click', abrir);
      acoes.insertBefore(b, acoes.firstChild);
    }
  });
})();
