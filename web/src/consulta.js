// Núcleo da consulta pontual (JS puro, testado com `node --test`).
// Só formato e transporte, espelhando app/apurador/consulta.py; nenhuma regra fiscal.
// O código segue como texto exato (zeros à esquerda intactos); a data é explícita,
// sem valor padrão. O navegador só escolhe um tipo desta lista fixa.

export const MAX_CODIGO = 20

export const TIPOS_CONSULTA = [
  {
    id: 'ncm',
    nome: 'NCM',
    detalhe: 'Consulta do código NCM na data informada.',
    ajuda: 'Dígitos, podendo conter pontos, como na sua fonte. Zeros à esquerda são mantidos.',
    rota: '/ncm',
    formato: /^[0-9][0-9.]*$/,
    numerico: false,
  },
  {
    id: 'nbs',
    nome: 'NBS',
    detalhe: 'Consulta do código NBS na data informada.',
    ajuda: 'Dígitos, podendo conter pontos, como na sua fonte. Zeros à esquerda são mantidos.',
    rota: '/nbs',
    formato: /^[0-9][0-9.]*$/,
    numerico: false,
  },
  {
    id: 'cclasstrib-cbs-ibs',
    nome: 'cClassTrib (CBS/IBS)',
    detalhe: 'Classificação tributária de CBS/IBS pelo código, na data informada.',
    ajuda: 'Somente dígitos. Zeros à esquerda são mantidos (ex.: 000001 não vira 1).',
    rota: '/classificacoes-tributarias/cbs-ibs/class-trib/{cClassTrib}',
    formato: /^[0-9]+$/,
    numerico: true,
  },
]

export function tipoConsulta(id) {
  return TIPOS_CONSULTA.find((t) => t.id === id)
}

// Remove apenas espaços nas pontas; o miolo nunca é alterado.
export function validarCodigo(id, bruto) {
  const tipo = tipoConsulta(id)
  if (!tipo) return { erro: 'Tipo de consulta desconhecido.' }
  const valor = bruto.trim()
  if (valor === '') return { erro: `Informe o código ${tipo.nome}.` }
  if (valor.length > MAX_CODIGO) return { erro: `Use no máximo ${MAX_CODIGO} caracteres.` }
  if (!tipo.formato.test(valor)) {
    return {
      erro: tipo.numerico
        ? 'Use somente dígitos, sem espaços, pontos ou outros sinais.'
        : 'Use dígitos, opcionalmente com pontos, começando por dígito e sem espaços.',
    }
  }
  return { valor }
}

function diasNoMes(ano, mes) {
  if (mes === 2) return ano % 4 === 0 && (ano % 100 !== 0 || ano % 400 === 0) ? 29 : 28
  return [4, 6, 9, 11].includes(mes) ? 30 : 31
}

// AAAA-MM-DD obrigatória. Sem Date(): nada de fuso, hoje ou vigência implícita.
export function validarData(bruto) {
  const valor = bruto.trim()
  if (valor === '') return { erro: 'Informe a data de referência (AAAA-MM-DD).' }
  const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(valor)
  if (!m) return { erro: 'Use o formato AAAA-MM-DD, por exemplo 2027-03-10.' }
  const ano = Number(m[1])
  const mes = Number(m[2])
  const dia = Number(m[3])
  if (ano < 1 || mes < 1 || mes > 12 || dia < 1 || dia > diasNoMes(ano, mes)) {
    return { erro: 'Data inexistente no calendário.' }
  }
  return { valor }
}

// Caminho no adaptador (mesmo origin). Parâmetros sempre codificados.
export function caminhoConsulta(id, codigo, data) {
  if (!tipoConsulta(id)) throw new Error('tipo de consulta desconhecido')
  return `/api/consultas/${encodeURIComponent(id)}?${new URLSearchParams({ codigo, data }).toString()}`
}
