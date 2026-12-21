// Login da agenda, papéis (permissões) e cadastro de usuários.
// Os usuários ficam na coleção "usuarios" do banco do artefato, com a senha guardada só como hash PBKDF2.
if (!window.AGENDA_SUPABASE) {
  const App = window.App;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ITER = 210000, CHAVE_SESSAO = 'agTC.sessao', DURACAO = 12 * 3600 * 1000;

  const PAPEIS = {
    admin:    { nome: 'Administrador', desc: 'Tudo, inclusive usuários e bloqueios', pode: ['agendar', 'cancelar', 'anexar', 'imprimir', 'admin', 'usuarios'] },
    recepcao: { nome: 'Recepção', desc: 'Agenda, cancela, anexa e imprime', pode: ['agendar', 'cancelar', 'anexar', 'imprimir'] },
    medico:   { nome: 'Médico', desc: 'Consulta, anexa e imprime; aparece como médico executor', pode: ['anexar', 'imprimir'] },
    tecnico:  { nome: 'Técnico', desc: 'Consulta, anexa e imprime', pode: ['anexar', 'imprimir'] },
    consulta: { nome: 'Somente consulta', desc: 'Só vê a agenda e imprime', pode: ['imprimir'] }
  };
  App.PAPEIS = PAPEIS;
  App.sessao = null;
  App.pode = a => !!(App.sessao && PAPEIS[App.sessao.papel] && PAPEIS[App.sessao.papel].pode.includes(a));

  // ---------- senha ----------
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  const deHex = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
  async function derivar(senha, saltHex, iter) {
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: deHex(saltHex), iterations: iter }, k, 256);
    return hex(bits);
  }
  async function novoHash(senha) {
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    return { salt, iter: ITER, hash: await derivar(senha, salt, ITER), ver: hex(crypto.getRandomValues(new Uint8Array(6))) };
  }
  const iguais = (a, b) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
  const limpaLogin = s => String(s || '').trim().toLowerCase();
  const loginOk = s => /^[a-z0-9][a-z0-9._-]{1,31}$/.test(s);
  const senhaOk = s => String(s || '').length >= 8;
  const refUsuario = login => App.db.collection('usuarios').doc(login);
  // Senha trocada pelo próprio usuário fica em "senhas/<login>" (o usuário não grava em "usuarios")
  const refSenha = login => App.db.collection('senhas').doc(login);
  async function credencial(u) {
    let p = null;
    try { const d = await refSenha(u.login).get(); p = d.exists ? d.data() : null; } catch (e) {}
    const propria = p && p.hash && (p.em || 0) > (u.senhaDefinidaEm || 0);
    const c = propria ? p : u;
    return { salt: c.salt, hash: c.hash, iter: c.iter || ITER, ver: c.ver, trocar: !!u.trocarSenha && !propria };
  }
  let pendenteTroca = null;
  const msgErro = e => e && e.code === 'invalid_argument'
    ? 'Sem permissão para gravar usuários. Quem cria usuários precisa também ser dono ou Editor desta agenda no claude.ai.'
    : 'Não foi possível salvar. Tente de novo.';

  // ---------- sessão ----------
  function lerSessao() { try { return JSON.parse(sessionStorage.getItem(CHAVE_SESSAO) || 'null'); } catch (e) { return null; } }
  function gravarSessao(s) { try { sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(s)); } catch (e) {} }
  function apagarSessao() { try { sessionStorage.removeItem(CHAVE_SESSAO); } catch (e) {} }

  function entrar(u) {
    App.sessao = { login: u.login, nome: u.nome, papel: u.papel, ver: u.ver, exp: Date.now() + DURACAO };
    gravarSessao(App.sessao);
    $('operador').value = u.nome;
    $('login').hidden = true;
    document.body.classList.remove('travado');
    desenharSessao();
    assinarUsuarios();
  }

  function sair() {
    apagarSessao();
    App.sessao = null;
    location.reload();
  }

  function desenharSessao() {
    const el = $('sessaoSlot');
    el.textContent = '';
    const quem = document.createElement('span');
    const b = document.createElement('b'); b.textContent = App.sessao.nome;
    const sm = document.createElement('small'); sm.textContent = ' · ' + (PAPEIS[App.sessao.papel]?.nome || App.sessao.papel);
    quem.append(b, sm);
    el.append(quem);
    if (App.pode('usuarios')) {
      const u = document.createElement('button');
      u.className = 'btn'; u.type = 'button'; u.textContent = 'Usuários';
      u.addEventListener('click', abrirUsuarios);
      el.append(u);
    }
    const s = document.createElement('button');
    s.className = 'btn'; s.type = 'button'; s.textContent = 'Sair';
    s.addEventListener('click', sair);
    el.append(s);
    if (!App.pode('imprimir') && $('btnImprimir')) $('btnImprimir').hidden = true;
  }

  // ---------- tela de login ----------
  let resolver = null, falhas = 0, travadoAte = 0, modo = 'login';

  function campo(rot, id, tipo, extra) {
    return `<label>${rot}<input id="${id}" type="${tipo}" ${extra || ''}></label>`;
  }

  function mostrar(m, texto) {
    modo = m;
    $('login').hidden = false;
    $('lgErro').textContent = '';
    const alt = $('lgAlt');
    alt.hidden = true;
    if (m === 'login') {
      $('lgTitulo').textContent = 'Entrar';
      $('lgTexto').textContent = texto || '';
      $('lgCampos').innerHTML = campo('Usuário', 'lgUser', 'text', 'autocomplete="username" autocapitalize="none" spellcheck="false"') +
        campo('Senha', 'lgSenha', 'password', 'autocomplete="current-password"');
      $('lgBtn').textContent = 'Entrar';
      $('lgBtn').hidden = false;
      setTimeout(() => $('lgUser')?.focus(), 50);
    } else if (m === 'trocar') {
      $('lgTitulo').textContent = 'Crie sua nova senha';
      $('lgTexto').textContent = 'Primeiro acesso: por segurança, troque a senha inicial que o administrador passou para você.';
      $('lgCampos').innerHTML = campo('Nova senha (mínimo 8 caracteres)', 'lgSenha', 'password', 'autocomplete="new-password"') +
        campo('Repita a nova senha', 'lgSenha2', 'password', 'autocomplete="new-password"');
      $('lgBtn').textContent = 'Salvar nova senha';
      $('lgBtn').hidden = false;
      setTimeout(() => $('lgSenha')?.focus(), 50);
    } else if (m === 'setup') {
      $('lgTitulo').textContent = 'Criar administrador';
      $('lgTexto').textContent = texto || 'Crie o seu usuário de administrador. Com ele você cadastra os outros usuários e escolhe o que cada um pode fazer.';
      $('lgCampos').innerHTML = campo('Seu nome', 'lgNome', 'text', 'autocomplete="name" maxlength="80"') +
        campo('Usuário (sem espaços)', 'lgUser', 'text', 'autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="32"') +
        campo('Senha (mínimo 8 caracteres)', 'lgSenha', 'password', 'autocomplete="new-password"') +
        campo('Repita a senha', 'lgSenha2', 'password', 'autocomplete="new-password"');
      $('lgBtn').textContent = 'Criar e entrar';
      $('lgBtn').hidden = false;
      if (m === 'setup' && temUsuarios) { alt.hidden = false; alt.textContent = 'Voltar para o login'; }
      setTimeout(() => $('lgNome')?.focus(), 50);
    } else {
      $('lgTitulo').textContent = 'Acesso ainda não liberado';
      $('lgTexto').textContent = texto;
      $('lgCampos').innerHTML = '';
      $('lgBtn').hidden = true;
    }
  }

  let temUsuarios = false;

  $('lgAlt').addEventListener('click', () => mostrar(modo === 'login' ? 'setup' : 'login'));

  $('fLogin').addEventListener('submit', async ev => {
    ev.preventDefault();
    const btn = $('lgBtn'), err = $('lgErro');
    err.textContent = '';
    if (modo === 'login') {
      if (Date.now() < travadoAte) { err.textContent = 'Muitas tentativas. Aguarde ' + Math.ceil((travadoAte - Date.now()) / 1000) + ' s.'; return; }
      const login = limpaLogin($('lgUser').value), senha = $('lgSenha').value;
      if (!login || !senha) { err.textContent = 'Preencha usuário e senha.'; return; }
      btn.disabled = true; btn.textContent = 'Verificando…';
      try {
        const s = await refUsuario(loginOk(login) ? login : 'x-invalido').get();
        const u = s.exists ? s.data() : null;
        const cr = u ? await credencial(u) : null;
        const ok = u && u.ativo !== false && cr.hash && iguais(await derivar(senha, cr.salt, cr.iter), cr.hash);
        if (!ok) {
          falhas++;
          if (falhas >= 5) { travadoAte = Date.now() + 30000; falhas = 0; }
          err.textContent = u && u.ativo === false ? 'Este usuário está desativado. Fale com o administrador.' : 'Usuário ou senha incorretos.';
          $('lgSenha').value = '';
          return;
        }
        falhas = 0;
        if (cr.trocar) { pendenteTroca = { u, atual: senha }; mostrar('trocar'); return; }
        entrar(Object.assign({}, u, { ver: cr.ver }));
        resolver && resolver();
      } catch (e) {
        err.textContent = 'Não foi possível verificar agora. Tente de novo.';
      } finally {
        btn.disabled = false; if (modo === 'login') btn.textContent = 'Entrar';
      }
    } else if (modo === 'trocar') {
      const s1 = $('lgSenha').value, s2 = $('lgSenha2').value;
      if (!pendenteTroca) { mostrar('login'); return; }
      if (!senhaOk(s1)) { err.textContent = 'A nova senha precisa de pelo menos 8 caracteres.'; return; }
      if (s1 !== s2) { err.textContent = 'As senhas não conferem.'; return; }
      if (s1 === pendenteTroca.atual) { err.textContent = 'A nova senha precisa ser diferente da senha inicial.'; return; }
      btn.disabled = true; btn.textContent = 'Salvando…';
      try {
        const h = await novoHash(s1);
        await refSenha(pendenteTroca.u.login).set({ login: pendenteTroca.u.login, ...h, em: Date.now() });
        const u = Object.assign({}, pendenteTroca.u, { ver: h.ver });
        pendenteTroca = null;
        App.util.toast('Senha alterada. Bem-vindo(a)!');
        entrar(u);
        resolver && resolver();
      } catch (e) {
        err.textContent = 'Não foi possível salvar a nova senha. Tente de novo.';
      } finally {
        btn.disabled = false; btn.textContent = 'Salvar nova senha';
      }
    } else if (modo === 'setup') {
      const nome = $('lgNome').value.trim(), login = limpaLogin($('lgUser').value), s1 = $('lgSenha').value, s2 = $('lgSenha2').value;
      if (!nome) { err.textContent = 'Informe seu nome.'; return; }
      if (!loginOk(login)) { err.textContent = 'Usuário: 2 a 32 letras minúsculas, números, ponto, hífen ou sublinhado.'; return; }
      if (!senhaOk(s1)) { err.textContent = 'A senha precisa de pelo menos 8 caracteres.'; return; }
      if (s1 !== s2) { err.textContent = 'As senhas não conferem.'; return; }
      btn.disabled = true; btn.textContent = 'Criando…';
      try {
        const ref = refUsuario(login);
        const ex = await ref.get();
        if (ex.exists) { err.textContent = 'Este usuário já existe. Escolha outro.'; return; }
        const u = { login, nome, papel: 'admin', crm: '', ativo: true, criadoEm: Date.now(), criadoPor: 'dono da agenda', ...(await novoHash(s1)) };
        await ref.set(u);
        entrar(u);
        resolver && resolver();
      } catch (e) {
        err.textContent = msgErro(e);
      } finally {
        btn.disabled = false; btn.textContent = 'Criar e entrar';
      }
    }
  });

  App.autenticar = () => new Promise(async res => {
    resolver = res;
    const s = lerSessao();
    if (s && s.exp > Date.now()) {
      try {
        const d = await refUsuario(s.login).get();
        const u = d.exists ? d.data() : null;
        const cr = u ? await credencial(u) : null;
        if (u && u.ativo !== false && !cr.trocar && cr.ver === s.ver) { entrar(Object.assign({}, u, { ver: cr.ver })); res(); return; }
      } catch (e) {}
      apagarSessao();
    }
    try {
      const q = await App.db.collection('usuarios').limit(1).get();
      temUsuarios = !q.empty;
    } catch (e) { temUsuarios = true; }
    if (temUsuarios) mostrar('login');
    else if (App.plataformaDono || App.plataformaAdmin) mostrar('setup');
    else mostrar('bloqueado', 'Nenhum usuário foi cadastrado ainda. Peça ao administrador da agenda para criar o seu acesso.');
  });

  // ---------- usuários (lista viva, médicos executores) ----------
  let usuarios = [], subU = null;
  function assinarUsuarios() {
    if (subU || !App.db) return;
    subU = App.db.collection('usuarios').onSnapshot(s => {
      usuarios = s.docs.map(d => d.data()).filter(Boolean).sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'));
      const dl = $('listaMedicos');
      dl.textContent = '';
      for (const u of usuarios) {
        if (u.papel !== 'medico' || u.ativo === false) continue;
        const o = document.createElement('option');
        o.value = u.crm ? u.nome + ' — CRM ' + u.crm : u.nome;
        dl.append(o);
      }
      if ($('dlgUsuarios')?.open) desenharLista();
    }, () => {});
  }

  // ---------- diálogo de usuários ----------
  function criarDialogo() {
    if ($('dlgUsuarios')) return;
    const opts = Object.entries(PAPEIS).map(([k, p]) => `<option value="${k}">${esc(p.nome)}</option>`).join('');
    const d = document.createElement('dialog');
    d.id = 'dlgUsuarios';
    d.style.width = 'min(760px, calc(100vw - 24px))';
    d.innerHTML = `
      <div class="dh"><h2>Usuários e permissões</h2><p>Cada pessoa entra com o próprio usuário e senha.</p></div>
      <div class="db">
        <div style="overflow-x:auto"><table class="utab"><thead><tr><th>Nome</th><th>Usuário</th><th>Papel</th><th>Ativo</th><th></th></tr></thead><tbody id="uLista"></tbody></table></div>
        <form id="fUsuario" style="display:grid;gap:10px;border-top:1px solid var(--line);padding-top:14px">
          <strong>Novo usuário</strong>
          <div class="unovo">
            <label>Nome completo <input id="uNome" maxlength="80" autocomplete="off"></label>
            <label>Usuário (sem espaços) <input id="uLogin" maxlength="32" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
            <label>Papel <select id="uPapel">${opts}</select></label>
            <label>CRM (médicos) <input id="uCrm" maxlength="20" autocomplete="off"></label>
            <label>Senha inicial (mín. 8) <input id="uSenha" type="password" autocomplete="new-password"></label>
            <div style="display:flex;align-items:flex-end"><button class="btn pri" type="submit" id="uCriar" style="width:100%">Criar usuário</button></div>
          </div>
          <p id="uPapelDesc" style="margin:0;font-size:14px;color:var(--mut)"></p>
        </form>
        <p class="err" id="uErro"></p>
      </div>
      <div class="acoes"><button type="button" class="btn" id="uFechar">Fechar</button></div>`;
    document.body.append(d);
    const desc = () => { $('uPapelDesc').textContent = PAPEIS[$('uPapel').value].desc; };
    $('uPapel').value = 'recepcao'; desc();
    $('uPapel').addEventListener('change', desc);
    $('uFechar').addEventListener('click', () => d.close());
    $('fUsuario').addEventListener('submit', criarUsuario);
    $('uLista').addEventListener('click', acaoLista);
    $('uLista').addEventListener('change', mudancaLista);
  }

  function abrirUsuarios() {
    if (!App.pode('usuarios')) return;
    criarDialogo();
    $('uErro').textContent = '';
    desenharLista();
    $('dlgUsuarios').showModal();
  }

  const admsAtivos = () => usuarios.filter(u => u.papel === 'admin' && u.ativo !== false).length;

  function desenharLista() {
    const opts = sel => Object.entries(PAPEIS).map(([k, p]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${esc(p.nome)}</option>`).join('');
    $('uLista').innerHTML = usuarios.map(u => {
      const eu = App.sessao && u.login === App.sessao.login;
      const l = esc(u.login);
      return `<tr data-l="${l}">
        <td>${esc(u.nome)}${u.crm ? `<br><small style="color:var(--mut)">CRM ${esc(u.crm)}</small>` : ''}${eu ? ' <span class="papel-tag">você</span>' : ''}</td>
        <td>${l}</td>
        <td><select data-a="papel" aria-label="Papel de ${esc(u.nome)}"${eu ? ' disabled' : ''}>${opts(u.papel)}</select></td>
        <td><input type="checkbox" data-a="ativo" aria-label="Ativo"${u.ativo !== false ? ' checked' : ''}${eu ? ' disabled' : ''}></td>
        <td style="white-space:nowrap"><button class="btn" type="button" data-a="senha">Nova senha</button>${eu ? '' : ' <button class="btn del" type="button" data-a="excluir">Excluir</button>'}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="5">Nenhum usuário.</td></tr>';
  }

  async function criarUsuario(ev) {
    ev.preventDefault();
    const err = $('uErro');
    err.textContent = '';
    const nome = $('uNome').value.trim(), login = limpaLogin($('uLogin').value), papel = $('uPapel').value, crm = $('uCrm').value.trim(), senha = $('uSenha').value;
    if (!nome) { err.textContent = 'Informe o nome.'; return; }
    if (!loginOk(login)) { err.textContent = 'Usuário: 2 a 32 letras minúsculas, números, ponto, hífen ou sublinhado.'; return; }
    if (!PAPEIS[papel]) return;
    if (!senhaOk(senha)) { err.textContent = 'A senha inicial precisa de pelo menos 8 caracteres.'; return; }
    const b = $('uCriar');
    b.disabled = true;
    try {
      const ref = refUsuario(login);
      if ((await ref.get()).exists) { err.textContent = 'Já existe um usuário "' + login + '".'; return; }
      await ref.set({ login, nome, papel, crm, ativo: true, criadoEm: Date.now(), criadoPor: App.sessao.login, trocarSenha: true, senhaDefinidaEm: Date.now(), ...(await novoHash(senha)) });
      $('fUsuario').reset(); $('uPapel').value = 'recepcao'; $('uPapelDesc').textContent = PAPEIS.recepcao.desc;
      App.util.toast('Usuário ' + login + ' criado. Passe a senha inicial para a pessoa.');
    } catch (e) { err.textContent = msgErro(e); }
    finally { b.disabled = false; }
  }

  async function mudancaLista(ev) {
    const tr = ev.target.closest('tr'), a = ev.target.dataset.a;
    if (!tr || !a) return;
    const login = tr.dataset.l, u = usuarios.find(x => x.login === login);
    if (!u) return;
    const err = $('uErro');
    err.textContent = '';
    const patch = a === 'papel' ? { papel: ev.target.value } : { ativo: ev.target.checked };
    const perdeAdmin = u.papel === 'admin' && u.ativo !== false && ((a === 'papel' && patch.papel !== 'admin') || (a === 'ativo' && !patch.ativo));
    if (perdeAdmin && admsAtivos() <= 1) { err.textContent = 'Precisa ficar pelo menos um administrador ativo.'; desenharLista(); return; }
    try { await refUsuario(login).update(patch); App.util.toast('Usuário ' + login + ' atualizado.'); }
    catch (e) { err.textContent = msgErro(e); desenharLista(); }
  }

  async function acaoLista(ev) {
    const b = ev.target.closest('button[data-a]');
    if (!b) return;
    const tr = b.closest('tr'), login = tr.dataset.l, u = usuarios.find(x => x.login === login), err = $('uErro');
    if (!u) return;
    err.textContent = '';
    if (b.dataset.a === 'excluir') {
      if (u.papel === 'admin' && u.ativo !== false && admsAtivos() <= 1) { err.textContent = 'Precisa ficar pelo menos um administrador ativo.'; return; }
      if (!b.dataset.c) { b.dataset.c = '1'; b.textContent = 'Confirmar exclusão'; return; }
      try { await refUsuario(login).delete(); App.util.toast('Usuário ' + login + ' excluído.'); }
      catch (e) { err.textContent = msgErro(e); }
      return;
    }
    if (b.dataset.a === 'senha') {
      const td = b.parentElement;
      if (td.querySelector('input[type=password]')) return;
      const i = document.createElement('input');
      i.type = 'password'; i.autocomplete = 'new-password'; i.placeholder = 'Nova senha (mín. 8)';
      i.style.cssText = 'min-height:40px;font-size:16px;width:170px;margin-right:6px';
      const ok = document.createElement('button');
      ok.type = 'button'; ok.className = 'btn pri'; ok.textContent = 'Salvar';
      td.prepend(i, ok);
      i.focus();
      ok.addEventListener('click', async () => {
        if (!senhaOk(i.value)) { err.textContent = 'A senha precisa de pelo menos 8 caracteres.'; return; }
        ok.disabled = true;
        try {
          await refUsuario(login).update(Object.assign(await novoHash(i.value), { senhaDefinidaEm: Date.now(), trocarSenha: App.sessao.login !== login }));
          App.util.toast('Senha de ' + login + ' alterada.' + (App.sessao.login === login ? ' Use a nova senha no próximo login.' : ''));
          if (App.sessao.login === login) { const s = await refUsuario(login).get(); App.sessao.ver = s.data().ver; gravarSessao(App.sessao); }
          desenharLista();
        } catch (e) { err.textContent = msgErro(e); ok.disabled = false; }
      });
    }
  }
}
