# Plano: SMTP e templates de e-mail do Supabase

Atualizado em 14/12/2026.

## Objetivo

Ativar um provedor SMTP gratuito para o Supabase Auth e publicar os templates
de autenticação em português e com a identidade visual do Táxi Náutico, sem
alterar os gatilhos, destinatários ou fluxos de autenticação existentes.

## Estado atual

- Os seis templates HTML e seus arquivos de texto simples estão em
  `supabase/templates/auth/`.
- O gerador é executado com `npm run emails:generate`.
- O `supabase/config.toml` aponta para os templates para uso local; isso não
  publica os templates no projeto hospedado.
- O projeto de produção ainda usa os templates padrão do Supabase. O painel
  informa que é necessário configurar SMTP personalizado ou fazer upgrade para
  editar os templates.
- O SMTP padrão do Supabase é limitado a endereços autorizados da equipe e,
  segundo a documentação consultada em 14/12/2026, a 2 mensagens por hora.
- A opção gratuita considerada é o Resend Free: 3.000 e-mails por mês e limite
  de 100 por dia, conforme a página de preços consultada em 14/12/2026. Limites
  e preços podem mudar; confira-os antes de ativar.
- O repositório não implementa envios transacionais de viagens, pagamentos ou
  notificações administrativas. Este plano cobre os templates do Supabase Auth.

## Etapas do responsável pela conta

1. Criar uma conta no Resend e verificar um domínio que controla. Seguir os
   registros DNS SPF/DKIM indicados pelo Resend; não inventar nem reutilizar
   registros de outro provedor.
2. Criar uma chave de API SMTP no Resend. Mantê-la privada: não enviar pelo
   chat, não gravar no repositório e não usar em variável `VITE_`.
3. No projeto de produção `TaxiNautico`, abrir
   **Authentication → Emails → SMTP Settings** e configurar:
   - Remetente: endereço no domínio verificado.
   - Nome do remetente: `Táxi Náutico`.
   - Host: `smtp.resend.com`.
   - Porta: `465`.
   - Usuário: `resend`.
   - Senha: chave SMTP/API do Resend.
4. Salvar e validar no próprio painel. Não enviar a chave pelo chat. Depois,
   avisar apenas: **“SMTP pronto”**.

## Etapas após o SMTP estar ativo

1. No mesmo projeto, abrir **Authentication → Emails → Templates**.
2. Para cada tipo abaixo, atualizar o assunto e colar o HTML gerado do arquivo
   correspondente:

   | Tipo no Supabase | Arquivo HTML | Assunto |
   | --- | --- | --- |
   | Confirm sign up | `confirmation.html` | `Confirme seu e-mail \| Táxi Náutico` |
   | Invite user | `invite.html` | `Seu convite para o Táxi Náutico` |
   | Reset password | `recovery.html` | `Recupere seu acesso \| Táxi Náutico` |
   | Magic link or OTP | `magic_link.html` | `Seu link seguro de acesso \| Táxi Náutico` |
   | Change email address | `email_change.html` | `Confirme seu novo e-mail \| Táxi Náutico` |
   | Reauthentication | `reauthentication.html` | `{{ .Token }} é seu código de verificação \| Táxi Náutico` |

3. Preservar os placeholders seguros do Supabase, especialmente
   `{{ .ConfirmationURL }}` nos links, `{{ .Token }}` no código de verificação,
   `{{ .Data.full_name }}` para o nome e `{{ .NewEmail }}` na troca de e-mail.
   Não construir links de recuperação manualmente.
4. Salvar cada template e conferir que o conteúdo exibido no painel ficou em
   português. Não ativar notificações de segurança que estejam desligadas nem
   alterar as regras de envio.
5. Testar confirmação de cadastro, recuperação de senha e convite apenas com
   contas controladas pela equipe. Conferir idioma, botão, link seguro e
   remetente; não usar endereços de clientes como teste.
6. Confirmar a entrega em Gmail e Outlook e em visualização móvel antes de
   considerar a compatibilidade validada. Esses testes ainda não foram feitos.

## Limitações e segurança

- Os arquivos `.txt` são gerados para referência, mas a configuração nativa dos
  templates do Supabase aceita HTML; eles não criam uma alternativa MIME em
  texto simples.
- Configurar SMTP troca o serviço de transporte dos e-mails Auth para o Resend,
  mas não altera os gatilhos, destinatários ou regras da aplicação.
- Não usar o Send Email Hook neste plano: ele mudaria a arquitetura de envio.
- Não fazer upgrade pago sem revisar e aprovar o custo.
- Nenhuma credencial deve ser compartilhada no chat ou adicionada ao código.
