// scripts/migrar-imagens-para-banco.js
//
// FOTOS DO CARDÁPIO: VERCEL BLOB → BANCO (28/12/2026)
//
// O Blob do plano Hobby foi bloqueado por limite de transferência. As fotos
// novas passam a ser gravadas no banco (lib/imagens/armazenamento.ts). Este
// script faz duas coisas:
//
//   1. Cria a tabela public.t_imagem_cardapio, se ainda não existir.
//      Precisa rodar ANTES do deploy que troca o upload, senão enviar foto
//      dá erro.
//   2. Para cada produto (t_produto.foto_url) e capa do cardápio
//      (t_configuracoes_tenant.cardapio_banner_url) que ainda apontam para o
//      Blob, baixa a foto, grava no banco exatamente como está (sem
//      redimensionar nem recomprimir) e troca o endereço. Foto que não baixa (Blob bloqueado) é só listada; o
//      endereço antigo fica como está, para tentar de novo depois.
//
// Usa DB_HOST, DB_NAME, DB_USER e DB_PASSWORD do .env.local — que precisam
// apontar para o Neon.
//
//   node scripts/migrar-imagens-para-banco.js            (só mostra, não grava)
//   node scripts/migrar-imagens-para-banco.js --aplicar  (grava)
//
// Pode rodar quantas vezes quiser: o que já está no banco é pulado.
require('dotenv').config({ path: '.env.local' })
const { Pool } = require('pg')

const APLICAR = process.argv.includes('--aplicar')
const PREFIXO = '/api/imagem/'

const pool = new Pool({
  host:     process.env.DB_HOST,
  port:     Number(process.env.DB_PORT ?? 5432),
  database: process.env.DB_NAME,
  user:     process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  ssl:      { rejectUnauthorized: false },
  max:      2,
})

function tipoDoArquivo(url, cabecalho) {
  if (cabecalho && cabecalho.startsWith('image/')) return cabecalho.split(';')[0]
  if (/\.png(\?|$)/i.test(url)) return 'image/png'
  if (/\.webp(\?|$)/i.test(url)) return 'image/webp'
  return 'image/jpeg'
}

async function baixar(url) {
  try {
    const r = await fetch(url)
    if (!r.ok) return { erro: `HTTP ${r.status}` }
    return { buf: Buffer.from(await r.arrayBuffer()), tipo: tipoDoArquivo(url, r.headers.get('content-type')) }
  } catch (e) {
    return { erro: e.message }
  }
}

async function gravar(schema, tipo, buf, contentType) {
  const r = await pool.query(
    `INSERT INTO public.t_imagem_cardapio (tenant_schema, tipo, content_type, conteudo)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [schema, tipo, contentType, buf],
  )
  return `${PREFIXO}${r.rows[0].id}`
}

async function main() {
  console.log(`Banco: ${process.env.DB_HOST}`)
  console.log(APLICAR ? 'Modo: GRAVANDO\n' : 'Modo: só mostrando (use --aplicar para gravar)\n')

  // 1. Estrutura
  const existe = await pool.query(`SELECT to_regclass('public.t_imagem_cardapio') AS t`)
  if (existe.rows[0].t) {
    console.log('Tabela public.t_imagem_cardapio: já existe')
  } else if (APLICAR) {
    await pool.query(`
      CREATE TABLE public.t_imagem_cardapio (
        id            serial PRIMARY KEY,
        tenant_schema varchar(63) NOT NULL,
        tipo          varchar(20) NOT NULL,
        content_type  varchar(50) NOT NULL,
        conteudo      bytea       NOT NULL,
        created_at    timestamptz NOT NULL DEFAULT now()
      )`)
    await pool.query(`CREATE INDEX t_imagem_cardapio_tenant ON public.t_imagem_cardapio (tenant_schema)`)
    console.log('Tabela public.t_imagem_cardapio: CRIADA')
  } else {
    console.log('Tabela public.t_imagem_cardapio: não existe (seria criada)')
  }

  // 2. Fotos que ainda estão no Blob
  const schemas = (await pool.query(`
    SELECT table_schema AS s FROM information_schema.tables
     WHERE table_name = 't_produto' AND table_schema LIKE 'tenant\\_%' ESCAPE '\\'
     ORDER BY 1`)).rows.map(r => r.s)

  let migradas = 0, falhas = 0
  for (const schema of schemas) {
    const itens = []
    const prod = await pool.query(
      `SELECT produto_id AS id, nome, foto_url AS url FROM "${schema}".t_produto
        WHERE foto_url IS NOT NULL AND foto_url <> '' AND foto_url NOT LIKE '${PREFIXO}%'
        ORDER BY produto_id`)
    for (const p of prod.rows) itens.push({ tipo: 'produto', id: p.id, nome: p.nome, url: p.url })

    const cfgTemBanner = await pool.query(
      `SELECT 1 FROM information_schema.columns
        WHERE table_schema = $1 AND table_name = 't_configuracoes_tenant' AND column_name = 'cardapio_banner_url'`,
      [schema])
    if (cfgTemBanner.rowCount) {
      const b = await pool.query(
        `SELECT cardapio_banner_url AS url FROM "${schema}".t_configuracoes_tenant
          WHERE cardapio_banner_url IS NOT NULL AND cardapio_banner_url <> ''
            AND cardapio_banner_url NOT LIKE '${PREFIXO}%' LIMIT 1`)
      if (b.rowCount) itens.push({ tipo: 'banner', nome: 'capa do cardápio', url: b.rows[0].url })
    }

    if (!itens.length) continue
    console.log(`\n${schema}: ${itens.length} foto(s) fora do banco`)

    for (const it of itens) {
      const { buf, tipo, erro } = await baixar(it.url)
      if (erro) {
        falhas++
        console.log(`  NAO BAIXOU (${erro})  ${it.nome}`)
        continue
      }
      if (!APLICAR) {
        console.log(`  baixa ok (${Math.round(buf.length / 1024)} KB)  ${it.nome}`)
        continue
      }
      const url = await gravar(schema, it.tipo, buf, tipo)
      if (it.tipo === 'produto') {
        await pool.query(`UPDATE "${schema}".t_produto SET foto_url = $1 WHERE produto_id = $2`, [url, it.id])
      } else {
        await pool.query(`UPDATE "${schema}".t_configuracoes_tenant SET cardapio_banner_url = $1`, [url])
      }
      migradas++
      console.log(`  migrada (${Math.round(buf.length / 1024)} KB)  ${it.nome}`)
    }
  }

  console.log(`\nMigradas: ${migradas} | Nao baixaram: ${falhas}`)
  if (falhas) {
    console.log('As que nao baixaram continuam com o endereco antigo. Reenvie pela tela ou rode de novo quando o Blob liberar.')
  }
}

main()
  .catch(e => { console.error('\nERRO:', e.message); process.exitCode = 1 })
  .finally(() => pool.end())
