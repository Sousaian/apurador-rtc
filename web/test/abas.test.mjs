// Testes da navegação entre tarefas: node --test (sem dependências).
// Cobre o contrato usado pelo App: âncora #consulta, teclado das abas e foco só no painel ativo.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ABAS, abaDoHash, abaVizinha, hashDaAba, indicadorAba, podeFocar } from '../src/abas.js'

test('duas tarefas, simulação primeiro', () => {
  assert.deepEqual(ABAS, ['simulacao', 'consulta'])
})

test('#consulta documentado abre a consulta direto; sem hash é a simulação', () => {
  assert.equal(abaDoHash('#consulta'), 'consulta')
  assert.equal(abaDoHash(''), 'simulacao')
  assert.equal(abaDoHash('#'), 'simulacao')
  // Hash desconhecido não troca de aba (null = manter a atual).
  for (const h of ['#Consulta', '#consulta/x', '#t-resultado', '#simulacao', 'consulta']) {
    assert.equal(abaDoHash(h), null, h)
  }
})

test('hash da aba: só a consulta ganha âncora, e ida e volta é estável', () => {
  assert.equal(hashDaAba('consulta'), '#consulta')
  assert.equal(hashDaAba('simulacao'), '')
  for (const a of ABAS) assert.equal(abaDoHash(hashDaAba(a)), a)
})

test('teclado das abas: setas com volta, Home e End', () => {
  assert.equal(abaVizinha('simulacao', 'ArrowRight'), 'consulta')
  assert.equal(abaVizinha('consulta', 'ArrowRight'), 'simulacao')
  assert.equal(abaVizinha('simulacao', 'ArrowLeft'), 'consulta')
  assert.equal(abaVizinha('consulta', 'ArrowLeft'), 'simulacao')
  assert.equal(abaVizinha('consulta', 'Home'), 'simulacao')
  assert.equal(abaVizinha('simulacao', 'End'), 'consulta')
  for (const t of ['Enter', ' ', 'Tab', 'ArrowDown', 'ArrowUp', 'a']) assert.equal(abaVizinha('simulacao', t), null, t)
  assert.equal(abaVizinha('outra', 'ArrowRight'), null)
})

test('resposta em painel oculto não rouba o foco', () => {
  assert.equal(podeFocar('simulacao', 'simulacao'), true)
  assert.equal(podeFocar('consulta', 'simulacao'), false)
  assert.equal(podeFocar('simulacao', 'consulta'), false)
})

test('indicador da aba inativa: pendente antes de nova; aba ativa sem indicador', () => {
  assert.equal(indicadorAba({ ativa: true, pendente: true, nova: true }), '')
  assert.equal(indicadorAba({ ativa: false, pendente: true, nova: true }), 'em andamento')
  assert.equal(indicadorAba({ ativa: false, pendente: false, nova: true }), 'resposta nova')
  assert.equal(indicadorAba({ ativa: false, pendente: false, nova: false }), '')
})
