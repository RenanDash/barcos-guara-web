const siteUrl = 'https://www.taxinautico.com.br';
const logoUrl = `${siteUrl}/share-icon.png`;

const greeting = '{{ if .Data.full_name }}Olá, {{ .Data.full_name }}.{{ else }}Olá.{{ end }}';

export const authEmailTemplates = [
  {
    id: 'confirmation',
    subject: 'Confirme seu e-mail | Táxi Náutico',
    preheader: 'Confirme seu endereço para concluir seu cadastro.',
    eyebrow: 'CONFIRMAÇÃO DE CONTA',
    title: 'Seu acesso começa aqui',
    message: `${greeting} Para concluir seu cadastro, confirme seu endereço de e-mail.`,
    actionType: 'link',
    actionLabel: 'Confirmar e-mail',
    note: 'Se você não criou uma conta no Táxi Náutico, pode ignorar esta mensagem.',
  },
  {
    id: 'invite',
    subject: 'Seu convite para o Táxi Náutico',
    preheader: 'Você recebeu um convite para acessar a plataforma.',
    eyebrow: 'CONVITE DE ACESSO',
    title: 'Sua empresa está convidada',
    message: `${greeting} Você recebeu um convite para criar seu acesso à plataforma Táxi Náutico.`,
    actionType: 'link',
    actionLabel: 'Aceitar convite',
    note: 'Se você não esperava este convite, pode ignorar esta mensagem.',
  },
  {
    id: 'recovery',
    subject: 'Recupere seu acesso | Táxi Náutico',
    preheader: 'Use o link seguro para escolher uma nova senha.',
    eyebrow: 'SEGURANÇA DA CONTA',
    title: 'Redefina sua senha',
    message: `${greeting} Recebemos uma solicitação para redefinir a senha da sua conta.`,
    actionType: 'link',
    actionLabel: 'Redefinir senha',
    note: 'Se você não solicitou a redefinição, ignore este e-mail. Sua senha atual não será alterada.',
  },
  {
    id: 'magic_link',
    subject: 'Seu link seguro de acesso | Táxi Náutico',
    preheader: 'Acesse sua conta por este link de uso único.',
    eyebrow: 'ACESSO SEGURO',
    title: 'Acesse sua conta',
    message: `${greeting} Use o link abaixo para entrar no Táxi Náutico. Ele é individual e pode ser usado uma única vez.`,
    actionType: 'link',
    actionLabel: 'Acessar minha conta',
    note: 'Se você não solicitou este acesso, ignore esta mensagem.',
  },
  {
    id: 'email_change',
    subject: 'Confirme seu novo e-mail | Táxi Náutico',
    preheader: 'Confirme a alteração do endereço de e-mail da sua conta.',
    eyebrow: 'ATUALIZAÇÃO DE CONTA',
    title: 'Confirme seu novo e-mail',
    message: `${greeting} Foi solicitada a alteração do e-mail da sua conta para {{ .NewEmail }}.`,
    actionType: 'link',
    actionLabel: 'Confirmar novo e-mail',
    note: 'Se você não solicitou esta alteração, não confirme o link.',
  },
  {
    id: 'reauthentication',
    subject: '{{ .Token }} é seu código de verificação | Táxi Náutico',
    preheader: 'Use este código para confirmar sua identidade.',
    eyebrow: 'VERIFICAÇÃO DE SEGURANÇA',
    title: 'Confirme que é você',
    message: `${greeting} Use o código abaixo para confirmar sua identidade.`,
    actionType: 'code',
    actionLabel: 'Código de verificação',
    note: 'Não compartilhe este código. Se você não iniciou esta ação, ignore esta mensagem.',
  },
];

