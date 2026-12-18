{
  // Anexos (pedido médico, imagens e PDF) para a Agenda de tomografia.
  const LIMITE_BYTES = 20 * 1024 * 1024;
  const ID_RE = /^[A-Za-z0-9_-]+$/;
  const ACEITOS = 'image/*,application/pdf';

  let pendentes = [];   // anexos enviados no formulário de novo agendamento
  let sessaoForm = 0;   // incrementa a cada abertura/fechamento do formulário
  let formCtx = null;
  let detCtx = null;    // contexto do diálogo de detalhes atualmente aberto

  // Confirmação do agendamento passa a incluir os anexos pendentes.
  if (!App.extraCampos) App.extraCampos = [];
  App.extraCampos.push(() => ({ anexos: pendentes.slice() }));
  App.anexosPendentes = () => pendentes.slice();

  const idValido = (id) => typeof id === 'string' && ID_RE.test(id);
  const ehImagem = (tipo) => typeof tipo === 'string' && tipo.indexOf('image/') === 0;
  const ehPdf = (tipo) => tipo === 'application/pdf';
  const tipoAceito = (f) => ehImagem(f.type) || ehPdf(f.type);

  const tamanho = (bytes) => {
    const n = Number(bytes);
    if (!isFinite(n) || n < 0) return '';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
    return (n / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB';
  };

  const mostrar = (el, msg, erro) => {
    if (!el) return;
    el.textContent = msg || '';
    el.className = erro ? 'err' : '';
  };

  const apagarSilencioso = async (id) => {
    try {
      if (App.assets) await App.assets.delete(id);
    } catch (e) {
      /* falha ao apagar não interrompe a tela */
    }
  };

  const montarItem = (a, aoRemover) => {
    if (!a || !idValido(a.id)) return null;
    const nome = String(a.nome || 'arquivo');
    const href = '/_blob/' + a.id;
    const li = document.createElement('li');
    const link = document.createElement('a');
    link.href = href;
    // Fora do claude.ai (Supabase), o endereço do arquivo é um link assinado e temporário
    if (App.urlAnexo) {
      link.removeAttribute('href');
      App.urlAnexo(a.id).then(u => {
        if (!u || !/^https:\/\//.test(u)) return;
        link.href = u;
        const im = link.querySelector('img');
        if (im) im.src = u;
      }).catch(() => {});
    }
    link.target = '_blank';
    link.rel = 'noopener';
    const info = document.createElement('div');
    if (ehImagem(a.tipo)) {
      const img = document.createElement('img');
      if (!App.urlAnexo) img.src = href;
      img.alt = nome;
      link.appendChild(img);
      info.textContent = nome + (a.tam ? ' (' + tamanho(a.tam) + ')' : '');
    } else {
      link.textContent = (ehPdf(a.tipo) ? 'PDF: ' : 'Arquivo: ') + nome;
      info.textContent = a.tam ? tamanho(a.tam) : '';
    }
    li.appendChild(link);
    li.appendChild(info);
    if (aoRemover) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn';
      btn.textContent = 'Remover';
      btn.addEventListener('click', () => aoRemover(a));
      li.appendChild(btn);
    }
    return li;
  };

  const preencherLista = (ul, itens, aoRemover) => {
    ul.textContent = '';
    itens.forEach((a) => {
      const li = montarItem(a, aoRemover);
      if (li) ul.appendChild(li);
    });
  };

  // Label estilizado como botão, com input de arquivo escondido dentro.
  const criarBotaoArquivo = (rotulo, aoEscolher) => {
    const label = document.createElement('label');
    label.className = 'btn';
    label.appendChild(document.createTextNode(rotulo));
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = ACEITOS;
    input.style.display = 'none';
    input.addEventListener('change', () => {
      const files = Array.from(input.files || []);
      input.value = '';
      if (files.length) aoEscolher(files);
    });
    label.appendChild(input);
    return label;
  };

  // Valida e envia um lote de arquivos; chama aoAceitar para cada envio bem-sucedido.
  const enviarLote = async (files, statusEl, erroEl, aoAceitar) => {
    const erros = [];
    for (const file of files) {
      if (!tipoAceito(file)) {
        erros.push('"' + file.name + '" não é suportado. Envie imagem (jpg, png, webp, gif) ou PDF.');
        continue;
      }
      if (file.size > LIMITE_BYTES) {
        erros.push('"' + file.name + '" passa de 20 MB.');
        continue;
      }
      mostrar(statusEl, 'Enviando ' + file.name + '…', false);
      try {
        const r = await App.assets.upload(file);
        if (!r || !idValido(r.id)) throw new Error('resposta inválida do servidor');
        aoAceitar({ id: r.id, nome: file.name, tipo: file.type, tam: file.size });
      } catch (e) {
        if (e && e.code === 'unsupported_type') erros.push(e.message);
        else erros.push('Não foi possível enviar "' + file.name + '"' + (e && e.message ? ': ' + e.message : '.'));
      }
    }
    mostrar(statusEl, '', false);
    mostrar(erroEl, erros.join(' '), erros.length > 0);
  };

  // ---------- Formulário de novo agendamento ----------

  const removerPendente = (a) => {
    pendentes = pendentes.filter((x) => x !== a);
    apagarSilencioso(a.id);
    renderForm();
  };

  const renderForm = () => {
    if (formCtx) preencherLista(formCtx.lista, pendentes, removerPendente);
  };

  App.on('form-open', (p) => {
    pendentes = [];
    sessaoForm += 1;
    const sessao = sessaoForm;
    const c = p.container;
    c.textContent = '';
    formCtx = null;

    const titulo = document.createElement('h4');
    titulo.textContent = 'Anexos (pedido médico, imagens)';
    c.appendChild(titulo);

    if (!App.assets || (App.pode && !App.pode('anexar'))) {
      const aviso = document.createElement('p');
      aviso.className = 'err';
      aviso.textContent = 'Anexos indisponíveis para o seu nível de acesso.';
      c.appendChild(aviso);
      return;
    }

    const status = document.createElement('div');
    const erro = document.createElement('div');
    const lista = document.createElement('ul');
    lista.className = 'anexos';

    c.appendChild(criarBotaoArquivo('Escolher arquivos', (files) =>
      enviarLote(files, status, erro, (item) => {
        if (sessao !== sessaoForm) {
          // formulário foi fechado durante o envio: descarta o arquivo
          apagarSilencioso(item.id);
          return;
        }
        pendentes.push(item);
        renderForm();
      })
    ));
    c.appendChild(status);
    c.appendChild(erro);
    c.appendChild(lista);

    formCtx = { lista };
    renderForm();
  });

  App.on('form-close', () => {
    pendentes = [];
    sessaoForm += 1;
    formCtx = null;
  });

  // ---------- Diálogo de detalhes do agendamento ----------

  const desenharDetalhes = (ctx) => {
    const validos = ctx.anexos.filter((a) => a && idValido(a.id));
    preencherLista(ctx.lista, validos, null);
    mostrar(ctx.vazio, validos.length ? '' : 'Nenhum anexo.', false);
  };

  const adicionarDetalhes = async (ctx, files) => {
    const novos = [];
    await enviarLote(files, ctx.status, ctx.erro, (item) => { novos.push(item); });
    if (!novos.length) return;
    const descartarNovos = () => novos.forEach((i) => apagarSilencioso(i.id));
    if (ctx !== detCtx) {
      // diálogo foi trocado durante o envio
      descartarNovos();
      return;
    }
    try {
      const ref = App.db.collection('slots').doc(ctx.key);
      const snap = await ref.get();
      const dados = snap && typeof snap.data === 'function' ? snap.data() : snap;
      const antigos = Array.isArray(dados && dados.anexos) ? dados.anexos : [];
      const todos = antigos.concat(novos);
      await ref.update({ anexos: todos });
      if (ctx === detCtx) {
        ctx.anexos = todos;
        desenharDetalhes(ctx);
      }
      App.util.toast('Anexo adicionado.');
    } catch (e) {
      descartarNovos();
      mostrar(ctx.erro, 'Não foi possível salvar o anexo: ' + (e && e.message ? e.message : 'erro desconhecido') + '.', true);
    }
  };

  App.on('details-open', (p) => {
    const c = p.container;
    c.textContent = '';

    const titulo = document.createElement('h4');
    titulo.textContent = 'Anexos';
    c.appendChild(titulo);

    const lista = document.createElement('ul');
    lista.className = 'anexos';
    const vazio = document.createElement('p');
    const status = document.createElement('div');
    const erro = document.createElement('div');

    const ctx = {
      key: p.key,
      lista,
      vazio,
      status,
      erro,
      anexos: Array.isArray(p.doc && p.doc.anexos) ? p.doc.anexos.slice() : []
    };
    detCtx = ctx;

    c.appendChild(lista);
    c.appendChild(vazio);
    if (App.assets && (!App.pode || App.pode('anexar'))) {
      c.appendChild(criarBotaoArquivo('Adicionar anexo', (files) => adicionarDetalhes(ctx, files)));
      c.appendChild(status);
      c.appendChild(erro);
    }
    desenharDetalhes(ctx);
  });
}
