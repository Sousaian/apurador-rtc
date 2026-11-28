// Árvore JSON sem perdas para o formulário.
//
// Por que existe: JSON.parse converte 100.00 em 100 e decimais longos em float.
// Aqui cada número guarda o texto original (`raw`), strings continuam strings e a
// ordem das chaves é mantida. Campos que o formulário não conhece seguem na árvore
// e voltam ao corpo sem alteração. Nada aqui faz aritmética nem aplica regra fiscal.
//
// Tipos em arvore.d.ts. JavaScript puro para rodar em `node --test` sem dependências.

export class ErroJson extends Error {
  /** @param {string} mensagem @param {number} posicao */
  constructor(mensagem, posicao) {
    super(mensagem)
    this.name = 'ErroJson'
    this.posicao = posicao
  }
}

const RE_NUMERO = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y
const RE_CADEIA = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y
const NUMERO_COMPLETO = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/

function linhaColuna(texto, posicao) {
  let linha = 1
  let inicio = 0
  for (let k = 0; k < posicao && k < texto.length; k++) {
    if (texto.charCodeAt(k) === 10) {
      linha++
      inicio = k + 1
    }
  }
  return `linha ${linha}, coluna ${posicao - inicio + 1}`
}

/** Analisa texto JSON (RFC 8259) sem converter números. */
export function analisar(texto) {
  let i = 0
  const n = texto.length

  function falha(m) {
    throw new ErroJson(`${m} (${linhaColuna(texto, i)})`, i)
  }
  function espacos() {
    while (i < n) {
      const c = texto.charCodeAt(i)
      if (c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09) i++
      else break
    }
  }
  function cadeia() {
    RE_CADEIA.lastIndex = i
    const m = RE_CADEIA.exec(texto)
    if (!m) falha('Texto entre aspas inválido')
    i += m[0].length
    // Só strings passam por JSON.parse: decodifica escapes sem tocar em números.
    return JSON.parse(m[0])
  }
  function literal(palavra, no) {
    if (texto.startsWith(palavra, i)) {
      i += palavra.length
      return no
    }
    return falha('Valor inválido')
  }
  function numero() {
    RE_NUMERO.lastIndex = i
    const m = RE_NUMERO.exec(texto)
    if (!m) falha('Número inválido')
    i += m[0].length
    const c = texto[i]
    if (c !== undefined && /[0-9.eE+\-]/.test(c)) falha('Número inválido (zeros à esquerda ou formato fora do JSON)')
    return { t: 'num', raw: m[0] }
  }
  function objeto() {
    i++
    const campos = []
    espacos()
    if (texto[i] === '}') {
      i++
      return { t: 'obj', campos }
    }
    for (;;) {
      espacos()
      if (texto[i] !== '"') falha('Esperado nome de campo entre aspas')
      const chave = cadeia()
      espacos()
      if (texto[i] !== ':') falha('Esperado ":"')
      i++
      campos.push([chave, valor()])
      espacos()
      if (texto[i] === ',') {
        i++
        continue
      }
      if (texto[i] === '}') {
        i++
        return { t: 'obj', campos }
      }
      falha('Esperado "," ou "}"')
    }
  }
  function lista() {
    i++
    const itens = []
    espacos()
    if (texto[i] === ']') {
      i++
      return { t: 'arr', itens }
    }
    for (;;) {
      itens.push(valor())
      espacos()
      if (texto[i] === ',') {
        i++
        continue
      }
      if (texto[i] === ']') {
        i++
        return { t: 'arr', itens }
      }
      falha('Esperado "," ou "]"')
    }
  }
  function valor() {
    espacos()
    if (i >= n) falha('Fim inesperado')
    const c = texto[i]
    if (c === '{') return objeto()
    if (c === '[') return lista()
    if (c === '"') return { t: 'str', v: cadeia() }
    if (c === 't') return literal('true', { t: 'bool', v: true })
    if (c === 'f') return literal('false', { t: 'bool', v: false })
    if (c === 'n') return literal('null', { t: 'null' })
    if (c === '-' || (c >= '0' && c <= '9')) return numero()
    return falha('Caractere inesperado')
  }

  const raiz = valor()
  espacos()
  if (i < n) falha('Conteúdo após o fim do JSON')
  return raiz
}

/**
 * Serializa a árvore. `recuo` 0 gera forma compacta. Números saem com o texto
 * guardado; lança ErroJson se houver campo pendente (entrada inválida).
 */
