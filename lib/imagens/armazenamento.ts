// Fotos do cardápio (produto e capa) guardadas no próprio banco, em
// public.t_imagem_cardapio, em vez do Vercel Blob.
//
// Por quê (28/12/2026): o Blob do plano Hobby tem 10 GB de transferência por
// mês e foi bloqueado ao estourar — o cardápio baixava a foto original a cada
// visita. Agora cada upload vira duas versões WEBP reduzidas (grande e mini),
// servidas por /api/imagem/[id] com cache longo na CDN da Vercel: o banco só
// é lido na primeira vez que cada foto é pedida.
//
// A tabela é criada por scripts/migrar-imagens-para-banco.js.
import sharp from 'sharp'
import { pool } from '@/lib/db/connection'

export type TipoImagem = 'produto' | 'banner'

// Largura máxima de cada versão, em pixels. A mini é a da lista do cardápio;
// a grande, a da ficha do produto aberta e a da capa.
const LARGURA = {
  produto: { grande: 1000, mini: 400 },
  banner:  { grande: 1600, mini: 600 },
} as const

const PREFIXO = '/api/imagem/'

async function reduzir(entrada: Buffer, largura: number): Promise<Buffer> {
  return sharp(entrada)
    .rotate() // respeita a orientação da câmera do celular
    .resize({ width: largura, withoutEnlargement: true })
    .webp({ quality: 78 })
    .toBuffer()
}

/** Grava a imagem e devolve o endereço que vai para foto_url / cardapio_banner_url. */
export async function salvarImagem(schemaName: string, tipo: TipoImagem, entrada: Buffer): Promise<string> {
  const [grande, mini] = await Promise.all([
    reduzir(entrada, LARGURA[tipo].grande),
    reduzir(entrada, LARGURA[tipo].mini),
  ])
  const r = await pool.query(
    `INSERT INTO public.t_imagem_cardapio (tenant_schema, tipo, grande, mini)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [schemaName, tipo, grande, mini],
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
