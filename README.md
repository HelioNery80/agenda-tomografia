# Agenda de tomografia — Alpha Ribimagem

Agenda compartilhada para marcar exames de tomografia computadorizada em dias úteis, de 15 em 15 minutos (08:30–11:30 e 14:00–17:00).

## O que faz
- Visões **Dia, Semana e Mês**; ao clicar num horário livre ele fica reservado na hora para todos (trava com lease + confirmação).
- Campos de paciente, exame, **médico solicitante**, **médico executor**, telefone, observações e **anexos** (pedido médico, imagens, PDF).
- **Login** com usuário e senha (senhas guardadas só como hash PBKDF2) e **papéis**: Administrador, Recepção, Médico, Técnico, Somente consulta.
- Painel de **administração**: bloqueio de feriados e horários, lista e cancelamento de agendamentos.
- **PDF** da agenda do dia, da semana ou do mês, com o logo.

## Onde roda
É um artefato do claude.ai: usa as capacidades `db`, `assets`, `user` e `downloads` da plataforma para banco compartilhado, anexos e downloads. Aberto fora do claude.ai (por exemplo, no GitHub Pages), a página carrega mas não conecta ao banco. Este repositório guarda o código-fonte.

## Estrutura
Veja [PROJECT_MAP.md](PROJECT_MAP.md).

O logo da Alpha Ribimagem pertence à clínica e é usado com autorização.
