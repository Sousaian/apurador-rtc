// Testes do núcleo do formulário: node --test test/ (sem dependências).
// Conferem que o corpo gerado é o exemplo F0 sem perdas e que a edição não
// arredonda nem converte valores. Não testam regra fiscal (não há nenhuma aqui).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  ErroJson,
  adicionarItem,
  analisar,
  chavesExtras,
  definir,
  interpretarEntrada,
  normalizarDecimal,
  obter,
  pendencias,
  removerItem,
  serializar,
} from '../src/arvore.js'

const fixture = (nome) => readFileSync(new URL(`../../tests/fixtures/${nome}.json`, import.meta.url), 'utf8')

// Minificador independente do código testado: remove só espaços fora de strings.
function minificar(texto) {
  let saida = ''
  let emCadeia = false
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (emCadeia) {
      saida += c
      if (c === '\\') saida += texto[++i]
      else if (c === '"') emCadeia = false
    } else if (c === '"') {
      emCadeia = true
      saida += c
    } else if (!' \n\r\t'.includes(c)) saida += c
  }
  return saida
}

const ida = (nome) => analisar(fixture(nome))

for (const regime of ['regular', 'simples']) {
  test(`round-trip ${regime}: corpo sem edição tem os mesmos tokens da fixture`, () => {
    const texto = fixture(regime)
    const arvore = analisar(texto)
    assert.equal(serializar(arvore, 0), minificar(texto))
    // Forma indentada (a enviada) também volta aos mesmos tokens.
    assert.equal(minificar(serializar(arvore, 2)), minificar(texto))
    assert.equal(serializar(analisar(serializar(arvore, 2)), 0), minificar(texto))
  })

  test(`round-trip ${regime}: nenhum campo de objeto se perde`, () => {
    const contar = (no) =>
      no.t === 'obj'
        ? no.campos.length + no.campos.reduce((s, [, v]) => s + contar(v), 0)
        : no.t === 'arr'
          ? no.itens.reduce((s, v) => s + contar(v), 0)
          : 0
    const total = (fixture(regime).match(/"\s*:/g) || []).length
    assert.equal(contar(ida(regime)), total)
  })
}

test('regular: números mantêm o texto exato e códigos seguem string', () => {
  const r = ida('regular')
  assert.deepEqual(obter(r, ['itens', 0, 'baseCalculo']), { t: 'num', raw: '100.00' })
  assert.deepEqual(obter(r, ['itens', 1, 'aliquotasNominais', 'impostoSeletivo', 'adValorem']), {
    t: 'num',
    raw: '10.0',
  })
  assert.deepEqual(obter(r, ['itens', 1, 'impostoSeletivo', 'impostoInformado']), { t: 'num', raw: '15.00' })
  assert.deepEqual(obter(r, ['itens', 1, 'cst']), { t: 'str', v: '000' })
  assert.deepEqual(obter(r, ['itens', 3, 'ncm']), { t: 'str', v: '02013000' })
  assert.deepEqual(obter(r, ['municipio']), { t: 'num', raw: '4314902' })
})

test('simples: decimais em string continuam string, booleanos continuam booleanos', () => {
  const s = ida('simples')
  assert.deepEqual(obter(s, ['itens', 0, 'baseCalculo']), { t: 'str', v: '1000.00' })
  assert.deepEqual(obter(s, ['aliquotasEfetivas', 'anexoI', 'pCBSSN']), { t: 'str', v: '1.1612' })
  assert.deepEqual(obter(s, ['aliquotasEfetivas', 'fatorR']), { t: 'bool', v: true })
  assert.deepEqual(obter(s, ['itens', 0, 'cAtivSN']), { t: 'str', v: '01' })
  assert.deepEqual(obter(s, ['tpDoc']), { t: 'str', v: '55' })
})

test('centavos: vírgula vira ponto, casas e zeros à direita preservados, sem float', () => {
  assert.deepEqual(interpretarEntrada('100,50', 'number', false), { t: 'num', raw: '100.50', entrada: '100,50' })
  assert.deepEqual(interpretarEntrada('0.10', 'number', false), { t: 'num', raw: '0.10' })
  assert.deepEqual(interpretarEntrada('0,01', 'number', false), { t: 'num', raw: '0.01', entrada: '0,01' })
  assert.deepEqual(interpretarEntrada('100.00', 'number', false), { t: 'num', raw: '100.00' })
  // Valores que float arredondaria: o texto chega intacto ao corpo.
  for (const v of ['0.1', '9007199254740993', '12345678901234567890.123456789', '1000.005', '-0.30']) {
    const no = interpretarEntrada(v, 'number', false)
    assert.equal(no.raw, v)
    assert.equal(serializar({ t: 'obj', campos: [['v', no]] }, 0), `{"v":${v}}`)
  }
  // Decimal em string (Simples) segue string.
  assert.deepEqual(interpretarEntrada('1000,50', 'string', true), { t: 'str', v: '1000.50', entrada: '1000,50' })
  assert.deepEqual(interpretarEntrada(' 2.00 ', 'string', true), { t: 'str', v: '2.00', entrada: ' 2.00 ' })
})

test('entradas numéricas ambíguas ficam pendentes, sem palpite', () => {
  for (const v of ['1.000,00', '1,000.00', '1,2,3', '1 000', '+1', '01', '00.5', '1.', '.5', 'abc', '1e', 'NaN']) {
    const no = interpretarEntrada(v, 'number', false)
    assert.equal(no.t, 'pendente', v)
    assert.equal(no.texto, v)
    assert.ok(no.erro.length > 0)
  }
  assert.ok('erro' in normalizarDecimal('0123'))
  assert.match(normalizarDecimal('0123').erro, /zeros à esquerda/)
})

test('texto e códigos: enviados como digitados; vazio omite o campo', () => {
  assert.deepEqual(interpretarEntrada('000001', 'string', false), { t: 'str', v: '000001' })
  assert.deepEqual(interpretarEntrada('2027-03-10T10:00:00-03:00', 'string', false), {
    t: 'str',
    v: '2027-03-10T10:00:00-03:00',
  })
  assert.equal(interpretarEntrada('', 'string', false), undefined)
  assert.equal(interpretarEntrada('   ', 'number', false), undefined)
  assert.equal(interpretarEntrada('', 'boolean', false), undefined)
  assert.deepEqual(interpretarEntrada('false', 'boolean', false), { t: 'bool', v: false })
})

test('editar um campo preserva todo o resto, inclusive opcionais e IS aninhado', () => {
  const texto = fixture('regular')
  const r = ida('regular')
  const editado = definir(r, ['itens', 0, 'baseCalculo'], interpretarEntrada('100,10', 'number', false))
  const esperado = minificar(texto).replace('"baseCalculo":100.00', '"baseCalculo":100.10')
  assert.notEqual(esperado, minificar(texto))
  assert.equal(serializar(editado, 0), esperado)
  // Árvore original intacta (edição imutável → "Restaurar exemplo" confiável).
  assert.equal(serializar(r, 0), minificar(texto))

  const s = ida('simples')
  const s2 = definir(s, ['aliquotasEfetivas', 'anexoI', 'pIBSSN'], interpretarEntrada('0,0130', 'string', true))
  assert.equal(
    serializar(s2, 0),
    minificar(fixture('simples')).replace('"pIBSSN":"0.0129"', '"pIBSSN":"0.0130"'),
  )
})

test('campos desconhecidos são preservados e listados', () => {
  const texto = fixture('simples').replace('"CRT": "1",', '"CRT": "1", "campoFuturo": {"x": 1.50, "y": [0.10]},')
  const s = analisar(texto)
  assert.deepEqual(chavesExtras(s, ['id', 'versao', 'data', 'tpDoc', 'CRT', 'aliquotasEfetivas', 'itens']), [
    'campoFuturo',
  ])
  const editado = definir(s, ['itens', 0, 'cClassTrib'], interpretarEntrada('000002', 'string', false))
  assert.ok(serializar(editado, 0).includes('"campoFuturo":{"x":1.50,"y":[0.10]}'))
  assert.ok(serializar(editado, 0).includes('"cClassTrib":"000002"'))
})

test('remover campo e criar grupo aninhado ausente', () => {
  const r = ida('regular')
  // Item 1 (índice 0) não tem impostoSeletivo: preencher cria o grupo.
  assert.equal(obter(r, ['itens', 0, 'impostoSeletivo']), undefined)
  const criado = definir(r, ['itens', 0, 'impostoSeletivo', 'cst'], interpretarEntrada('000', 'string', false))
  assert.deepEqual(obter(criado, ['itens', 0, 'impostoSeletivo']), { t: 'obj', campos: [['cst', { t: 'str', v: '000' }]] })
  // Esvaziar o único campo remove o grupo vazio.
  const desfeito = definir(criado, ['itens', 0, 'impostoSeletivo', 'cst'], undefined)
  assert.equal(serializar(desfeito, 0), serializar(r, 0))
  // Remover campo opcional existente tira só aquela chave.
  const semUnidade = definir(r, ['itens', 0, 'unidade'], undefined)
  assert.equal(serializar(semUnidade, 0), minificar(fixture('regular')).replace(',"unidade":"KG"', ''))
  // Remover nada do que não existe não muda a árvore.
  assert.equal(definir(r, ['itens', 2, 'impostoSeletivo', 'cst'], undefined), r)
})

test('itens: adicionar cria objeto vazio; remover mantém no mínimo um', () => {
  const s = ida('simples')
  const mais = adicionarItem(s, 'itens')
  assert.equal(obter(mais, ['itens']).itens.length, 2)
  assert.deepEqual(obter(mais, ['itens', 1]), { t: 'obj', campos: [] })
  assert.equal(removerItem(s, 'itens', 0), s)
  const menos = removerItem(mais, 'itens', 1)
  assert.equal(serializar(menos, 0), serializar(s, 0))

  const r = ida('regular')
  const sem2 = removerItem(r, 'itens', 1)
  assert.equal(obter(sem2, ['itens']).itens.length, 3)
  // Não renumera: o campo numero dos demais fica como estava.
  assert.deepEqual(obter(sem2, ['itens', 1, 'numero']), { t: 'num', raw: '3' })
})

test('pendência bloqueia a serialização e aponta o caminho', () => {
  const r = ida('regular')
  const ruim = definir(r, ['itens', 2, 'baseCalculo'], interpretarEntrada('1.200,00', 'number', false))
  assert.deepEqual(
    pendencias(ruim).map((p) => p.caminho),
    [['itens', 2, 'baseCalculo']],
  )
  assert.throws(() => serializar(ruim), ErroJson)
  assert.deepEqual(pendencias(r), [])
})

test('parser recusa JSON inválido e preserva strings com escapes', () => {
  for (const t of ['{', '{"a":1,}', '{"a":NaN}', '{"a":01}', '{"a":1}x', "{'a':1}", '{"a":"\u0001"}', '[1 2]']) {
    assert.throws(() => analisar(t), ErroJson, t)
  }
  const s = analisar('{"t":"a\\"b\\u00e9\\n","n":-0.0e+5,"z":null,"l":[]}')
  assert.deepEqual(obter(s, ['t']), { t: 'str', v: 'a"bé\n' })
  assert.deepEqual(obter(s, ['n']), { t: 'num', raw: '-0.0e+5' })
  assert.equal(JSON.parse(serializar(s)).t, 'a"bé\n')
})
