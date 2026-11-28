import { caminhoConsulta, type TipoConsulta } from './consulta'
import { eRegistro, type Envelope, type EnvelopeConsulta, type Regime, type VersaoMotor } from './tipos'

export class FalhaApi extends Error {
  constructor(
    public readonly codigo: string,
    mensagem: string,
    public readonly status?: number,
  ) {
    super(mensagem)
  }
}

async function requisitar(caminho: string, init: RequestInit = {}): Promise<unknown> {
  let resp: Response
  try {
    resp = await fetch(caminho, { ...init, credentials: 'same-origin', redirect: 'error' })
  } catch {
    if (init.signal?.aborted) throw new FalhaApi('CANCELADO', 'Consulta cancelada ou sem resposta no prazo.')
    throw new FalhaApi('REDE', 'Não foi possível contatar o adaptador local.')
  }
  let dados: unknown = null
  try {
    dados = await resp.json()
  } catch {
    dados = null
  }
  if (!resp.ok) {
    const erro = eRegistro(dados) && eRegistro(dados.erro) ? dados.erro : null
    const codigo = typeof erro?.codigo === 'string' ? erro.codigo : `HTTP_${resp.status}`
    const mensagem = typeof erro?.mensagem === 'string' ? erro.mensagem : `O adaptador respondeu HTTP ${resp.status}.`
    throw new FalhaApi(codigo, mensagem, resp.status)
  }
  return dados
}

export async function carregarExemplo(regime: Regime): Promise<string> {
  let resp: Response
  try {
    resp = await fetch(`/api/exemplos/${regime}`, { credentials: 'same-origin', redirect: 'error' })
  } catch {
    throw new FalhaApi('REDE', 'Não foi possível carregar o exemplo.')
  }
  if (!resp.ok) throw new FalhaApi(`HTTP_${resp.status}`, 'Exemplo indisponível.', resp.status)
  // Texto bruto: o exemplo não passa por JSON.parse/stringify, preservando 100.00 etc.
  // A leitura para o formulário usa o parser sem perdas de src/arvore.js.
  return resp.text()
}

export async function carregarVersoes(): Promise<VersaoMotor[]> {
  const dados = await requisitar('/api/versoes')
  if (!eRegistro(dados) || !Array.isArray(dados.motores)) {
    throw new FalhaApi('RESPOSTA_INESPERADA', 'Lista de versões fora do formato esperado.')
  }
  return dados.motores as VersaoMotor[]
}

function eEnvelope(v: unknown): v is Envelope {
  return (
    eRegistro(v) &&
    eRegistro(v.motor) &&
    eRegistro(v.upstream) &&
    eRegistro(v.resumo) &&
    typeof v.resumo.situacao === 'string'
  )
}

// Corpo = serialização sem perdas da árvore do formulário (src/arvore.js); o texto
// segue intacto ao servidor e números não passam por float.
export async function simular(regime: Regime, texto: string, sinal: AbortSignal): Promise<Envelope> {
  const dados = await requisitar(`/api/simular/${regime}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: texto,
    signal: sinal,
  })
  if (!eEnvelope(dados)) {
    throw new FalhaApi('RESPOSTA_INESPERADA', 'Resposta do adaptador fora do formato esperado.')
  }
  return dados
}

function eEnvelopeConsulta(v: unknown): v is EnvelopeConsulta {
  return (
    eRegistro(v) &&
    typeof v.codigo === 'string' &&
    typeof v.data === 'string' &&
    typeof v.situacao === 'string' &&
    eRegistro(v.motor) &&
    eRegistro(v.upstream) &&
    Array.isArray(v.upstream.cabecalhos_aviso)
  )
}

// Consulta pontual: o navegador escolhe só o tipo (lista fixa), o código e a data.
// O destino upstream é montado no servidor.
export async function consultar(
  tipo: TipoConsulta,
  codigo: string,
  data: string,
  sinal: AbortSignal,
): Promise<EnvelopeConsulta> {
  const dados = await requisitar(caminhoConsulta(tipo, codigo, data), { signal: sinal })
  if (!eEnvelopeConsulta(dados)) {
    throw new FalhaApi('RESPOSTA_INESPERADA', 'Resposta do adaptador fora do formato esperado.')
  }
  return dados
}
