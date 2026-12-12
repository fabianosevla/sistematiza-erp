import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'

// /onboarding saiu daqui: a tela mostra a marca e os campos de criação de
// empresa, e não havia motivo para qualquer pessoa da internet enxergá-la.
// Quem precisa dela — um cliente novo — já está autenticado quando chega, e
// `auth().protect()` deixa passar. Deslogado agora vai para o login.
// /cardapio e a API dele são as únicas URLs do sistema pensadas pra abrir
// sem login — o cliente lendo o cardápio pelo QR Code no celular. A rota
// valida por conta própria que o tenant existe e contratou o módulo (ver
// lib/auth/tenantPublico.ts); aqui só decide que não passa por auth().protect().
//
// Listadas uma a uma, sem (.*) — /api/:tenant/cardapio/config é autenticada
// (tela de configuração do menu Cardápio Digital, exige admin) e não pode
// cair aqui só por compartilhar o prefixo com as rotas públicas.
const isPublicRoute = createRouteMatcher([
  '/sign-in(.*)',
  '/sign-up(.*)',
  '/api/webhooks(.*)',
  '/cardapio(.*)',
  '/api/:tenant/cardapio',
  '/api/:tenant/cardapio/mensagem',
  '/api/:tenant/cardapio/evento',
])

// Modo manutenção: com MANUTENCAO=1 na Vercel (e um novo deploy), todo acesso
// recebe 503 — telas, API, cardápio público e crons. Para voltar, remover a
// variável e fazer deploy de novo.
const PAGINA_MANUTENCAO = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sistematiza.ai — indisponível</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
    font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f7f7f8;color:#1f2933}
  .caixa{max-width:440px;margin:16px;padding:32px;background:#fff;border:1px solid #e4e7eb;border-radius:12px;text-align:center}
  .marca{font-size:22px;font-weight:700;margin-bottom:20px}.marca span{color:#2ecc71}
  h1{font-size:18px;margin:0 0 12px;color:#c0392b}
  p{margin:0;line-height:1.5;color:#52606d}
</style></head>
<body><div class="caixa">
  <div class="marca">Sistematiza<span>.ai</span></div>
  <h1>Erro de conexão com o banco de dados</h1>
  <p>O sistema está temporariamente indisponível. Tente novamente mais tarde.</p>
</div></body></html>`

// Cardápio fora do ar a pedido do Fabiano (12/12/2026): a página pública, a
// API dela e a tela interna Cardápio Digital respondem com o aviso de erro
// de banco. Para voltar, remover este matcher e a condição que o usa.
const isCardapioFora = createRouteMatcher([
  '/cardapio(.*)',
  '/api/:tenant/cardapio(.*)',
  '/:tenant/cardapio-digital(.*)',
])

export default clerkMiddleware((auth, req) => {
  if (process.env.MANUTENCAO === '1' || isCardapioFora(req)) {
    if (req.nextUrl.pathname.startsWith('/api')) {
      return NextResponse.json(
        { error: 'Erro de conexão com o banco de dados. Tente novamente mais tarde.' },
        { status: 503 },
      )
    }
    return new NextResponse(PAGINA_MANUTENCAO, {
      status: 503,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '3600' },
    })
  }
  if (!isPublicRoute(req)) {
    auth().protect()
  }
  return NextResponse.next()
})

export const config = {
  matcher: [
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    '/(api|trpc)(.*)',
  ],
}