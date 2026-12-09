// Navegação entre as duas tarefas da página (JS puro, testado com `node --test`).
// Só apresentação: nenhuma regra fiscal, nenhum armazenamento. O hash `#consulta`
// é o mesmo âncora documentado antes do redesenho e passa a abrir a aba de consulta.

export const ABAS = ['simulacao', 'consulta']

// Hash → aba. Sem hash (ou `#` vazio) é a simulação; hash desconhecido não muda nada (null).
export function abaDoHash(hash) {
  if (hash === '#consulta') return 'consulta'
  if (hash === '' || hash === '#') return 'simulacao'
  return null
}

// Aba → hash da URL. A simulação é o padrão e não ganha âncora nova.
export function hashDaAba(aba) {
  return aba === 'consulta' ? '#consulta' : ''
}

// Teclado do padrão WAI-ARIA Tabs: setas com volta, Home e End. Outras teclas: null.
export function abaVizinha(atual, tecla) {
  const i = ABAS.indexOf(atual)
  if (i < 0) return null
  const n = ABAS.length
  switch (tecla) {
    case 'ArrowRight':
      return ABAS[(i + 1) % n]
    case 'ArrowLeft':
      return ABAS[(i - 1 + n) % n]
    case 'Home':
      return ABAS[0]
    case 'End':
      return ABAS[n - 1]
    default:
      return null
  }
}

// Resposta que chega num painel oculto não leva o foco para lá.
export function podeFocar(ativa, painel) {
  return ativa === painel
}

// Indicação visível e anunciada no rótulo da aba inativa. A aba ativa não precisa.
export function indicadorAba({ ativa, pendente, nova }) {
  if (ativa) return ''
  if (pendente) return 'em andamento'
  if (nova) return 'resposta nova'
  return ''
}
