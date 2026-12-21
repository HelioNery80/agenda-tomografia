# PROJECT_MAP — Agenda de tomografia

Página HTML estática publicada como artefato do claude.ai (usa as capacidades `db`, `assets`, `user`, `downloads` da plataforma; não roda fora dela).

```
agenda-tc/
├── index.html        Estrutura da página, CSS, diálogos; carrega jsPDF e os scripts abaixo, nesta ordem
├── js/auth.js        Tela de login (futurista, com logo), papéis/permissões e cadastro de usuários (senhas em hash PBKDF2)
├── js/supabase-adapter.js  Versão GitHub Pages: db/assets/user/downloads sobre o Supabase
├── js/auth-supabase.js    Versão GitHub Pages: login e usuários via Supabase Auth + tabela perfis
├── config.js (só no repo) URL e chave pública do Supabase
├── supabase/schema.sql    Tabelas, RLS, funções e bucket do Supabase
├── js/core.js        Núcleo: window.App (estado, banco, horários, visões dia/semana/mês, reserva com trava, diálogos)
├── js/copiar.js      Copiar um agendamento e colar (duplicar) em horários livres, com faixa "Colando"
├── js/triagem.js     Triagem do paciente (checklist Sim/Não) em quadro lateral no novo agendamento e editável nos detalhes
├── js/anexos.js      Anexos (pedidos médicos, imagens, PDF) no formulário de agendamento e nos detalhes
├── js/impressao.js   Gera PDF da agenda do dia, semana ou mês e oferece para baixar/imprimir
├── logo-cor.png      Logo colorido pequeno usado no PDF
├── logo-branco.svg   Logo Alpha Ribimagem (opção 01, versão branca) usado no cabeçalho
├── js/admin.js       Painel do administrador (dono/Editores): bloqueios, lista e cancelamento, relatórios (por usuário, situação, cancelamentos; PDF)
└── logos/            Propostas 01–06 e arquivos finais da opção 01 escolhida (alpha-ribimagem*.svg/png, texto em vetor)
```

## Dados (db)
- `slots/{AAAA-MM-DD_HHMM}`: `{date, time, status:'hold'|'booked', holdBy, holdUntil, operador, operadorLogin, paciente, exame, solicitante, executor, telefone, obs, criadoEm, anexos:[{id,nome,tipo,tam}], situacao, transfUnimed, triagem:{alergiaContraste,diabetes,metformina,gravidez,irc,renal65,creatinina,creatininaData,alergiaAlimentar,contrastadoAntes,oncologico,hipertensao,controlado,controladoQual,guia}, triagemPor, triagemEm}`
- `usuarios/{login}`: `{login, nome, papel:'admin'|'recepcao'|'medico'|'tecnico'|'consulta', crm, ativo, salt, hash, iter, ver}` — só dono/Editor da plataforma grava
- `cancelamentos/{chave_horario}_{ms}`: cópia do agendamento cancelado + `canceladoPor`, `canceladoEm` (para relatórios)
- `bloqueios/{AAAA-MM-DD}` (dia inteiro) ou `bloqueios/{AAAA-MM-DD_HHMM}` (um horário): `{date, time|null, motivo, por}` — só admin escreve

## Horários
Dias úteis; 08:30–11:30 e 14:00–17:00, de 15 em 15 min (último início 11:15 e 16:45).
