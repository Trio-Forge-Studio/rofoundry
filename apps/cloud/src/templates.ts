// The account emails. They look like the site's flat violet pages: what the email says and its one
// action on violet, the fine print on white. Clients ignore most CSS, so the layout is nested
// tables with inline styles. The logo and the font live on the site, under public/email.

export interface Message {
  subject: string;
  text: string;
  html: string;
}

interface Content {
  subject: string;
  preheader: string;
  title: string;
  lead?: string;
  action: string;
  url: string;
  note: string;
}

const sans = "'Plus Jakarta Sans','Segoe UI',Helvetica,Arial,sans-serif";
const display = "'Bricolage Grotesque','Segoe UI',Helvetica,Arial,sans-serif";
const violet = "#6a45c9";
const pink = "#ff6186";

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const styles = (font: string) => `
@font-face{font-family:'Bricolage Grotesque';src:url('${font}') format('woff2');font-weight:200 800}
body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
table,td{mso-table-lspace:0pt;mso-table-rspace:0pt}
.cta:hover{background:#ff7a99!important}
@media screen and (max-width:600px){
  .in{padding-left:24px!important;padding-right:24px!important}
  .logo{padding-top:24px!important}
  .title{padding-top:72px!important}
  .title h1{font-size:46px!important;font-size:14vw!important;letter-spacing:-1.5px!important}
  .action{padding-bottom:40px!important}
}`;

const table = (style: string, rows: string, width = "100%") =>
  `<table role="presentation" width="${width}" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;border-spacing:0;${style}">${rows}</table>`;

/** A band of flat colour across the window, with its rows in a centred column. */
const band = (color: string, rows: string) =>
  `<tr><td align="center" bgcolor="${color}" style="background:${color};"><!--[if mso]><table role="presentation" width="600" border="0" cellspacing="0" cellpadding="0"><tr><td><![endif]-->${table(
    "width:100%;max-width:600px;margin:0 auto;",
    rows,
  )}<!--[if mso]></td></tr></table><![endif]--></td></tr>`;

function render(site: string, content: Content): Message {
  const home = new URL("/", site).href;
  const asset = (path: string) => escape(new URL(path, site).href);
  const lead = content.lead
    ? `<tr><td class="in" style="padding:20px 32px 0;font-family:${sans};font-size:18px;line-height:27px;color:#ece4ff;">${escape(content.lead)}</td></tr>`
    : "";

  const say = band(
    violet,
    `<tr><td class="in logo" style="padding:32px 32px 0;"><a href="${escape(home)}" style="display:inline-block;color:#ffffff;text-decoration:none;"><img src="${asset("/email/logo.png")}" width="167" height="41" alt="Rofoundry" style="display:block;border:0;font:bold 22px Arial,sans-serif;color:#ffffff;"></a></td></tr>
<tr><td class="in title" style="padding:112px 32px 0;"><h1 style="margin:0;font-family:${display};font-size:76px;line-height:.94;font-weight:800;letter-spacing:-2.5px;color:#ffffff;">${escape(content.title)}</h1></td></tr>
${lead}
<tr><td class="in action" style="padding:32px 32px 56px;">${table(
      "width:auto;",
      `<tr><td bgcolor="${pink}" style="border-radius:12px;border-bottom:5px solid #c6315b;mso-padding-alt:18px 30px;"><a class="cta" href="${escape(content.url)}" style="display:inline-block;background:${pink};border-radius:12px;padding:18px 30px;font-family:${sans};font-size:18px;line-height:22px;font-weight:700;color:#330d26;text-decoration:none;mso-padding-alt:0;">${escape(content.action)}</a></td></tr>`,
      "auto",
    )}</td></tr>`,
  );
  const print = band(
    "#ffffff",
    `<tr><td class="in" style="padding:28px 32px 40px;font-family:${sans};font-size:14px;line-height:22px;color:#5f5673;">${escape(content.note)}<br><br><a href="${escape(home)}" style="color:#271e3e;font-weight:700;text-decoration:none;">Rofoundry</a> by Trio Forge Studio</td></tr>`,
  );

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><meta name="x-apple-disable-message-reformatting"><title>${escape(content.subject)}</title><style>${styles(asset("/email/bricolage-grotesque.woff2"))}</style><!--[if mso]><style>*{font-family:'Segoe UI',Arial,sans-serif!important}</style><![endif]--></head>
<body bgcolor="#ffffff" style="margin:0;padding:0;background:#ffffff;">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escape(content.preheader)}${"&zwnj;&nbsp;".repeat(60)}</div>
${table("width:100%;", say + print)}
</body></html>`;

  const text = [
    content.title,
    ...(content.lead ? [content.lead] : []),
    `${content.action}:\n${content.url}`,
    content.note,
    `Rofoundry by Trio Forge Studio\n${home}`,
  ].join("\n\n");

  return { subject: content.subject, text, html };
}

export const verifyEmail = (site: string, url: string) =>
  render(site, {
    subject: "Verify your Rofoundry email",
    preheader: "One click and your account is ready.",
    title: "Welcome to Rofoundry.",
    action: "Verify my email",
    url,
    note: "This link expires in 1 hour. If you didn’t create this account, you can ignore this email.",
  });

export const resetPassword = (site: string, url: string) =>
  render(site, {
    subject: "Reset your Rofoundry password",
    preheader: "Choose a new password for your Rofoundry account.",
    title: "Reset your password.",
    action: "Choose a new password",
    url,
    note: "This link expires in 1 hour. If you didn’t ask for this, you can ignore this email and your password won’t change.",
  });

const gift = {
  preheader: "A lifetime Rofoundry license is waiting for you.",
  lead: "Trio Forge Studio gave you a lifetime Rofoundry license.",
  note: "This link expires in 14 days. If you weren’t expecting a license, you can ignore this email.",
};

// For an address with no account: the link leads to sign-up, then to the license.
export const inviteToLicense = (site: string, url: string) =>
  render(site, {
    ...gift,
    subject: "You’re invited to Rofoundry",
    title: "You’re invited.",
    action: "Claim my license",
    url,
  });

// For an address that already has an account.
export const grantLicense = (site: string, url: string) =>
  render(site, {
    ...gift,
    subject: "A Rofoundry license for you",
    title: "Yours for life.",
    action: "Accept my license",
    url,
  });
