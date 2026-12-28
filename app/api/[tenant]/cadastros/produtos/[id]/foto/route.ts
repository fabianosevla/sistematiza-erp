// ESTE ARQUIVO VAI EM: app/api/[tenant]/cadastros/produtos/[id]/foto/route.ts
//
// Upload da foto do produto para o cardápio online. Rota AUTENTICADA — só o
// gerencial sobe foto, o cardápio público só lê a URL salva.
//
// Vai para o banco (lib/imagens/armazenamento.ts), do jeito que foi enviada. Até
// 28/12/2026 ia para o Vercel Blob, que foi bloqueado por limite do plano.
import type { NextRequest } from 'next/server'
import { salvarImagem, removerImagem } from '@/lib/imagens/armazenamento'
import { resolveTenant } from '@/lib/auth/tenant'
import { exigirModulo } from '@/lib/auth/permissoes'
import { getDbForTenant } from '@/lib/db/connection'
import { usuarioAtualIdDb } from '@/lib/auth/usuarioAtual'
import { ProdutoService } from '@/lib/services/cadastros/ProdutoService'
import { ok, badRequest, notFound, serverError } from '@/lib/api/responses'

type Params = { params: { tenant: string; id: string } }

const TIPOS_ACEITOS = ['image/jpeg', 'image/png', 'image/webp']
// A Vercel recusa o corpo da requisição antes de chegar aqui quando passa de
// ~4,5 MB — com um erro de texto puro, não JSON, que o fetch do navegador
// não consegue interpretar ("Unexpected token... is not valid JSON"). Limite
// abaixo desse teto pra sempre ser esta rota a recusar, com mensagem clara.
const TAMANHO_MAXIMO = 4 * 1024 * 1024

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const tenant = await resolveTenant(params.tenant)
    await exigirModulo(tenant.schemaName, 'cadastros')
    const form   = await req.formData()
    const file   = form.get('file') as File | null

    if (!file) return badRequest('Nenhum arquivo enviado')
    if (!TIPOS_ACEITOS.includes(file.type)) return badRequest('Use JPG, PNG ou WEBP')
    if (file.size > TAMANHO_MAXIMO) return badRequest('Imagem acima de 4 MB')

    const { db, release } = await getDbForTenant(tenant.schemaName)
    try {
      const uid     = await usuarioAtualIdDb(db)
      const service = new ProdutoService(db)
      const atual   = await service.findById(Number(params.id))
      if (!atual) return notFound('Produto não encontrado')

      const url    = await salvarImagem(tenant.schemaName, 'produto', Buffer.from(await file.arrayBuffer()), file.type)
      const result = await service.update(Number(params.id), { fotoUrl: url }, uid)
      if ('error' in result) {
        await removerImagem(tenant.schemaName, url)
        return notFound('Produto não encontrado')
      }
      await removerImagem(tenant.schemaName, atual.fotoUrl)
      return ok({ fotoUrl: url })
    } finally {
      release()
    }
  } catch (err) {
    return serverError(err)
  }
}

export async function DELETE(req: NextRequest, { params }: Params) {
  try {
    const tenant = await resolveTenant(params.tenant)
    await exigirModulo(tenant.schemaName, 'cadastros')
    const { db, release } = await getDbForTenant(tenant.schemaName)
    try {
      const uid     = await usuarioAtualIdDb(db)
      const service = new ProdutoService(db)
      const atual   = await service.findById(Number(params.id))
      if (!atual) return notFound('Produto não encontrado')

      const result = await service.update(Number(params.id), { fotoUrl: null }, uid)
      if ('error' in result) return notFound('Produto não encontrado')
      await removerImagem(tenant.schemaName, atual.fotoUrl)
      return ok({ fotoUrl: null })
    } finally {
      release()
    }
  } catch (err) {
    return serverError(err)
  }
}
