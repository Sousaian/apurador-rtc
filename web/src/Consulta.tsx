import { useEffect, useRef, useState, type FormEvent } from 'react'
import { FalhaApi, consultar } from './api'
import { TIPOS_CONSULTA, tipoConsulta, validarCodigo, validarData, type TipoConsulta } from './consulta'
import { TabelaValores, Tag, type Tom } from './Resultado'
import type { EnvelopeConsulta, SituacaoConsulta } from './tipos'

// Seção independente do simulador: não lê nem altera a operação; nada é aplicado.
// O retorno é exibido campo a campo, como chegou: a forma do DTO upstream não foi
// conferida nos fontes fixados e a interface não supõe campos fiscais.

const PRAZO_MS = 60_000

const SITUACOES: Record<SituacaoConsulta, { titulo: string; tom: Tom }> = {
  encontrado: { titulo: 'Dados retornados pelo motor', tom: 'neutro' },
  sem_dados: { titulo: 'O motor não retornou dados', tom: 'aviso' },
  nao_encontrado: { titulo: 'Não encontrado pelo motor', tom: 'aviso' },
  recusado: { titulo: 'O motor recusou a consulta', tom: 'erro' },
  falha_motor: { titulo: 'Falha no motor', tom: 'erro' },
}

function explicar(env: EnvelopeConsulta): string {
  const http = env.upstream.status
  switch (env.situacao) {
    case 'encontrado':
      return 'Campos exibidos exatamente como recebidos, sem interpretação local.'
    case 'sem_dados':
      return `HTTP ${http} sem conteúdo para este código nesta data. Isso não confirma nem nega vigência.`
    case 'nao_encontrado':
      return 'HTTP 404 do motor para este código nesta data. Confira o código e a data; a interface não sugere alternativas.'
    case 'recusado':
      return `HTTP ${http}. Mensagens do motor abaixo, sem alteração.`
    case 'falha_motor':
      return `HTTP ${http}. O motor não concluiu a consulta.`
    default:
      return `HTTP ${http}.`
  }
}

type Estado =
  | { tipo: 'vazio' }
  | { tipo: 'carregando'; nome: string }
  | { tipo: 'erro'; erro: FalhaApi }
  | { tipo: 'resultado'; env: EnvelopeConsulta }

function Retorno({ env }: { env: EnvelopeConsulta }) {
  const s = SITUACOES[env.situacao] ?? { titulo: env.situacao, tom: 'neutro' as Tom }
  const avisos = env.upstream.cabecalhos_aviso
  const temResposta = env.resposta !== null && env.resposta !== undefined
  return (
    <>
      <div className={`faixa faixa-${s.tom}`}>
        <p className="faixa-titulo">
          {s.titulo} <Tag tom={s.tom}>{env.situacao}</Tag>
        </p>
        <p>{explicar(env)}</p>
        <p className="faixa-fixa">{env.aviso}</p>
      </div>

      <dl className="meta">
        <div>
          <dt>Consulta</dt>
          <dd>{env.nome}</dd>
        </div>
        <div>
          <dt>Código consultado</dt>
          <dd>
            <code>{env.codigo}</code>
          </dd>
        </div>
        <div>
          <dt>Data de referência</dt>
          <dd>
            <code>{env.data}</code>
          </dd>
        </div>
      </dl>

      <section aria-labelledby="t-consulta-avisos" className={avisos.length > 0 ? 'bloco faixa faixa-aviso' : 'bloco'}>
        <h4 id="t-consulta-avisos">Cabeçalhos de aviso do motor</h4>
        {avisos.length > 0 ? (
          <ul className="avisos">
            {avisos.map((a, i) => (
              <li key={i}>
                <code>{a.nome}</code>: {a.valor}
              </li>
            ))}
          </ul>
        ) : (
          <p className="nota">Nenhum cabeçalho de aviso recebido.</p>
        )}
      </section>

      {temResposta && (
        <section aria-labelledby="t-consulta-campos" className="bloco">
          <h4 id="t-consulta-campos">Campos retornados pelo motor</h4>
          <TabelaValores dados={env.resposta} titulo={`Campos retornados para ${env.nome} ${env.codigo}`} />
        </section>
      )}

      <p className="nota">
        Nada foi aplicado à operação. Para usar um código no simulador, digite-o no campo correspondente do formulário.
      </p>

      <details className="bloco tecnico">
        <summary>Detalhes técnicos: origem, rota e JSON</summary>
        <dl className="meta">
          <div>
            <dt>Origem</dt>
            <dd>
              {env.motor.componente} {env.motor.versao}
              {env.motor.pre_release && ' (pré-release)'}
              <br />
              <code className="commit">{env.motor.commit}</code>
            </dd>
          </div>
          <div>
            <dt>Origem da versão</dt>
            <dd>{env.motor.origem_versao}</dd>
          </div>
          <div>
            <dt>Rota upstream</dt>
            <dd>
              <code>{env.upstream.rota}</code> · HTTP {env.upstream.status}
            </dd>
          </div>
        </dl>
        <p className="rotulo">JSON completo devolvido pelo adaptador</p>
        <pre className="bruto" tabIndex={0} aria-label="JSON completo devolvido pelo adaptador">
          {JSON.stringify(env, null, 2)}
        </pre>
      </details>
    </>
  )
}

