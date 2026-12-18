// Adaptador para rodar a agenda fora do claude.ai (GitHub Pages) usando o Supabase.
// Ele oferece as mesmas funções que a agenda usa no claude.ai (db, assets, user, downloads),
// guardando tudo na tabela "docs" e no bucket privado "anexos" do Supabase.
// Só entra em ação quando config.js define window.AGENDA_SUPABASE = { url, key }.
window.AgendaSupabase = {
  async instalar(cfg) {
    if (!cfg || !/^https:\/\//.test(cfg.url || '') || !cfg.key) throw new Error('configuração do Supabase incompleta (config.js).');
    if (!window.supabase) {
      await new Promise((ok, no) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js';
        s.onload = ok; s.onerror = () => no(new Error('não foi possível carregar a biblioteca do Supabase.'));
        document.head.append(s);
      });
    }
    const sb = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, storageKey: 'agTC.auth' } });
    const App = window.App;
    App.modoSupabase = true;
    App.sb = App.sb || sb;
    App.sbCfg = cfg;

    const erro = (e) => { const x = new Error((e && e.message) || 'erro no banco'); x.code = (e && (e.code === '42501' || /row-level security|permission/i.test(e.message || ''))) ? 'invalid_argument' : 'unavailable'; return x; };
    const snapDoc = (id, d) => ({ id, exists: !!d, data: () => d || undefined, metadata: { fromCache: false, hasPendingWrites: false } });
    const meta = { fromCache: false, hasPendingWrites: false };
    const partes = (p) => { const i = p.lastIndexOf('/'); return { col: p.slice(0, i), id: p.slice(i + 1) }; };
    const OPS = { '>=': 'gte', '<=': 'lte', '>': 'gt', '<': 'lt', '==': 'eq', '!=': 'neq' };

    // Realtime: um canal por coleção, avisando os ouvintes quando algo muda
    const canais = new Map();
    function ouvirColecao(col, fn) {
      let c = canais.get(col);
      if (!c) {
        const fns = new Set();
        const ch = sb.channel('docs-' + col + '-' + Math.random().toString(36).slice(2))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'docs', filter: 'col=eq.' + col }, () => fns.forEach((f) => f()))
          .subscribe();
        c = { fns, ch };
        canais.set(col, c);
      }
      c.fns.add(fn);
      return () => { c.fns.delete(fn); if (!c.fns.size) { sb.removeChannel(c.ch); canais.delete(col); } };
    }
    // Repete a leitura em intervalos, como reserva caso o tempo real falhe
    function vigiar(ler, col, next, err) {
      let vivo = true, t = null, pend = false;
      const rodar = async () => {
        if (!vivo) return;
        if (pend) return; pend = true;
        try { const r = await ler(); if (vivo) next(r); } catch (e) { if (vivo && err) err(erro(e)); }
        finally { pend = false; }
      };
      const deb = () => { clearTimeout(t); t = setTimeout(rodar, 150); };
      const off = ouvirColecao(col, deb);
      const iv = setInterval(rodar, 30000);
      rodar();
      return () => { vivo = false; off(); clearInterval(iv); clearTimeout(t); };
    }

    function dref(path) {
      const { col, id } = partes(path);
      const ref = {
        id, path,
        async get() {
          const { data, error } = await sb.from('docs').select('data').eq('path', path).maybeSingle();
          if (error) throw erro(error);
          return snapDoc(id, data ? data.data : null);
        },
        async set(body) {
          const { error } = await sb.from('docs').upsert({ path, col, id, data: body, updated_at: new Date().toISOString() }, { onConflict: 'path' });
          if (error) throw erro(error);
        },
        async update(patch) {
          const { error } = await sb.rpc('doc_merge', { p_path: path, p_patch: patch });
          if (error) throw erro(error);
        },
        async delete() {
          const { error } = await sb.from('docs').delete().eq('path', path);
          if (error) throw erro(error);
        },
        async acquire(o) {
          const { data, error } = await sb.rpc('acquire_lease', { p_path: path, p_holder: String(o.holder), p_ttl_ms: Math.min(600000, Math.max(1000, o.ttlMs || 30000)) });
          if (error) throw erro(error);
          return { acquired: !!data };
        },
        onSnapshot(next, err) { return vigiar(() => ref.get(), col, next, err); },
        collection(sub) { return qref(path + '/' + sub, []); }
      };
      return ref;
    }

    function qref(col, filtros, lim, ord) {
      const q = {
        path: col,
        where: (f, op, v) => qref(col, filtros.concat([[f, op, v]]), lim, ord),
        orderBy: (f, dir) => qref(col, filtros, lim, [f, dir || 'asc']),
        limit: (n) => qref(col, filtros, n, ord),
        async get() {
          let r = sb.from('docs').select('id,data').eq('col', col);
          for (const [f, op, v] of filtros) {
            if (!OPS[op]) throw Object.assign(new Error('filtro não suportado: ' + op), { code: 'invalid_argument' });
            r = r[OPS[op]]('data->>' + f, v);
          }
          r = ord ? r.order('data->>' + ord[0], { ascending: ord[1] !== 'desc' }) : r.order('id');
          if (lim) r = r.limit(lim);
          const { data, error } = await r;
          if (error) throw erro(error);
          const docs = (data || []).map((x) => snapDoc(x.id, x.data));
          return { docs, size: docs.length, empty: !docs.length, docChanges: () => [], metadata: meta };
        },
        onSnapshot(next, err) { return vigiar(() => q.get(), col, next, err); },
        doc: (id) => dref(col + '/' + (id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2)))),
        async add(body) { const r = q.doc(); await r.set(body); return r; }
      };
      return q;
    }

    const db = { doc: dref, collection: (c) => qref(c, []) };

    const assets = {
      async upload(file) {
        const id = (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, '');
        const { error } = await sb.storage.from('anexos').upload(id, file, { contentType: file.type || 'application/octet-stream', upsert: false });
        if (error) throw erro(error);
        return { id, url: '', sizeBytes: file.size, contentType: file.type };
      },
      async delete(id) { await sb.storage.from('anexos').remove([id]); }
    };
    App.urlAnexo = async (id) => {
      const { data, error } = await sb.storage.from('anexos').createSignedUrl(id, 3600);
      if (error) throw erro(error);
      return data.signedUrl;
    };

    const ehAdmin = () => !!(App.sessao && App.sessao.papel === 'admin');
    const user = {
      async isOwner() { return ehAdmin(); },
      async canEdit() { return ehAdmin(); },
      async can() { return true; },
      async id() { return App.sessao ? App.sessao.uid : null; }
    };

    const downloads = {
      async save({ filename, data }) {
        const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]));
        const a = document.createElement('a');
        a.href = url; a.download = filename || 'arquivo';
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }
    };

    const caps = { db, assets, user, downloads };
    window.claude = { use: async (n) => caps[n] || null };
  }
};
