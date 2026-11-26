import { useEffect, useRef, useState, type FormEvent } from 'react'
import { FalhaApi, carregarExemplo, carregarVersoes, simular } from './api'
import { Resultado, type EstadoResultado } from './Resultado'
import type { Regime, VersaoMotor } from './tipos'

const REGIMES: { id: Regime; nome: string; detalhe: string }[] = [
  { id: 'regular', nome: 'Regime regular', detalhe: 'IBS, CBS e IS por item. Motor calculadora-rtc-regime-regular.' },
  { id: 'simples', nome: 'Simples Nacional', detalhe: 'Rota não assistida. Motor calculadora-rtc-simples-nacional.' },
]
const PRAZO_MS = 90_000

function validarSintaxe(texto: string): string | null {
  if (texto.trim() === '') return 'A operação está vazia. Use "Restaurar exemplo".'
  try {
    // Somente verificação de sintaxe; o texto original é enviado sem reserializar.
    const v: unknown = JSON.parse(texto)
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return 'A operação deve ser um objeto JSON.'
    return null
  } catch (e) {
    return `JSON inválido: ${e instanceof Error ? e.message : 'erro de sintaxe'}.`
  }
}

export default function App() {
  const [regime, setRegime] = useState<Regime>('regular')
  const [exemplos, setExemplos] = useState<Partial<Record<Regime, string>>>({})
  const [textos, setTextos] = useState<Partial<Record<Regime, string>>>({})
  const [erroExemplo, setErroExemplo] = useState<string | null>(null)
  const [versoes, setVersoes] = useState<VersaoMotor[] | null>(null)
  const [erroVersoes, setErroVersoes] = useState<string | null>(null)
  const [estado, setEstado] = useState<EstadoResultado>({ tipo: 'vazio' })
  const [erroSintaxe, setErroSintaxe] = useState<string | null>(null)
  const controle = useRef<AbortController | null>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const titulo = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    carregarVersoes()
      .then(setVersoes)
      .catch((e: unknown) => setErroVersoes(e instanceof FalhaApi ? e.message : 'Falha ao carregar versões.'))
  }, [])

  useEffect(() => {
    if (exemplos[regime] !== undefined) return
    let ativo = true
    setErroExemplo(null)
    carregarExemplo(regime)
      .then((t) => {
        if (!ativo) return
        setExemplos((p) => ({ ...p, [regime]: t }))
        setTextos((p) => (p[regime] === undefined ? { ...p, [regime]: t } : p))
      })
      .catch((e: unknown) => {
        if (ativo) setErroExemplo(e instanceof FalhaApi ? e.message : 'Falha ao carregar o exemplo.')
      })
    return () => {
      ativo = false
    }
  }, [regime, exemplos])

  useEffect(() => {
    if (estado.tipo === 'resultado' || estado.tipo === 'erro') titulo.current?.focus()
  }, [estado])

  useEffect(() => () => controle.current?.abort(), [])

  const texto = textos[regime]
  const carregando = estado.tipo === 'carregando'

  function trocarRegime(r: Regime) {
    controle.current?.abort()
    controle.current = null
    setRegime(r)
    setEstado({ tipo: 'vazio' })
    setErroSintaxe(null)
  }

  function restaurar() {
    const exemplo = exemplos[regime]
    if (exemplo === undefined) return
    setTextos((p) => ({ ...p, [regime]: exemplo }))
    setErroSintaxe(null)
    editor.current?.focus()
  }

  function executar(ev: FormEvent) {
    ev.preventDefault()
    if (texto === undefined || carregando) return
    const problema = validarSintaxe(texto)
    setErroSintaxe(problema)
    if (problema) {
      editor.current?.focus()
      return
    }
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
    texto === undefined && !erroExemplo
      ? 'Carregando exemplo…'
      : carregando
        ? 'Consultando o motor. Aguarde.'
        : estado.tipo === 'resultado'
          ? `Resultado recebido: ${estado.envelope.resumo.situacao}.`
          : estado.tipo === 'erro'
            ? 'Simulação não concluída.'
            : ''

  return (
    <div className="pagina">
      <header className="topo">
        <p className="marca">Quokk · Apurador RTC</p>
        <h1>Simulador local de operação</h1>
        <p className="aviso-fixo" role="note">
          Demonstração local com exemplos sintéticos, não produção. Não é apuração oficial, não emite nem transmite
          documentos. Não insira dados reais de clientes. Projeto independente, sem vínculo governamental.
        </p>
      </header>

      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>

      <main className="grade">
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

            <label htmlFor="operacao" className="rotulo">
              Operação em JSON (contrato do motor {regime})
            </label>
            <p id="operacao-ajuda" className="ajuda">
              Exemplo sintético das fixtures F0. O texto é enviado sem alteração; valores decimais não são convertidos no
              navegador.
            </p>
            {erroExemplo && (
              <p className="nota nota-erro" role="alert">
                {erroExemplo}
              </p>
            )}
            <textarea
              id="operacao"
              ref={editor}
              value={texto ?? ''}
              onChange={(e) => {
                const valor = e.target.value
                setTextos((p) => ({ ...p, [regime]: valor }))
              }}
              disabled={texto === undefined}
              aria-describedby={erroSintaxe ? 'operacao-ajuda operacao-erro' : 'operacao-ajuda'}
              aria-invalid={erroSintaxe ? true : undefined}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              autoComplete="off"
              rows={22}
            />
            {erroSintaxe && (
              <p id="operacao-erro" className="nota nota-erro">
                {erroSintaxe}
              </p>
            )}
            <div className="acoes">
              <button type="submit" className="primario" disabled={texto === undefined || carregando}>
                {carregando ? 'Simulando…' : 'Executar simulação'}
              </button>
              <button
                type="button"
                onClick={restaurar}
                disabled={exemplos[regime] === undefined || carregando || texto === exemplos[regime]}
              >
                Restaurar exemplo
              </button>
            </div>
          </form>

          <section aria-labelledby="t-versoes" className="bloco versoes">
            <h3 id="t-versoes">Versões dos motores</h3>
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
          </section>
        </section>

        <Resultado ref={titulo} estado={estado} />
      </main>

      <footer className="rodape">
        Apurador RTC por Quokk, Apache-2.0. Motores upstream sob licença MIT, avisos em{' '}
        <code>upstream/licenses/</code>.
      </footer>
    </div>
  )
}
