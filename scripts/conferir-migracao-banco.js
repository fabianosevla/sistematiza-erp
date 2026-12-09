// scripts/conferir-migracao-banco.js
//
// MIGRAÇÃO RDS → NEON: CONFERÊNCIA DEPOIS DO pg_restore.
//
// Compara os dois bancos e mostra, lado a lado, só o que NÃO bate:
//
//   1. schemas e tabelas que existem em um banco e não no outro;
//   2. número de linhas de cada tabela (contagem exata, todos os tenants);
//   3. valor atual de cada sequência — se o restore não acertou o contador,
//      o próximo INSERT tenta reaproveitar um ID e quebra com chave duplicada.
//
// Só lê. Não grava nada em nenhum dos dois bancos.
//
// ORIGEM (RDS): as variáveis de sempre do .env.local (DB_HOST, DB_NAME, ...).
// DESTINO (Neon): as mesmas, com prefixo NEON_ no .env.local:
//
//   NEON_DB_HOST=ep-xxxx.us-east-1.aws.neon.tech     (endereço SEM -pooler)
//   NEON_DB_NAME=neondb
//   NEON_DB_USER=neondb_owner
//   NEON_DB_PASSWORD=...
//
//   node scripts/conferir-migracao-banco.js
require('dotenv').config({ path: '.env.local' })
const { Pool } = require('pg')

function config(prefixo) {
  const v = nome => process.env[`${prefixo}${nome}`]
  if (!v('DB_HOST')) throw new Error(`Defina ${prefixo}DB_HOST e as demais no .env.local`)
  return {
    host:     v('DB_HOST'),
    port:     Number(v('DB_PORT') ?? 5432),
    database: v('DB_NAME'),
    user:     v('DB_USER'),
    password: v('DB_PASSWORD'),
    ssl:      { rejectUnauthorized: false },
    max:      2,
  }
}

async function retrato(pool) {
  const tabelas = await pool.query(`
    SELECT table_schema AS s, table_name AS t
      FROM information_schema.tables
     WHERE table_type = 'BASE TABLE'
       AND (table_schema = 'public' OR table_schema LIKE 'tenant\\_%' ESCAPE '\\')
     ORDER BY 1, 2
  `)
  const linhas = new Map()
  for (const { s, t } of tabelas.rows) {
    const r = await pool.query(`SELECT COUNT(*)::bigint AS n FROM "${s}"."${t}"`)
    linhas.set(`${s}.${t}`, Number(r.rows[0].n))
  }
  const seqs = await pool.query(`
    SELECT schemaname AS s, sequencename AS q, COALESCE(last_value, 0)::bigint AS v
      FROM pg_sequences
     WHERE schemaname = 'public' OR schemaname LIKE 'tenant\\_%' ESCAPE '\\'
  `)
  const sequencias = new Map(seqs.rows.map(r => [`${r.s}.${r.q}`, Number(r.v)]))
  return { linhas, sequencias }
}

function comparar(titulo, a, b) {
  const chaves = [...new Set([...a.keys(), ...b.keys()])].sort()
  const diferentes = chaves.filter(k => a.get(k) !== b.get(k))
  console.log(`\n${titulo}: ${chaves.length} conferidos, ${diferentes.length} diferente(s)`)
  for (const k of diferentes) {
    const va = a.has(k) ? a.get(k) : 'NAO EXISTE'
    const vb = b.has(k) ? b.get(k) : 'NAO EXISTE'
    console.log(`  ${k.padEnd(60)} RDS: ${String(va).padStart(10)}   Neon: ${String(vb).padStart(10)}`)
  }
  return diferentes.length
}

async function main() {
  const origem  = new Pool(config(''))
  const destino = new Pool(config('NEON_'))
  try {
    console.log('\nLendo o RDS...')
    const a = await retrato(origem)
    console.log('Lendo o Neon...')
    const b = await retrato(destino)

    const erros = comparar('Tabelas (linhas)', a.linhas, b.linhas)
                + comparar('Sequencias (ultimo ID)', a.sequencias, b.sequencias)

    console.log(erros === 0
      ? '\nOK — os dois bancos batem. Pode trocar as variaveis na Vercel.\n'
      : '\nATENCAO — ha diferencas acima. NAO troque as variaveis na Vercel ainda.\n')
    process.exitCode = erros === 0 ? 0 : 1
  } finally {
    await origem.end()
    await destino.end()
  }
}

main().catch(err => { console.error('\nERRO:', err.message); process.exit(1) })
