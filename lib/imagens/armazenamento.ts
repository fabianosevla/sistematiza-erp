// Fotos do cardápio (produto e capa) guardadas no próprio banco, em
// public.t_imagem_cardapio, em vez do Vercel Blob.
//
// Por quê (28/12/2026): o Blob do plano Hobby tem 10 GB de transferência por
// mês e foi bloqueado ao estourar. A foto é guardada exatamente como foi
// enviada, sem redimensionar nem recomprimir, e servida por /api/imagem/[id]
// com cache longo na CDN da Vercel: o banco só é lido na primeira vez que
// cada foto é pedida.
//
// A tabela é criada por scripts/migrar-imagens-para-banco.js.
import { pool } from '@/lib/db/connection'

export type TipoImagem = 'produto' | 'banner'

const PREFIXO = '/api/imagem/'

/** Grava a imagem e devolve o endereço que vai para foto_url / cardapio_banner_url. */
export async function salvarImagem(
  schemaName: string,
  tipo: TipoImagem,
  conteudo: Buffer,
  contentType: string,
): Promise<string> {
  const r = await pool.query(
    `INSERT INTO public.t_imagem_cardapio (tenant_schema, tipo, content_type, conteudo)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [schemaName, tipo, contentType, conteudo],
  )
  return `${PREFIXO}${r.rows[0].id}`
}

/**
 * Apaga a imagem antiga ao trocar ou remover a foto. Endereço antigo do
 * Vercel Blob (anterior a esta mudança) é só ignorado: o Blob está bloqueado
 * e a coluna é limpa do mesmo jeito por quem chama.
 */
export async function removerImagem(schemaName: string, url: string | null | undefined): Promise<void> {
  const id = idDaUrl(url)
  if (id === null) return
  await pool.query(
    `DELETE FROM public.t_imagem_cardapio WHERE id = $1 AND tenant_schema = $2`,
    [id, schemaName],
  )
}

export function idDaUrl(url: string | null | undefined): number | null {
  if (!url || !url.startsWith(PREFIXO)) return null
  const id = Number(url.slice(PREFIXO.length))
  return Number.isInteger(id) && id > 0 ? id : null
}