export function serializar(no, recuo = 2) {
  const nl = recuo > 0 ? '\n' : ''
  const sep = recuo > 0 ? ': ' : ':'
  function ir(x, nivel) {
    switch (x.t) {
      case 'num':
        return x.raw
      case 'str':
        return JSON.stringify(x.v)
      case 'bool':
        return x.v ? 'true' : 'false'
      case 'null':
        return 'null'
      case 'pendente':
        throw new ErroJson('Há campos com valor inválido; corrija antes de enviar.', -1)
      case 'arr': {
        if (x.itens.length === 0) return '[]'
        const pad = ' '.repeat(recuo * (nivel + 1))
        const partes = x.itens.map((v) => pad + ir(v, nivel + 1))
        return `[${nl}${partes.join(`,${nl}`)}${nl}${' '.repeat(recuo * nivel)}]`
      }
      case 'obj': {
        if (x.campos.length === 0) return '{}'
        const pad = ' '.repeat(recuo * (nivel + 1))
        const partes = x.campos.map(([k, v]) => pad + JSON.stringify(k) + sep + ir(v, nivel + 1))
        return `{${nl}${partes.join(`,${nl}`)}${nl}${' '.repeat(recuo * nivel)}}`
      }
      default:
        throw new ErroJson('Nó desconhecido na árvore.', -1)
    }
  }
  return ir(no, 0)
}

/** Lista caminhos com entrada inválida, na ordem do documento. */
export function pendencias(no, caminho = [], saida = []) {
  if (no.t === 'pendente') saida.push({ caminho, erro: no.erro })
  else if (no.t === 'obj') no.campos.forEach(([k, v]) => pendencias(v, [...caminho, k], saida))
  else if (no.t === 'arr') no.itens.forEach((v, i) => pendencias(v, [...caminho, i], saida))
  return saida
}

// Com chaves duplicadas, o formulário edita a última ocorrência; as anteriores
// ficam preservadas como estão.
function indiceChave(obj, chave) {
  for (let k = obj.campos.length - 1; k >= 0; k--) if (obj.campos[k][0] === chave) return k
  return -1
}

/** Lê o nó no caminho, ou undefined se ausente ou se o caminho atravessa algo que não é objeto/lista. */
export function obter(no, caminho) {
  let atual = no
  for (const parte of caminho) {
    if (atual === undefined) return undefined
    if (typeof parte === 'number') {
      atual = atual.t === 'arr' ? atual.itens[parte] : undefined
    } else {
      if (atual.t !== 'obj') return undefined
      const k = indiceChave(atual, parte)
      atual = k < 0 ? undefined : atual.campos[k][1]
    }
  }
  return atual
}

/**
 * Retorna nova árvore com `novo` no caminho (imutável). `undefined` remove o campo.
 * Objetos intermediários ausentes são criados só quando há valor a gravar; um objeto
 * que fica vazio por remoção é removido. Caminho que atravessa valor de outro tipo
 * não é alterado.
 */
export function definir(no, caminho, novo) {
  if (caminho.length === 0) return novo
  const [parte, ...resto] = caminho
  if (typeof parte === 'number') {
    if (no.t !== 'arr' || parte < 0 || parte >= no.itens.length) return no
    const filho = definir(no.itens[parte], resto, novo)
    // Itens de lista só saem por removerItem; sem mudança, mesma referência.
    if (filho === undefined || filho === no.itens[parte]) return no
    const itens = no.itens.slice()
    itens[parte] = filho
    return { ...no, itens }
  }
  if (no.t !== 'obj') return no
  const k = indiceChave(no, parte)
  if (resto.length === 0 && novo === undefined && k < 0) return no
  const campos = no.campos.slice()
  if (resto.length === 0) {
    if (novo === undefined) {
      if (k >= 0) campos.splice(k, 1)
    } else if (k >= 0) campos[k] = [parte, novo]
    else campos.push([parte, novo])
    return { ...no, campos }
  }
  let filho = k >= 0 ? no.campos[k][1] : undefined
  if (filho === undefined) {
    if (novo === undefined) return no
    filho = typeof resto[0] === 'number' ? { t: 'arr', itens: [] } : { t: 'obj', campos: [] }
  }
  const atualizado = definir(filho, resto, novo)
  if (atualizado === filho && k >= 0) return no
  if (novo === undefined && atualizado.t === 'obj' && atualizado.campos.length === 0) {
    if (k >= 0) campos.splice(k, 1)
  } else if (k >= 0) campos[k] = [parte, atualizado]
  else campos.push([parte, atualizado])
  return { ...no, campos }
}

