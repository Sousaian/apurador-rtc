import { eRegistro } from './tipos'

// Achata a estrutura retornada pelo motor em pares caminho → texto.
// Não interpreta, soma nem converte valores: exibe exatamente o que chegou.
export function folhas(valor: unknown, caminho: string[] = [], saida: Array<[string, string]> = []) {
  if (Array.isArray(valor)) {
    if (valor.length === 0) saida.push([rotulo(caminho), '[]'])
    valor.forEach((v, i) => folhas(v, [...caminho, `[${i}]`], saida))
  } else if (eRegistro(valor)) {
    const entradas = Object.entries(valor)
    if (entradas.length === 0) saida.push([rotulo(caminho), '{}'])
    for (const [k, v] of entradas) folhas(v, [...caminho, k], saida)
  } else {
    saida.push([rotulo(caminho), texto(valor)])
  }
  return saida
}

function rotulo(caminho: string[]) {
  if (caminho.length === 0) return '(valor)'
  return caminho.reduce((acc, parte) => (parte.startsWith('[') || acc === '' ? acc + parte : `${acc}.${parte}`), '')
}

export function texto(v: unknown): string {
  if (v === null) return 'null'
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  return ''
}
