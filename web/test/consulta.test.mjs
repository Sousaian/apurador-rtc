// Testes do núcleo da consulta pontual: node --test (sem dependências).
// Só formato e transporte; nenhuma regra fiscal é testada porque não há nenhuma.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MAX_CODIGO, TIPOS_CONSULTA, caminhoConsulta, validarCodigo, validarData } from '../src/consulta.js'

test('somente os três tipos do escopo', () => {
  assert.deepEqual(
    TIPOS_CONSULTA.map((t) => t.id),
    ['ncm', 'nbs', 'cclasstrib-cbs-ibs'],
  )
})

test('código preservado como texto exato, com zeros à esquerda', () => {
  assert.deepEqual(validarCodigo('ncm', '02013000'), { valor: '02013000' })
  assert.deepEqual(validarCodigo('cclasstrib-cbs-ibs', '000001'), { valor: '000001' })
  assert.deepEqual(validarCodigo('nbs', '1.2201.12.00'), { valor: '1.2201.12.00' })
  // Só as pontas perdem espaço; o miolo não é tocado.
  assert.deepEqual(validarCodigo('ncm', '  02013000 '), { valor: '02013000' })
  assert.deepEqual(validarCodigo('ncm', '0'.repeat(MAX_CODIGO)), { valor: '0'.repeat(MAX_CODIGO) })
})

test('códigos fora do formato são recusados', () => {
  for (const id of ['ncm', 'nbs', 'cclasstrib-cbs-ibs']) {
    for (const v of ['', '   ', 'abc', '2203 0000', '../x', '1/2', '.', '.01', '-1', '１２３', '0'.repeat(MAX_CODIGO + 1)]) {
      assert.ok('erro' in validarCodigo(id, v), `${id}: ${JSON.stringify(v)}`)
    }
  }
  assert.ok('erro' in validarCodigo('cclasstrib-cbs-ibs', '000.01'))
  assert.ok('erro' in validarCodigo('is', '000001'))
})

test('data explícita AAAA-MM-DD, sem default', () => {
  assert.deepEqual(validarData('2027-03-10'), { valor: '2027-03-10' })
  assert.deepEqual(validarData('2028-02-29'), { valor: '2028-02-29' })
  assert.deepEqual(validarData(' 2027-03-10 '), { valor: '2027-03-10' })
  for (const v of ['', '2027-3-10', '10/03/2027', '20270310', '2027-02-29', '2100-02-29', '2027-13-01',
    '2027-04-31', '0000-01-01', '2027-03-10T00:00', '２０２７-03-10', 'hoje']) {
    assert.ok('erro' in validarData(v), JSON.stringify(v))
  }
  assert.deepEqual(validarData('2000-02-29'), { valor: '2000-02-29' })
})

test('caminho no adaptador com parâmetros codificados', () => {
  assert.equal(caminhoConsulta('ncm', '02013000', '2027-03-10'), '/api/consultas/ncm?codigo=02013000&data=2027-03-10')
  assert.equal(
    caminhoConsulta('cclasstrib-cbs-ibs', '000001', '2027-03-10'),
    '/api/consultas/cclasstrib-cbs-ibs?codigo=000001&data=2027-03-10',
  )
  assert.equal(caminhoConsulta('nbs', 'a&b=c', 'x'), '/api/consultas/nbs?codigo=a%26b%3Dc&data=x')
  assert.throws(() => caminhoConsulta('http://x', '1', '2027-03-10'))
})
