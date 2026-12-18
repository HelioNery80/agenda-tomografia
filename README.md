# Agenda de tomografia — Alpha Ribimagem

Agenda compartilhada para marcar exames de tomografia computadorizada em dias úteis, de 15 em 15 minutos (08:30–11:30 e 14:00–17:00).

## O que faz
- Visões **Dia, Semana e Mês**; ao clicar num horário livre ele fica reservado na hora para todos (trava com lease + confirmação).
- Campos de paciente, exame, **médico solicitante**, **médico executor**, telefone, observações e **anexos** (pedido médico, imagens, PDF).
- **Login** com usuário e senha (senhas guardadas só como hash PBKDF2) e **papéis**: Administrador, Recepção, Médico, Técnico, Somente consulta.
- Painel de **administração**: bloqueio de feriados e horários, lista e cancelamento de agendamentos.
- **PDF** da agenda do dia, da semana ou do mês, com o logo.

## Onde roda
O mesmo código funciona de dois jeitos:

1. **claude.ai (artefato):** usa o banco, os anexos e os downloads da plataforma. Não precisa de `config.js`.
2. **GitHub Pages + Supabase:** quando `config.js` tem a URL e a chave pública do Supabase, a agenda usa o Supabase (banco, login e anexos) por meio de `js/supabase-adapter.js` e `js/auth-supabase.js`.

### Configurar a versão do GitHub Pages
1. Crie um projeto no [Supabase](https://supabase.com) (região South America – São Paulo).
2. Em **SQL Editor**, rode o arquivo [`supabase/schema.sql`](supabase/schema.sql) inteiro.
3. Em **Authentication → Sign In / Providers → Email**, desligue **Confirm email**.
4. Em **Project Settings → API**, copie a **Project URL** e a chave **anon public** para `config.js`.
5. No GitHub: **Settings → Pages → Branch `main` / root**.
6. Abra o site: no primeiro acesso aparece **Criar administrador**. Faça isso logo, porque a primeira conta criada vira a administradora.

Segurança: o banco (RLS) só libera dados para usuários com perfil ativo; os anexos ficam num bucket privado com links temporários.

## Estrutura
Veja [PROJECT_MAP.md](PROJECT_MAP.md).

O logo da Alpha Ribimagem pertence à clínica e é usado com autorização.
