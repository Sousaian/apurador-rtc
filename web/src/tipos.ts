// Contrato do adaptador FastAPI (app/apurador/main.py).
// Valores monetários não inteiros chegam como string com o texto exato do motor.

export type Regime = 'regular' | 'simples'

export type Situacao = 'calculado' | 'simulado' | 'parcial' | 'falha' | 'sem_itens' | 'rejeitado'

export interface PinMotor {
  componente: string
  versao: string
  commit: string
  pre_release: boolean
  origem_versao: string
}

export interface VersaoMotor extends PinMotor {
  regime: Regime
  nome: string
}

export interface CabecalhoAviso {
  nome: string
  valor: string
}

export interface Resumo {
  situacao: Situacao
  itens: number
  itens_com_calculo: number
  itens_com_problema: number
  por_estado: Record<string, number>
  cabecalho_aviso_presente: boolean
}

export interface Envelope {
  regime: Regime
  nome: string
  aviso: string
  motor: PinMotor
  upstream: {
    status: number
    rota: string
    content_type: string
    cabecalhos_aviso: CabecalhoAviso[]
  }
  resumo: Resumo
  resposta: unknown
}

// GET /api/consultas/{tipo}. `resposta` é o DTO do motor sem interpretação:
// a forma não foi conferida nos fontes fixados, então nada aqui supõe campos fiscais.
export type SituacaoConsulta = 'encontrado' | 'sem_dados' | 'nao_encontrado' | 'recusado' | 'falha_motor'

export interface EnvelopeConsulta {
  tipo: string
  nome: string
  codigo: string
  data: string
  aviso: string
  motor: PinMotor
  upstream: {
    status: number
    rota: string
    content_type: string
    cabecalhos_aviso: CabecalhoAviso[]
  }
  situacao: SituacaoConsulta
  resposta: unknown
}

export type Registro = Record<string, unknown>

export function eRegistro(v: unknown): v is Registro {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
