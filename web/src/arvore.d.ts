// Tipos de arvore.js (implementação em JS puro para testes com `node --test`).

export type TipoJson = 'string' | 'number' | 'boolean'

export type No =
  | { t: 'obj'; campos: Array<[string, No]> }
  | { t: 'arr'; itens: No[] }
  /** `entrada`: texto digitado quando difere do enviado (ex.: vírgula). Não é serializado. */
  | { t: 'str'; v: string; entrada?: string }
  | { t: 'num'; raw: string; entrada?: string }
  | { t: 'bool'; v: boolean }
  | { t: 'null' }
  /** Entrada inválida mantida para correção; bloqueia a serialização. */
  | { t: 'pendente'; json: TipoJson; texto: string; erro: string }

export type Caminho = Array<string | number>

export class ErroJson extends Error {
  readonly posicao: number
  constructor(mensagem: string, posicao: number)
}

export function analisar(texto: string): No
export function serializar(no: No, recuo?: number): string
export function pendencias(no: No): Array<{ caminho: Caminho; erro: string }>
export function obter(no: No, caminho: Caminho): No | undefined
export function definir(no: No, caminho: Caminho, novo: No | undefined): No
export function adicionarItem(raiz: No, chave: string): No
export function removerItem(raiz: No, chave: string, indice: number): No
export function normalizarDecimal(texto: string): { vazio: true } | { valor: string } | { erro: string }
export function interpretarEntrada(texto: string, json: TipoJson, decimal: boolean): No | undefined
export function textoDoNo(no: No | undefined): string
export function tipoJson(no: No): TipoJson | null
export function chavesExtras(no: No | undefined, conhecidas: string[]): string[]