interface Props {
  /** Painel visível. Resposta com o painel oculto não move o foco. */
  ativa: boolean
  /** Texto de status (anunciado pelo App fora dos painéis) e se há consulta em andamento. */
  aoMudar: (status: string, pendente: boolean) => void
  /** Resposta (sucesso ou erro) chegou com o painel oculto. */
  aoRespostaOculta: () => void
}

export function Consulta({ ativa, aoMudar, aoRespostaOculta }: Props) {
  const [tipo, setTipo] = useState<TipoConsulta>('ncm')
  const [codigo, setCodigo] = useState('')
  const [data, setData] = useState('')
  const [tentou, setTentou] = useState(false)
  const [estado, setEstado] = useState<Estado>({ tipo: 'vazio' })
  const controle = useRef<AbortController | null>(null)
  const titulo = useRef<HTMLHeadingElement>(null)
  const campoCodigo = useRef<HTMLInputElement>(null)
  const campoData = useRef<HTMLInputElement>(null)
  // Lida no efeito de resposta sem que trocar de aba o dispare de novo.
  const visivel = useRef(ativa)
  visivel.current = ativa

  useEffect(() => () => controle.current?.abort(), [])
  useEffect(() => {
    if (estado.tipo !== 'resultado' && estado.tipo !== 'erro') return
    if (visivel.current) titulo.current?.focus()
    else aoRespostaOculta()
  }, [estado, aoRespostaOculta])

  const definicao = tipoConsulta(tipo) ?? TIPOS_CONSULTA[0]
  const vCodigo = validarCodigo(tipo, codigo)
  const vData = validarData(data)
  const erroCodigo = tentou && 'erro' in vCodigo ? vCodigo.erro : null
  const erroData = tentou && 'erro' in vData ? vData.erro : null
  const carregando = estado.tipo === 'carregando'

  function enviar(ev: FormEvent) {
    ev.preventDefault()
    if (carregando) return
    setTentou(true)
    if ('erro' in vCodigo) {
      campoCodigo.current?.focus()
      return
    }
    if ('erro' in vData) {
      campoData.current?.focus()
      return
    }
    controle.current?.abort()
    const c = new AbortController()
    controle.current = c
    const prazo = window.setTimeout(() => c.abort(), PRAZO_MS)
    setEstado({ tipo: 'carregando', nome: definicao.nome })
    consultar(tipo, vCodigo.valor, vData.valor, c.signal)
      .then((env) => {
        if (controle.current === c) setEstado({ tipo: 'resultado', env })
      })
      .catch((e: unknown) => {
        if (controle.current !== c) return
        const erro = e instanceof FalhaApi ? e : new FalhaApi('DESCONHECIDO', 'Falha inesperada na interface.')
        setEstado({ tipo: 'erro', erro })
      })
      .finally(() => {
        window.clearTimeout(prazo)
        if (controle.current === c) controle.current = null
      })
  }

  const status =
    estado.tipo === 'carregando'
      ? `Consultando ${estado.nome}. Aguarde.`
      : estado.tipo === 'resultado'
        ? `Consulta concluída: ${SITUACOES[estado.env.situacao]?.titulo ?? estado.env.situacao}.`
        : estado.tipo === 'erro'
          ? 'Consulta não concluída.'
          : ''

  useEffect(() => {
    aoMudar(status, carregando)
  }, [status, carregando, aoMudar])

  const descCodigo = erroCodigo ? 'c-codigo-ajuda c-codigo-erro' : 'c-codigo-ajuda'
  const descData = erroData ? 'c-data-ajuda c-data-erro' : 'c-data-ajuda'

  return (
    <section id="consulta" className="painel consulta" aria-labelledby="t-consulta">
      <h2 id="t-consulta">Consulta de códigos</h2>
      <p className="ajuda">
        Consulta pontual de NCM, NBS ou cClassTrib (CBS/IBS) numa data, nos dados abertos do motor regular local.
        Independente da operação: nada é lido do formulário nem aplicado a ele. Não é recomendação fiscal.
      </p>

      <div className="consulta-grade">
        <form onSubmit={enviar} noValidate>
          <fieldset className="regimes" disabled={carregando}>
            <legend>Tipo de código</legend>
            {TIPOS_CONSULTA.map((t) => (
              <label key={t.id} className="opcao">
                <input
                  type="radio"
                  name="tipo-consulta"
                  value={t.id}
                  checked={tipo === t.id}
                  onChange={() => {
                    setTipo(t.id)
                    setTentou(false)
                  }}
                />
                <span>
                  <span className="opcao-nome">{t.nome}</span>
                  <span className="opcao-detalhe">{t.detalhe}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <fieldset className="envoltorio" disabled={carregando}>
            <legend className="sr-only">Código e data</legend>
            <div className="campos">
              <div className="campo">
                <label htmlFor="c-codigo" className="rotulo-campo">
                  Código {definicao.nome}
                </label>
                <input
                  id="c-codigo"
                  ref={campoCodigo}
                  type="text"
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value)}
                  inputMode={definicao.numerico ? 'numeric' : undefined}
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-invalid={erroCodigo ? true : undefined}
                  aria-describedby={descCodigo}
                />
                <p id="c-codigo-ajuda" className="ajuda-campo">
                  {definicao.ajuda}
                </p>
                {erroCodigo && (
                  <p id="c-codigo-erro" className="erro-campo">
                    {erroCodigo}
                  </p>
                )}
              </div>
              <div className="campo">
                <label htmlFor="c-data" className="rotulo-campo">
                  Data de referência
                </label>
                <input
                  id="c-data"
                  ref={campoData}
                  type="text"
                  value={data}
                  onChange={(e) => setData(e.target.value)}
                  placeholder="AAAA-MM-DD"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={erroData ? true : undefined}
                  aria-describedby={descData}
                />
                <p id="c-data-ajuda" className="ajuda-campo">
                  Obrigatória, no formato AAAA-MM-DD. Não há data padrão: a interface não presume vigência.
                </p>
                {erroData && (
                  <p id="c-data-erro" className="erro-campo">
                    {erroData}
                  </p>
                )}
              </div>
            </div>
          </fieldset>

          <div className="acoes">
            <button type="submit" className="primario" disabled={carregando}>
              {carregando ? 'Consultando…' : 'Consultar'}
            </button>
            {carregando && (
              <button type="button" onClick={() => controle.current?.abort()}>
                Cancelar consulta
              </button>
            )}
          </div>
        </form>

        <div className="consulta-retorno" aria-busy={carregando}>
          <h3 id="t-consulta-retorno" ref={titulo} tabIndex={-1}>
            Retorno da consulta
          </h3>
          {estado.tipo === 'vazio' && (
            <p className="vazio">Nenhuma consulta nesta sessão. Escolha o tipo, informe código e data. Nada é salvo.</p>
          )}
          {estado.tipo === 'carregando' && <p className="vazio">Consultando {estado.nome} no motor regular…</p>}
          {estado.tipo === 'erro' && (
            <div className="faixa faixa-erro" role="alert">
              <p className="faixa-titulo">Consulta não concluída</p>
              <p>{estado.erro.message}</p>
              <p>Confira o código e a data e tente de novo.</p>
              <p className="faixa-fixa">
                Código: <code>{estado.erro.codigo}</code>
                {estado.erro.status !== undefined && ` · HTTP ${estado.erro.status}`}
              </p>
            </div>
          )}
          {estado.tipo === 'resultado' && <Retorno env={estado.env} />}
        </div>
      </div>
    </section>
  )
}
