import type { User } from '../auth/users.js';

/** Escapa texto para inserção segura em HTML. */
export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatBRL(cents: number): string {
  const value = (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `R$ ${value}`;
}

export const TIME_ZONE = 'America/Sao_Paulo';

export function formatDateTime(date: Date): string {
  return date.toLocaleString('pt-BR', { timeZone: TIME_ZONE, dateStyle: 'short', timeStyle: 'short' });
}

export function page(title: string, user: User | null, body: string): string {
  const nav = [`<a href="/">Vitrine</a>`];
  if (user?.role === 'participant') nav.push(`<a href="/me/tickets">Meus ingressos</a>`);
  if (user?.role === 'organizer') nav.push(`<a href="/organizer/events">Meus eventos</a>`);
  const account = user
    ? `<span>Olá, ${esc(user.name)}</span> <form method="post" action="/logout" class="inline"><button type="submit">Sair</button></form>`
    : `<a href="/login">Entrar</a> <a href="/signup">Criar conta</a>`;
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Catraca</title>
<style>
body{font-family:system-ui,sans-serif;max-width:880px;margin:0 auto;padding:1rem;line-height:1.45}
header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #ccc;margin-bottom:1rem;padding-bottom:.5rem}
nav a{margin-right:1rem}
form.inline{display:inline}
label{display:block;margin:.5rem 0}
input{padding:.3rem;min-width:16rem}
table{border-collapse:collapse;width:100%}
td,th{border:1px solid #ddd;padding:.4rem;text-align:left}
.error{color:#b00020;font-weight:600}
.notice{color:#0a6b2b;font-weight:600}
.panel{display:grid;grid-template-columns:repeat(3,1fr);gap:.5rem}
.panel div{border:1px solid #ddd;padding:.5rem}
</style>
</head>
<body>
<header><nav>${nav.join('')}</nav><div>${account}</div></header>
<main>
<h1>${esc(title)}</h1>
${body}
</main>
</body>
</html>`;
}
