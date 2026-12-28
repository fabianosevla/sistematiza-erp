// Serve as fotos do cardápio gravadas em public.t_imagem_cardapio (ver
// lib/imagens/armazenamento.ts). Rota pública: o cardápio abre sem login.
//
// ?mini=1 devolve a versão pequena, usada nas listas.
//
// Cada upload gera um id novo e o conteúdo de um id nunca muda, então a
// resposta pode ficar em cache por um ano no navegador e na CDN da Vercel.
// Na prática o banco só é lido na primeira vez que cada foto é pedida.
import type { NextRequest } from 'next/server'
import { pool } from '@/lib/db/connection'

export const runtime = 'nodejs'

type Params = { params: { id: string } }

export async function GET(req: NextRequest, { params }: Params) {
  const id = Number(params.id)
  if (!Number.isInteger(id) || id <= 0) {
    return new Response('Imagem não encontrada', { status: 404 })
  }
  const mini = req.nextUrl.searchParams.get('mini') === '1'

  const r = await pool.query(
    `SELECT ${mini ? 'mini' : 'grande'} AS conteudo FROM public.t_imagem_cardapio WHERE id = $1`,
    [id],
  )
  const conteudo = r.rows[0]?.conteudo as Buffer | undefined
  if (!conteudo) {
    return new Response('Imagem não encontrada', {
      status: 404,
      headers: { 'Cache-Control': 'no-store' },
    })
  }

  return new Response(new Uint8Array(conteudo), {
    status: 200,
    headers: {
      'Content-Type':   'image/webp',
      'Content-Length': String(conteudo.length),
      'Cache-Control':  'public, max-age=31536000, s-maxage=31536000, immutable',
    },
  })
}
