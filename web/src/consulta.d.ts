// Tipos de consulta.js (implementação em JS puro para testes com `node --test`).

export type TipoConsulta = 'ncm' | 'nbs' | 'cclasstrib-cbs-ibs'

export interface DefinicaoConsulta {
  id: TipoConsulta
  nome: string
  detalhe: string
  ajuda: string
  /** Rota upstream relativa a `/api/calculadora/dados-abertos`, só para exibição. */
  rota: string
  formato: RegExp
  numerico: boolean
}

export const MAX_CODIGO: number
export const TIPOS_CONSULTA: DefinicaoConsulta[]
export function tipoConsulta(id: string): DefinicaoConsulta | undefined
export function validarCodigo(id: string, bruto: string): { valor: string } | { erro: string }
export function validarData(bruto: string): { valor: string } | { erro: string }
export function caminhoConsulta(id: TipoConsulta, codigo: string, data: string): string
