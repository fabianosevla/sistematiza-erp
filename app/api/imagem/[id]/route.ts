// Serve as fotos do cardápio gravadas em public.t_imagem_cardapio (ver
// lib/imagens/armazenamento.ts), exatamente como foram enviadas. Rota
// pública: o cardápio abre sem login.
//
// Cada upload gera um id novo e o conteúdo de um id nunca muda, então a
// resposta pode ficar em cache por um ano no navegador e na CDN da Vercel.
// Na prática o banco só é lido na primeira vez que cada foto é pedida.
import { pool } from '@/lib/db/connection'

export const runtime = 'nodejs'

type Params = { params: { id: string } }

export async function GET(_req: Request, { params }: Params) {
  const id = Number(params.id)
  if (!Number.isInteger(id) || id <= 0) {
    return new Response('Imagem não encontrada', { status: 404 })
  }

  const r = await pool.query(
    `SELECT content_type, conteudo FROM public.t_imagem_cardapio WHERE id = $1`,
    [id],
  )
  const linha = r.rows[0] as { content_type: string; conteudo: Buffer } | undefined
  if (!linha) {
    return new Response('Imagem não encontrada', {
      status: 404,
      headers: { 'Cache-Control': 'no-store' },
    })
  }

  return new Response(new Uint8Array(linha.conteudo), {
    status: 200,
    headers: {
      'Content-Type':   linha.content_type,
      'Content-Length': String(linha.conteudo.length),
      'Cache-Control':  'public, max-age=31536000, s-maxage=31536000, immutable',
    },
  })
}