/** Acrescenta um item vazio `{}` à lista; nenhum valor fiscal é presumido. */
export function adicionarItem(raiz, chave) {
  const lista = obter(raiz, [chave])
  if (lista !== undefined && lista.t !== 'arr') return raiz
  const itens = lista ? [...lista.itens, { t: 'obj', campos: [] }] : [{ t: 'obj', campos: [] }]
  return definir(raiz, [chave], { t: 'arr', itens })
}

/** Remove o item na posição, mantendo no mínimo um. Não renumera campos. */
export function removerItem(raiz, chave, indice) {
  const lista = obter(raiz, [chave])
  if (!lista || lista.t !== 'arr' || lista.itens.length <= 1) return raiz
  if (indice < 0 || indice >= lista.itens.length) return raiz
  return definir(raiz, [chave], { t: 'arr', itens: lista.itens.filter((_, i) => i !== indice) })
}

/**
 * Normaliza texto digitado para número decimal em notação JSON, sem converter
 * para float. Aceita vírgula OU ponto como separador decimal; recusa separador de
 * milhar, espaços internos, sinal "+" e zeros à esquerda.
 */
export function normalizarDecimal(texto) {
  const t = texto.trim()
  if (t === '') return { vazio: true }
  if (/\s/.test(t)) return { erro: 'Não use espaços dentro do número.' }
  const virgulas = (t.match(/,/g) || []).length
  if (virgulas > 1 || (virgulas === 1 && t.includes('.'))) {
    return { erro: 'Use um único separador decimal (vírgula ou ponto) e nenhum separador de milhar.' }
  }
  const valor = t.replace(',', '.')
  if (NUMERO_COMPLETO.test(valor)) return { valor }
  if (/^-?0\d/.test(valor)) {
    return { erro: 'Número JSON não aceita zeros à esquerda. Códigos com zeros devem ser texto (modo JSON avançado).' }
  }
  return { erro: 'Número inválido. Formatos aceitos: 1234.56 ou 1234,56.' }
}

/**
 * Converte o texto de um campo em nó. `json` é o tipo JSON do campo (o do valor
 * existente, ou o do exemplo quando ausente). Retorna undefined para campo vazio
 * (omitido do corpo) ou nó `pendente` com mensagem quando inválido.
 */
export function interpretarEntrada(texto, json, decimal) {
  if (json === 'boolean') {
    if (texto === '') return undefined
    if (texto === 'true' || texto === 'false') return { t: 'bool', v: texto === 'true' }
    return { t: 'pendente', json, texto, erro: 'Escolha true ou false.' }
  }
  if (json === 'number' || decimal) {
    const r = normalizarDecimal(texto)
    if (r.vazio) return undefined
    if (r.erro !== undefined) return { t: 'pendente', json, texto, erro: r.erro }
    const no = json === 'number' ? { t: 'num', raw: r.valor } : { t: 'str', v: r.valor }
    return r.valor === texto ? no : { ...no, entrada: texto }
  }
  // Texto: enviado exatamente como digitado (códigos com zeros à esquerda intactos).
  if (texto === '') return undefined
  return { t: 'str', v: texto }
}

/** Texto a exibir no campo para o nó atual. */
export function textoDoNo(no) {
  if (no === undefined) return ''
  if (no.t === 'pendente') return no.texto
  if (no.t === 'num') return no.entrada ?? no.raw
  if (no.t === 'str') return no.entrada ?? no.v
  if (no.t === 'bool') return no.v ? 'true' : 'false'
  return ''
}

/** Tipo JSON do nó escalar, ou null se não editável como campo simples. */
export function tipoJson(no) {
  if (no.t === 'num') return 'number'
  if (no.t === 'str') return 'string'
  if (no.t === 'bool') return 'boolean'
  if (no.t === 'pendente') return no.json
  return null
}

/** Chaves do objeto fora da lista conhecida (preservadas, editáveis só no modo JSON). */
export function chavesExtras(no, conhecidas) {
  if (!no || no.t !== 'obj') return []
  const vistas = new Set()
  const extras = []
  for (const [k] of no.campos) {
    if (!conhecidas.includes(k) && !vistas.has(k)) extras.push(k)
    vistas.add(k)
  }
  return extras
}
