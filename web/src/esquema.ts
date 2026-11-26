import type { TipoJson } from './arvore'
import type { Regime } from './tipos'

// Campos exibidos no formulário, derivados SOMENTE das chaves e tipos JSON presentes
// em tests/fixtures/regular.json e tests/fixtures/simples.json. Não há opções,
// defaults, alíquotas ou datas próprias: o motor valida a entrada.
// Campos fora desta lista continuam na operação e voltam ao corpo sem alteração.

export interface DefCampo {
  tipo: 'campo'
  chave: string
  rotulo: string
  /** Tipo JSON do exemplo; usado só quando o campo está ausente. Valor existente mantém o próprio tipo. */
  json: TipoJson
  /** String com decimal no exemplo (ex.: "1000.00"): aceita vírgula ou ponto e continua string. */
  decimal?: boolean
  ajuda?: string
}

export interface DefGrupo {
  tipo: 'grupo'
  chave: string
  rotulo: string
  campos: Def[]
}

export type Def = DefCampo | DefGrupo

export interface Secao {
  titulo: string
  campos: Def[]
}

export interface Esquema {
  secoes: Secao[]
  chaveItens: string
  item: Def[]
}

const c = (chave: string, rotulo: string, json: TipoJson, extra: Partial<DefCampo> = {}): DefCampo => ({
  tipo: 'campo',
  chave,
  rotulo,
  json,
  ...extra,
})
const g = (chave: string, rotulo: string, campos: Def[]): DefGrupo => ({ tipo: 'grupo', chave, rotulo, campos })

const TEXTO = 'Texto enviado exatamente como digitado.'
const CODIGO = 'Código em texto; zeros à esquerda são mantidos.'

const IDENTIFICACAO: Secao = {
  titulo: 'Identificação',
  campos: [c('id', 'Identificador', 'string', { ajuda: TEXTO }), c('versao', 'Versão', 'string', { ajuda: TEXTO })],
}

export const ESQUEMAS: Record<Regime, Esquema> = {
  regular: {
    secoes: [
      IDENTIFICACAO,
      {
        titulo: 'Fato gerador e local',
        campos: [
          c('dhFatoGerador', 'Data e hora do fato gerador', 'string', {
            ajuda: 'Texto, sem validação de data na interface. Formato do exemplo: 2027-03-10T10:00:00-03:00.',
          }),
          c('uf', 'UF', 'string', { ajuda: TEXTO }),
          c('municipio', 'Município', 'number', { ajuda: 'Código numérico; no exemplo é número JSON.' }),
        ],
      },
    ],
    chaveItens: 'itens',
    item: [
      c('numero', 'Número do item', 'number'),
      c('ncm', 'NCM', 'string', { ajuda: CODIGO }),
      c('nbs', 'NBS', 'string', { ajuda: CODIGO }),
      c('cst', 'CST', 'string', { ajuda: CODIGO }),
      c('cClassTrib', 'Classificação tributária', 'string', { ajuda: CODIGO }),
      c('baseCalculo', 'Base de cálculo', 'number'),
      c('quantidade', 'Quantidade', 'number'),
      c('unidade', 'Unidade', 'string'),
      g('aliquotasNominais', 'Alíquotas nominais', [
        c('cbs', 'CBS', 'number'),
        c('ibsEstadual', 'IBS estadual', 'number'),
        c('ibsMunicipal', 'IBS municipal', 'number'),
        g('impostoSeletivo', 'Alíquota do Imposto Seletivo', [c('adValorem', 'Ad valorem', 'number')]),
      ]),
      g('impostoSeletivo', 'Imposto Seletivo do item', [
        c('cst', 'CST do IS', 'string', { ajuda: CODIGO }),
        c('cClassTrib', 'Classificação tributária do IS', 'string', { ajuda: CODIGO }),
        c('baseCalculo', 'Base de cálculo do IS', 'number'),
        c('quantidade', 'Quantidade do IS', 'number'),
        c('unidade', 'Unidade do IS', 'string'),
        c('impostoInformado', 'Imposto informado', 'number'),
      ]),
    ],
  },
  simples: {
    secoes: [
      IDENTIFICACAO,
      {
        titulo: 'Documento e enquadramento',
        campos: [
          c('data', 'Data da operação', 'string', {
            ajuda: 'Texto, sem validação de data na interface. Formato do exemplo: 2027-03-15.',
          }),
          c('tpDoc', 'Tipo de documento', 'string', { ajuda: CODIGO }),
          c('CRT', 'CRT', 'string', { ajuda: CODIGO }),
          g('aliquotasEfetivas', 'Alíquotas efetivas', [
            c('fatorR', 'Fator R', 'boolean'),
            c('impedimentoSublimite', 'Impedimento de sublimite', 'boolean'),
            g('anexoI', 'Anexo I', [
              c('pCBSSN', 'Percentual CBS', 'string', { decimal: true }),
              c('pIBSSN', 'Percentual IBS', 'string', { decimal: true }),
            ]),
          ]),
        ],
      },
    ],
    chaveItens: 'itens',
    item: [
      c('numero', 'Número do item', 'number'),
      c('cAtivSN', 'Atividade no Simples', 'string', { ajuda: CODIGO }),
      c('cClassTrib', 'Classificação tributária', 'string', { ajuda: CODIGO }),
      c('baseCalculo', 'Base de cálculo', 'string', { decimal: true }),
      c('valorImpostoSeletivo', 'Valor do Imposto Seletivo', 'string', { decimal: true }),
    ],
  },
}

/** Chaves de primeiro nível de uma lista de definições. */
export function chaves(defs: Def[]): string[] {
  return defs.map((d) => d.chave)
}
