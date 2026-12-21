// Login e usuários quando a agenda roda fora do claude.ai, com o Supabase.
// Cada usuário é uma conta do Supabase Auth; o papel fica na tabela "perfis".
// O banco (RLS) só libera os dados para quem tem perfil ativo.
if (window.AGENDA_SUPABASE) {
  const App = window.App;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DOMINIO = '@usuarios.agenda-tomografia.app';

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

  const limpaLogin = s => String(s || '').trim().toLowerCase();
  const loginOk = s => /^[a-z0-9][a-z0-9._-]{1,31}$/.test(s);
  const senhaOk = s => String(s || '').length >= 8;
  const emailDe = login => login + DOMINIO;
  const msgErro = e => {
    const m = (e && e.message) || '';
    if (/already registered|already exists|duplicate/i.test(m)) return 'Este usuário já existe. Escolha outro.';
    if (/apenas administradores|not allowed|permission|row-level/i.test(m)) return 'Sem permissão para esta ação.';
    return m || 'Não foi possível concluir. Tente de novo.';
  };

  async function carregarPerfil() {
    const { data: u } = await App.sb.auth.getUser();
    if (!u || !u.user) return null;
    const { data, error } = await App.sb.from('perfis').select('*').eq('user_id', u.user.id).maybeSingle();
    if (error || !data) return null;
    return data;
  }

  function entrar(p) {
    App.sessao = { uid: p.user_id, login: p.login, nome: p.nome, papel: p.papel };
    $('operador').value = p.nome;
    $('login').hidden = true;
    document.body.classList.remove('travado');
    desenharSessao();
    carregarUsuarios();
  }

  async function sair() {
    try { await App.sb.auth.signOut(); } catch (e) {}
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
  let resolver = null, falhas = 0, travadoAte = 0, modo = 'login', pendente = null;
  const campo = (rot, id, tipo, extra) => `<label>${rot}<input id="${id}" type="${tipo}" ${extra || ''}></label>`;

  function mostrar(m, texto) {
    modo = m;
    $('login').hidden = false;
    $('lgErro').textContent = '';
    $('lgAlt').hidden = true;
    if (m === 'login') {
      $('lgTitulo').textContent = 'Entrar';
      $('lgTexto').textContent = texto || '';
      $('lgCampos').innerHTML = campo('Usuário', 'lgUser', 'text', 'autocomplete="username" autocapitalize="none" spellcheck="false"') +
        campo('Senha', 'lgSenha', 'password', 'autocomplete="current-password"');
      $('lgBtn').textContent = 'Entrar'; $('lgBtn').hidden = false;
      setTimeout(() => $('lgUser')?.focus(), 50);
    } else if (m === 'trocar') {
      $('lgTitulo').textContent = 'Crie sua nova senha';
      $('lgTexto').textContent = 'Primeiro acesso: por segurança, troque a senha inicial que o administrador passou para você.';
      $('lgCampos').innerHTML = campo('Nova senha (mínimo 8 caracteres)', 'lgSenha', 'password', 'autocomplete="new-password"') +
        campo('Repita a nova senha', 'lgSenha2', 'password', 'autocomplete="new-password"');
      $('lgBtn').textContent = 'Salvar nova senha'; $('lgBtn').hidden = false;
      setTimeout(() => $('lgSenha')?.focus(), 50);
    } else {
      $('lgTitulo').textContent = 'Criar administrador';
      $('lgTexto').textContent = 'Primeiro acesso: crie o usuário administrador. Com ele você cadastra os outros usuários e escolhe o que cada um pode fazer.';
      $('lgCampos').innerHTML = campo('Seu nome', 'lgNome', 'text', 'autocomplete="name" maxlength="80"') +
        campo('Usuário (sem espaços)', 'lgUser', 'text', 'autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="32"') +
        campo('Senha (mínimo 8 caracteres)', 'lgSenha', 'password', 'autocomplete="new-password"') +
        campo('Repita a senha', 'lgSenha2', 'password', 'autocomplete="new-password"');
      $('lgBtn').textContent = 'Criar e entrar'; $('lgBtn').hidden = false;
      setTimeout(() => $('lgNome')?.focus(), 50);
    }
  }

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
        const { error } = await App.sb.auth.signInWithPassword({ email: emailDe(login), password: senha });
        if (error) {
          falhas++; if (falhas >= 5) { travadoAte = Date.now() + 30000; falhas = 0; }
          err.textContent = 'Usuário ou senha incorretos.'; $('lgSenha').value = ''; return;
        }
        const p = await carregarPerfil();
        if (!p || p.ativo === false) { await App.sb.auth.signOut(); err.textContent = 'Este usuário está desativado ou sem acesso. Fale com o administrador.'; return; }
        falhas = 0;
        if (p.trocar_senha) { pendente = { p, atual: senha }; mostrar('trocar'); return; }
        entrar(p); resolver && resolver();
      } catch (e) { err.textContent = 'Não foi possível verificar agora. Tente de novo.'; }
      finally { btn.disabled = false; if (modo === 'login') btn.textContent = 'Entrar'; }
    } else if (modo === 'trocar') {
      const s1 = $('lgSenha').value, s2 = $('lgSenha2').value;
      if (!pendente) { mostrar('login'); return; }
      if (!senhaOk(s1)) { err.textContent = 'A nova senha precisa de pelo menos 8 caracteres.'; return; }
      if (s1 !== s2) { err.textContent = 'As senhas não conferem.'; return; }
      if (pendente.atual && s1 === pendente.atual) { err.textContent = 'A nova senha precisa ser diferente da senha inicial.'; return; }
      btn.disabled = true; btn.textContent = 'Salvando…';
      try {
        const up = await App.sb.auth.updateUser({ password: s1 });
        if (up.error) throw up.error;
        const r = await App.sb.rpc('senha_trocada');
        if (r.error) throw r.error;
        const p = Object.assign({}, pendente.p, { trocar_senha: false });
        pendente = null;
        App.util.toast('Senha alterada. Bem-vindo(a)!');
        entrar(p); resolver && resolver();
      } catch (e) { err.textContent = msgErro(e); }
      finally { btn.disabled = false; btn.textContent = 'Salvar nova senha'; }
    } else {
      const nome = $('lgNome').value.trim(), login = limpaLogin($('lgUser').value), s1 = $('lgSenha').value, s2 = $('lgSenha2').value;
      if (!nome) { err.textContent = 'Informe seu nome.'; return; }
      if (!loginOk(login)) { err.textContent = 'Usuário: 2 a 32 letras minúsculas, números, ponto, hífen ou sublinhado.'; return; }
      if (!senhaOk(s1)) { err.textContent = 'A senha precisa de pelo menos 8 caracteres.'; return; }
      if (s1 !== s2) { err.textContent = 'As senhas não conferem.'; return; }
      btn.disabled = true; btn.textContent = 'Criando…';
      try {
        const { data, error } = await App.sb.auth.signUp({ email: emailDe(login), password: s1 });
        if (error) throw error;
        if (!data.session) throw new Error('No Supabase, desligue "Confirm email" em Authentication → Sign In / Providers → Email e tente de novo.');
        const r = await App.sb.rpc('bootstrap_admin', { p_login: login, p_nome: nome });
        if (r.error) throw r.error;
        const p = await carregarPerfil();
        entrar(p); resolver && resolver();
      } catch (e) { err.textContent = msgErro(e); }
      finally { btn.disabled = false; btn.textContent = 'Criar e entrar'; }
    }
  });

  App.autenticar = () => new Promise(async res => {
    resolver = res;
    try {
      const { data } = await App.sb.auth.getSession();
      if (data && data.session) {
        const p = await carregarPerfil();
        if (p && p.ativo !== false) {
          if (p.trocar_senha) { pendente = { p, atual: null }; mostrar('trocar'); return; }
          entrar(p); res(); return;
        }
        await App.sb.auth.signOut();
      }
    } catch (e) {}
    let tem = true;
    try { const r = await App.sb.rpc('tem_usuarios'); if (!r.error) tem = !!r.data; } catch (e) {}
    mostrar(tem ? 'login' : 'setup');
  });

  // ---------- usuários ----------
  let usuarios = [];
  async function carregarUsuarios() {
    const { data, error } = await App.sb.from('perfis').select('*').order('nome');
    if (error) return;
    usuarios = data || [];
    const dl = $('listaMedicos');
    dl.textContent = '';
    for (const u of usuarios) {
      if (u.papel !== 'medico' || u.ativo === false) continue;
      const o = document.createElement('option');
      o.value = u.crm ? u.nome + ' — CRM ' + u.crm : u.nome;
      dl.append(o);
    }
    if ($('dlgUsuarios')?.open) desenharLista();
  }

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

  async function abrirUsuarios() {
    if (!App.pode('usuarios')) return;
    criarDialogo();
    $('uErro').textContent = '';
    await carregarUsuarios();
    desenharLista();
    $('dlgUsuarios').showModal();
  }

  function desenharLista() {
    const opts = sel => Object.entries(PAPEIS).map(([k, p]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${esc(p.nome)}</option>`).join('');
    $('uLista').innerHTML = usuarios.map(u => {
      const eu = App.sessao && u.user_id === App.sessao.uid;
      return `<tr data-u="${esc(u.user_id)}">
        <td>${esc(u.nome)}${u.crm ? `<br><small style="color:var(--mut)">CRM ${esc(u.crm)}</small>` : ''}${eu ? ' <span class="papel-tag">você</span>' : ''}</td>
        <td>${esc(u.login)}</td>
        <td><select data-a="papel" aria-label="Papel de ${esc(u.nome)}"${eu ? ' disabled' : ''}>${opts(u.papel)}</select></td>
        <td><input type="checkbox" data-a="ativo" aria-label="Ativo"${u.ativo !== false ? ' checked' : ''}${eu ? ' disabled' : ''}></td>
        <td style="white-space:nowrap"><button class="btn" type="button" data-a="senha">Nova senha</button>${eu ? '' : ' <button class="btn del" type="button" data-a="excluir">Excluir</button>'}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="5">Nenhum usuário.</td></tr>';
  }

  async function criarUsuario(ev) {
    ev.preventDefault();
    const err = $('uErro'); err.textContent = '';
    const nome = $('uNome').value.trim(), login = limpaLogin($('uLogin').value), papel = $('uPapel').value, crm = $('uCrm').value.trim(), senha = $('uSenha').value;
    if (!nome) { err.textContent = 'Informe o nome.'; return; }
    if (!loginOk(login)) { err.textContent = 'Usuário: 2 a 32 letras minúsculas, números, ponto, hífen ou sublinhado.'; return; }
    if (!PAPEIS[papel]) return;
    if (!senhaOk(senha)) { err.textContent = 'A senha inicial precisa de pelo menos 8 caracteres.'; return; }
    if (usuarios.some(u => u.login === login)) { err.textContent = 'Já existe um usuário "' + login + '".'; return; }
    const b = $('uCriar'); b.disabled = true;
    try {
      // Um segundo cliente cria a conta sem trocar a sessão do administrador
      const tmp = window.supabase.createClient(App.sbCfg.url, App.sbCfg.key, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'agTC.tmp' } });
      const { data, error } = await tmp.auth.signUp({ email: emailDe(login), password: senha });
      if (error) throw error;
      if (!data.user) throw new Error('A conta não foi criada.');
      const r = await App.sb.rpc('admin_criar_perfil', { p_user: data.user.id, p_login: login, p_nome: nome, p_papel: papel, p_crm: crm });
      if (r.error) throw r.error;
      $('fUsuario').reset(); $('uPapel').value = 'recepcao'; $('uPapelDesc').textContent = PAPEIS.recepcao.desc;
      App.util.toast('Usuário ' + login + ' criado. Passe a senha inicial para a pessoa.');
      await carregarUsuarios();
    } catch (e) { err.textContent = msgErro(e); }
    finally { b.disabled = false; }
  }

  async function mudancaLista(ev) {
    const tr = ev.target.closest('tr'), a = ev.target.dataset.a;
    if (!tr || !a) return;
    const u = usuarios.find(x => x.user_id === tr.dataset.u);
    if (!u) return;
    const err = $('uErro'); err.textContent = '';
    const papel = a === 'papel' ? ev.target.value : u.papel;
    const ativo = a === 'ativo' ? ev.target.checked : u.ativo !== false;
    const r = await App.sb.rpc('admin_atualizar_perfil', { p_user: u.user_id, p_papel: papel, p_ativo: ativo });
    if (r.error) { err.textContent = msgErro(r.error); desenharLista(); return; }
    App.util.toast('Usuário ' + u.login + ' atualizado.');
    await carregarUsuarios();
  }

  async function acaoLista(ev) {
    const b = ev.target.closest('button[data-a]');
    if (!b) return;
    const tr = b.closest('tr'), u = usuarios.find(x => x.user_id === tr.dataset.u), err = $('uErro');
    if (!u) return;
    err.textContent = '';
    if (b.dataset.a === 'excluir') {
      if (!b.dataset.c) { b.dataset.c = '1'; b.textContent = 'Confirmar exclusão'; return; }
      const r = await App.sb.rpc('admin_excluir', { p_user: u.user_id });
      if (r.error) { err.textContent = msgErro(r.error); return; }
      App.util.toast('Usuário ' + u.login + ' excluído.');
      await carregarUsuarios();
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
      td.prepend(i, ok); i.focus();
      ok.addEventListener('click', async () => {
        if (!senhaOk(i.value)) { err.textContent = 'A senha precisa de pelo menos 8 caracteres.'; return; }
        ok.disabled = true;
        const r = await App.sb.rpc('admin_senha', { p_user: u.user_id, p_senha: i.value });
        if (r.error) { err.textContent = msgErro(r.error); ok.disabled = false; return; }
        App.util.toast('Senha de ' + u.login + ' alterada.');
        desenharLista();
      });
    }
  }
}
