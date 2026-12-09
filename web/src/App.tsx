import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { ABAS, abaDoHash, abaVizinha, hashDaAba, indicadorAba, podeFocar, type Aba } from './abas'
import { FalhaApi, carregarExemplo, carregarVersoes, simular } from './api'
import { ErroJson, analisar, pendencias, serializar, type No } from './arvore'
import { Consulta } from './Consulta'
import { ESQUEMAS } from './esquema'
import { Formulario, idCampo, type Alterar } from './Formulario'
import { Resultado, type EstadoResultado } from './Resultado'
import type { Regime, VersaoMotor } from './tipos'

const REGIMES: { id: Regime; nome: string; detalhe: string }[] = [
  { id: 'regular', nome: 'Regime regular', detalhe: 'IBS, CBS e IS por item.' },
  { id: 'simples', nome: 'Simples Nacional', detalhe: 'Rota não assistida.' },
]
const PRAZO_MS = 90_000

const ROTULOS_ABA: Record<Aba, string> = { simulacao: 'Simular operação', consulta: 'Consultar códigos' }

type PorRegime<T> = Partial<Record<Regime, T>>

// Árvore sem perdas a partir do texto: números mantêm o texto original.
function lerOperacao(texto: string): { no: No } | { erro: string } {
  if (texto.trim() === '') return { erro: 'A operação está vazia.' }
  try {
    const no = analisar(texto)
    if (no.t !== 'obj') return { erro: 'A operação deve ser um objeto JSON.' }
    return { no }
  } catch (e) {
    return { erro: `JSON inválido: ${e instanceof ErroJson ? e.message : 'erro de sintaxe'}.` }
  }
}

function focarCampo(id: string) {
  const el = document.getElementById(id)
  if (!el) return
  // Abre grupos recolhidos que contenham o campo antes de focar.
  for (let p = el.parentElement; p; p = p.parentElement) if (p instanceof HTMLDetailsElement) p.open = true
  el.focus()
}

// `#consulta` (âncora documentada) abre direto a consulta; sem hash, a simulação.
function abaInicial(): Aba {
  return abaDoHash(window.location.hash) ?? 'simulacao'
}