export function renderAuthEmailHtml(template) {
  const action = template.actionType === 'code'
    ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td align="center" style="padding:20px 16px;background-color:#eef4f7;border:1px solid #dce7ed;border-radius:12px;">
            <span style="font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;font-weight:700;letter-spacing:1.5px;color:#526b7a;text-transform:uppercase;">${template.actionLabel}</span>
            <div style="padding-top:8px;font-family:Arial,Helvetica,sans-serif;font-size:32px;line-height:40px;font-weight:700;letter-spacing:6px;color:#123b55;">{{ .Token }}</div>
          </td>
        </tr>
      </table>
    `
    : `
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center">
        <tr>
          <td align="center" bgcolor="#007aff" style="border-radius:10px;">
            <a href="{{ .ConfirmationURL }}" target="_blank" style="display:inline-block;padding:15px 28px;border:1px solid #007aff;border-radius:10px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:20px;font-weight:700;color:#ffffff;text-decoration:none;">${template.actionLabel}</a>
          </td>
        </tr>
      </table>
      <p style="margin:22px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:#657b89;text-align:center;">Se o botão não abrir, copie e cole este endereço no navegador:</p>
      <p style="margin:8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;color:#456477;text-align:center;word-break:break-all;"><a href="{{ .ConfirmationURL }}" target="_blank" style="color:#006cae;text-decoration:underline;word-break:break-all;">{{ .ConfirmationURL }}</a></p>
    `;

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${template.title} | Táxi Náutico</title>
</head>
<body style="margin:0;padding:0;background-color:#eef4f7;font-family:Arial,Helvetica,sans-serif;color:#17374a;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${template.preheader}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef4f7" style="width:100%;border-collapse:collapse;background-color:#eef4f7;">
    <tr>
      <td align="center" style="padding:28px 12px;">
        <!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;border-collapse:separate;border-spacing:0;background-color:#ffffff;border-radius:16px;overflow:hidden;">
          <tr>
            <td align="center" bgcolor="#123b55" style="padding:26px 24px 24px;background-color:#123b55;text-align:center;">
              <a href="${siteUrl}" target="_blank" style="display:inline-block;color:#ffffff;text-decoration:none;">
                <img src="${logoUrl}" width="48" height="48" alt="Táxi Náutico" style="display:block;width:48px;height:48px;margin:0 auto;border:0;border-radius:12px;">
              </a>
              <p style="margin:10px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:20px;line-height:26px;font-weight:700;letter-spacing:.3px;color:#ffffff;">TÁXI NÁUTICO</p>
              <p style="margin:5px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:19px;color:#dceaf1;">Sua próxima experiência começa aqui.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:30px 28px 26px;">
              <p style="margin:0 0 10px;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:16px;font-weight:700;letter-spacing:1.2px;color:#1377a5;">${template.eyebrow}</p>
              <h1 style="margin:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:25px;line-height:32px;font-weight:700;color:#123b55;">${template.title}</h1>
              <p style="margin:0 0 24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:24px;color:#4e6878;">${template.message}</p>
              ${action}
              <p style="margin:22px 0 0;padding-top:18px;border-top:1px solid #e6edf1;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:#657b89;">${template.note}</p>
            </td>
          </tr>
          <tr>
            <td align="center" bgcolor="#f7fafb" style="padding:20px 24px;background-color:#f7fafb;border-top:1px solid #e6edf1;text-align:center;">
              <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:#657b89;">Este é um e-mail automático relacionado à sua conta.</p>
              <p style="margin:8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;"><a href="${siteUrl}" target="_blank" style="color:#006cae;text-decoration:underline;">www.taxinautico.com.br</a></p>
              <p style="margin:10px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:17px;color:#8a9ba5;">© Táxi Náutico. Todos os direitos reservados.</p>
            </td>
          </tr>
        </table>
        <!--[if mso]></td></tr></table><![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderAuthEmailText(template) {
  const action = template.actionType === 'code'
    ? `${template.actionLabel}: {{ .Token }}`
    : `${template.actionLabel}: {{ .ConfirmationURL }}`;

  return [
    'TÁXI NÁUTICO',
    template.title,
    template.message,
    action,
    template.note,
    `Acesse a plataforma: ${siteUrl}`,
    'Este é um e-mail automático relacionado à sua conta.',
    '© Táxi Náutico. Todos os direitos reservados.',
  ].join('\n\n');
}
