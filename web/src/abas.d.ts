// Tipos de abas.js (implementação em JS puro para testes com `node --test`).

export type Aba = 'simulacao' | 'consulta'

export const ABAS: Aba[]
export function abaDoHash(hash: string): Aba | null
export function hashDaAba(aba: Aba): string
export function abaVizinha(atual: Aba, tecla: string): Aba | null
export function podeFocar(ativa: Aba, painel: Aba): boolean
export function indicadorAba(estado: { ativa: boolean; pendente: boolean; nova: boolean }): '' | 'em andamento' | 'resposta nova'