export default function App() {
  const [aba, setAba] = useState<Aba>(abaInicial)
  const [novas, setNovas] = useState<Record<Aba, boolean>>({ simulacao: false, consulta: false })
  const [consulta, setConsulta] = useState<{ status: string; pendente: boolean }>({ status: '', pendente: false })
  const [regime, setRegime] = useState<Regime>('regular')
  const [exemplos, setExemplos] = useState<PorRegime<No>>({})
  const [arvores, setArvores] = useState<PorRegime<No>>({})
  const [rascunhos, setRascunhos] = useState<PorRegime<string>>({})
  const [geracao, setGeracao] = useState(0)
  const [erroJson, setErroJson] = useState<string | null>(null)
  const [tentou, setTentou] = useState(false)
  const [erroExemplo, setErroExemplo] = useState<string | null>(null)
  const [versoes, setVersoes] = useState<VersaoMotor[] | null>(null)
  const [erroVersoes, setErroVersoes] = useState<string | null>(null)
  const [estado, setEstado] = useState<EstadoResultado>({ tipo: 'vazio' })
  const controle = useRef<AbortController | null>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const titulo = useRef<HTMLHeadingElement>(null)
  const abasRef = useRef<Partial<Record<Aba, HTMLButtonElement | null>>>({})
  // Lida pelos efeitos de resposta sem que trocar de aba os dispare de novo.
  const abaAtual = useRef<Aba>(aba)
  abaAtual.current = aba

  useEffect(() => {
    carregarVersoes()
      .then(setVersoes)
      .catch((e: unknown) => setErroVersoes(e instanceof FalhaApi ? e.message : 'Falha ao carregar versões.'))
  }, [])

  // Hash digitado ou link interno para #consulta troca a aba visível.
  useEffect(() => {
    function ouvir() {
      const a = abaDoHash(window.location.hash)
      if (a === null) return
      setAba(a)
      setNovas((p) => (p[a] ? { ...p, [a]: false } : p))
    }
    window.addEventListener('hashchange', ouvir)
    return () => window.removeEventListener('hashchange', ouvir)
  }, [])

  useEffect(() => {
    if (exemplos[regime] !== undefined) return
    let ativo = true
    setErroExemplo(null)
    carregarExemplo(regime)
      .then((t) => {
        if (!ativo) return
        const lido = lerOperacao(t)
        if ('erro' in lido) {
          setErroExemplo(`Exemplo ilegível: ${lido.erro}`)
          return
        }
        const no = lido.no
        setExemplos((p) => ({ ...p, [regime]: no }))
        setArvores((p) => (p[regime] === undefined ? { ...p, [regime]: no } : p))
      })
      .catch((e: unknown) => {
        if (ativo) setErroExemplo(e instanceof FalhaApi ? e.message : 'Falha ao carregar o exemplo.')
      })
    return () => {
      ativo = false
    }
  }, [regime, exemplos])

  // Foco no resultado só com o painel visível; com outra aba ativa, a aba sinaliza a resposta.
  useEffect(() => {
    if (estado.tipo !== 'resultado' && estado.tipo !== 'erro') return
    if (podeFocar(abaAtual.current, 'simulacao')) titulo.current?.focus()
    else setNovas((p) => ({ ...p, simulacao: true }))
  }, [estado])

  useEffect(() => () => controle.current?.abort(), [])

  const aoMudarConsulta = useCallback((status: string, pendente: boolean) => {
    setConsulta((p) => (p.status === status && p.pendente === pendente ? p : { status, pendente }))
  }, [])
  const aoRespostaOculta = useCallback(() => setNovas((p) => ({ ...p, consulta: true })), [])

  function selecionar(a: Aba, focar: boolean) {
    setAba(a)
    setNovas((p) => (p[a] ? { ...p, [a]: false } : p))
    const hash = hashDaAba(a)
    if (window.location.hash !== hash) {
      // replaceState: não cria entrada de histórico nem dispara rolagem.
      const { pathname, search } = window.location
      window.history.replaceState(window.history.state, '', hash || pathname + search)
    }
    if (focar) abasRef.current[a]?.focus()
  }

  function teclaAba(ev: KeyboardEvent<HTMLButtonElement>) {
    const prox = abaVizinha(aba, ev.key)
    if (prox === null) return
    ev.preventDefault()
    selecionar(prox, true)
  }

  const arvore = arvores[regime]
  const exemplo = exemplos[regime]
  const rascunho = rascunhos[regime]
  const esquema = ESQUEMAS[regime]
  const prefixo = `f-${regime}`
  const carregando = estado.tipo === 'carregando'
  const invalidos = arvore ? pendencias(arvore) : []
  // JSON gerado da árvore; indisponível enquanto houver campo inválido.
  const jsonAtual = arvore && invalidos.length === 0 ? serializar(arvore, 2) : null
  const comRascunho = rascunho !== undefined

  const alterar: Alterar = (f) =>
    setArvores((p) => {
      const atual = p[regime]
      return atual === undefined ? p : { ...p, [regime]: f(atual) }
    })

  function trocarRegime(r: Regime) {
    controle.current?.abort()
    controle.current = null
    setRegime(r)
    setEstado({ tipo: 'vazio' })
    setErroJson(null)
    setTentou(false)
  }

  function descartarRascunho() {
    setRascunhos((p) => ({ ...p, [regime]: undefined }))
    setErroJson(null)
  }

  function restaurar() {
    if (exemplo === undefined) return
    setArvores((p) => ({ ...p, [regime]: exemplo }))
    descartarRascunho()
    setTentou(false)
    setGeracao((g) => g + 1)
  }

  function aplicarJson() {
    if (rascunho === undefined) return
    const lido = lerOperacao(rascunho)
    if ('erro' in lido) {
      setErroJson(lido.erro)
      editor.current?.focus()
      return
    }
    // Substitui a árvore inteira: o parser preserva todos os campos e o texto dos números.
    const no = lido.no
    setArvores((p) => ({ ...p, [regime]: no }))
    descartarRascunho()
    setGeracao((g) => g + 1)
  }

  function executar(ev: FormEvent) {
    ev.preventDefault()
    if (arvore === undefined || carregando || comRascunho) return
    setTentou(true)
    if (invalidos.length > 0) {
      focarCampo(idCampo(prefixo, invalidos[0].caminho))
      return
    }
    const texto = serializar(arvore, 2)
    controle.current?.abort()
    const c = new AbortController()
    controle.current = c
    const prazo = window.setTimeout(() => c.abort(), PRAZO_MS)
    const nome = REGIMES.find((r) => r.id === regime)?.nome ?? regime
    setEstado({ tipo: 'carregando', regime: nome })
    simular(regime, texto, c.signal)
      .then((envelope) => {
        if (controle.current === c) setEstado({ tipo: 'resultado', envelope })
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
    arvore === undefined && !erroExemplo
      ? 'Carregando exemplo…'
      : carregando
        ? 'Consultando o motor. Aguarde.'
        : estado.tipo === 'resultado'
          ? `Resultado recebido: ${estado.envelope.resumo.situacao}.`
          : estado.tipo === 'erro'
            ? 'Simulação não concluída.'
            : ''

  const pendente: Record<Aba, boolean> = { simulacao: carregando, consulta: consulta.pendente }

  return (
    <div className="pagina">
      <header className="topo">
        <p className="marca">Quokk</p>
        <h1>Apurador RTC</h1>
        <p className="subtitulo">Simulador local de operação e consulta de códigos.</p>
        <p className="aviso-fixo" role="note">
          Demonstração local com exemplos sintéticos, não produção. Não é apuração oficial, não emite nem transmite
          documentos. Não insira dados reais de clientes. Projeto independente, sem vínculo governamental.
        </p>
      </header>

      {/* Fora dos painéis: anúncios continuam valendo com qualquer aba ativa. */}
      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>
      <p className="sr-only" role="status" aria-live="polite">
        {consulta.status}
      </p>

      <main>
        <div className="abas" role="tablist" aria-label="Tarefas">
          {ABAS.map((a) => {
            const ativa = a === aba
            const indicador = indicadorAba({ ativa, pendente: pendente[a], nova: novas[a] })
            return (
              <button
                key={a}
                ref={(el) => {
                  abasRef.current[a] = el
                }}
                type="button"
                role="tab"
                id={`aba-${a}`}
                className="aba"
                aria-selected={ativa}
                aria-controls={`painel-${a}`}
                tabIndex={ativa ? 0 : -1}
                onClick={() => selecionar(a, false)}
                onKeyDown={teclaAba}
              >
                {ROTULOS_ABA[a]}
                {indicador && <span className="aba-indicador"> · {indicador}</span>}
              </button>
            )
          })}
        </div>

        {/* Os dois painéis ficam montados: trocar de aba não perde edição, resultado nem consulta. */}
        <div
          role="tabpanel"
          id="painel-simulacao"
          aria-labelledby="aba-simulacao"
          hidden={aba !== 'simulacao'}
          className="grade"
        >
          <section className="painel" aria-labelledby="t-entrada">
            <h2 id="t-entrada">Operação</h2>
            <form onSubmit={executar} noValidate>
              <fieldset className="regimes" disabled={carregando}>
                <legend>Regime</legend>
                {REGIMES.map((r) => (
                  <label key={r.id} className="opcao">
                    <input
                      type="radio"
                      name="regime"
                      value={r.id}
                      checked={regime === r.id}
                      onChange={() => trocarRegime(r.id)}
                    />
                    <span>
                      <span className="opcao-nome">{r.nome}</span>
                      <span className="opcao-detalhe">{r.detalhe}</span>
                    </span>
                  </label>
                ))}
              </fieldset>

              <p className="ajuda">
                Começa pelo exemplo sintético do regime. Campo vazio não é enviado. Decimais com vírgula ou ponto, sem
                separador de milhar. A interface só confere formato; regras fiscais ficam com o motor.
              </p>
              {erroExemplo && (
                <div className="faixa faixa-erro" role="alert">
                  <p className="faixa-titulo">Exemplo não carregado</p>
                  <p>{erroExemplo}</p>
                  <p>Confira se o adaptador local está no ar e recarregue a página.</p>
                </div>
              )}
              {arvore === undefined && !erroExemplo && <p className="vazio">Carregando exemplo…</p>}

              {arvore !== undefined && (
                <fieldset className="envoltorio" disabled={carregando || comRascunho}>
                  <legend className="sr-only">Campos da operação</legend>
                  {comRascunho && (
                    <p className="nota nota-erro">
                      Formulário bloqueado: há alterações no modo JSON avançado ainda não aplicadas.
                    </p>
                  )}
                  <Formulario
                    key={`${regime}-${geracao}`}
                    esquema={esquema}
                    raiz={arvore}
                    alterar={alterar}
                    prefixo={prefixo}
                  />
                </fieldset>
              )}

              {tentou && invalidos.length > 0 && (
                <p className="nota nota-erro" role="alert">
                  {invalidos.length === 1
                    ? '1 campo com valor inválido. Corrija o campo indicado; nada foi enviado.'
                    : `${invalidos.length} campos com valor inválido. Corrija os campos indicados; nada foi enviado.`}
                </p>
              )}

              <div className="acoes acoes-principais">
                <button
                  type="submit"
                  className="primario"
                  disabled={arvore === undefined || carregando || comRascunho}
                  aria-describedby={comRascunho ? 'aviso-rascunho' : undefined}
                >
                  {carregando ? 'Simulando…' : 'Executar simulação'}
                </button>
                <button
                  type="button"
                  onClick={restaurar}
                  disabled={exemplo === undefined || carregando || (arvore === exemplo && !comRascunho)}
                >
                  Restaurar exemplo
                </button>
              </div>
              {comRascunho && (
                <p id="aviso-rascunho" className="nota">
                  Aplique ou descarte o JSON avançado para executar.
                </p>
              )}

              {arvore !== undefined && (
                <details className="bloco avancado">
                  <summary>Modo JSON avançado</summary>
                  <p id="operacao-ajuda" className="ajuda">
                    Mostra o corpo que será enviado. Ao editar aqui, o formulário fica bloqueado até você aplicar ou
                    descartar. Aplicar substitui a operação inteira pelo JSON lido, sem perder campos e sem converter
                    números: eles seguem como texto exato, sem ponto flutuante. Contrato do motor <code>{regime}</code>.
                  </p>
                  {jsonAtual === null && !comRascunho ? (
                    <p className="nota nota-erro">Corrija os campos inválidos do formulário para ver o JSON.</p>
                  ) : (
                    <>
                      <label htmlFor="operacao" className="rotulo">
                        Operação em JSON
                      </label>
                      <textarea
                        id="operacao"
                        ref={editor}
                        value={rascunho ?? jsonAtual ?? ''}
                        onChange={(e) => {
                          const valor = e.target.value
                          setRascunhos((p) => ({ ...p, [regime]: valor }))
                          setErroJson(null)
                        }}
                        disabled={carregando}
                        aria-describedby={erroJson ? 'operacao-ajuda operacao-erro' : 'operacao-ajuda'}
                        aria-invalid={erroJson ? true : undefined}
                        spellCheck={false}
                        autoCapitalize="off"
                        autoCorrect="off"
                        autoComplete="off"
                        rows={18}
                      />
                      {erroJson && (
                        <p id="operacao-erro" className="nota nota-erro">
                          {erroJson}
                        </p>
                      )}
                      <div className="acoes">
                        <button type="button" onClick={aplicarJson} disabled={!comRascunho || carregando}>
                          Aplicar JSON ao formulário
                        </button>
                        <button type="button" onClick={descartarRascunho} disabled={!comRascunho || carregando}>
                          Descartar alterações do JSON
                        </button>
                      </div>
                    </>
                  )}
                </details>
              )}
            </form>
          </section>

          <Resultado ref={titulo} estado={estado} />
        </div>

        <div role="tabpanel" id="painel-consulta" aria-labelledby="aba-consulta" hidden={aba !== 'consulta'}>
          {/* Estado próprio: consultar não altera a operação nem o resultado da simulação. */}
          <Consulta ativa={aba === 'consulta'} aoMudar={aoMudarConsulta} aoRespostaOculta={aoRespostaOculta} />
        </div>
      </main>

      <footer className="rodape">
        <details className="versoes">
          <summary id="t-versoes">Versões dos motores</summary>
          <p className="ajuda">
            Pins declarados em <code>upstream/versions.lock</code>. Não verificados no motor em execução.
          </p>
          {erroVersoes && <p className="nota nota-erro">{erroVersoes}</p>}
          {!versoes && !erroVersoes && <p className="nota">Carregando versões…</p>}
          {versoes && (
            <dl className="meta">
              {versoes.map((v) => (
                <div key={v.regime}>
                  <dt>{v.nome}</dt>
                  <dd>
                    {v.componente} {v.versao}
                    {v.pre_release && ' (pré-release)'}
                    <br />
                    <code className="commit">{v.commit}</code>
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </details>
        <p>
          Apurador RTC por Quokk, Apache-2.0. Motores upstream sob licença MIT, avisos em{' '}
          <code>upstream/licenses/</code>.
        </p>
      </footer>
    </div>
  )
}
