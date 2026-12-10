// lib/atualizacaoAutomatica.ts
//
// ATUALIZAÇÃO AUTOMÁTICA SÓ EM HORÁRIO COMERCIAL.
//
// Várias telas (PDV, Comandas, Vendas, Financeiro, Painel...) consultam o
// banco sozinhas a cada poucos segundos enquanto estão abertas. Um computador
// que passa a noite com uma delas na tela mantém o banco acordado 24 h — no
// Neon gratuito isso consome a cota mensal de processamento e o banco para.
//
// Fora do horário, a tela não se atualiza sozinha; o resto funciona normal
// (abrir, clicar e lançar continuam indo ao banco). Ao voltar para a tela no
// dia seguinte, ela atualiza e retoma o ciclo.

const FUSO        = 'America/Sao_Paulo'
const HORA_INICIO = 7    // 07:00
const HORA_FIM    = 20   // 20:00

const formatoHora = new Intl.DateTimeFormat('en-US', { timeZone: FUSO, hour: 'numeric', hourCycle: 'h23' })

/** Agora está entre 07:00 e 19:59 no horário de Brasília? */
export function emHorarioComercial(agora: Date = new Date()): boolean {
  const hora = Number(formatoHora.format(agora))
  return hora >= HORA_INICIO && hora < HORA_FIM
}

/**
 * Para usar em `refetchInterval` do react-query: devolve o intervalo em
 * horário comercial e `false` (sem atualização automática) fora dele.
 */
export function atualizarACada(ms: number) {
  return () => (emHorarioComercial() ? ms : false)
}
