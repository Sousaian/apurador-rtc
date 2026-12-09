import { forwardRef, type ReactNode } from 'react'
import { FalhaApi } from './api'
import { eRegistro, type Envelope, type Registro, type Situacao } from './tipos'
import { folhas, texto } from './valores'

export type Tom = 'ok' | 'aviso' | 'erro' | 'neutro'

// Rótulos para estados declarados pelo motor. Estado desconhecido aparece cru.
const ESTADOS: Record<string, { rotulo: string; tom: Tom }> = {
  CALCULADO: { rotulo: 'Calculado pelo motor', tom: 'ok' },
  CALCULO_SIMULADO: { rotulo: 'Cálculo simulado', tom: 'aviso' },
  INCONSISTENCIA_ENTRADA: { rotulo: 'Inconsistência de entrada', tom: 'erro' },
  NAO_CALCULADO: { rotulo: 'Não calculado', tom: 'erro' },
  FALHA_TECNICA: { rotulo: 'Falha técnica', tom: 'erro' },
}
const COM_CALCULO = new Set(['CALCULADO', 'CALCULO_SIMULADO'])

const SITUACOES: Record<Situacao, { titulo: string; tom: Tom }> = {
  calculado: { titulo: 'Todos os itens com estado CALCULADO', tom: 'neutro' },
  simulado: { titulo: 'Resultado simulado', tom: 'aviso' },
  parcial: { titulo: 'Resultado parcial: HTTP 200 não indica sucesso', tom: 'erro' },
  falha: { titulo: 'Nenhum item calculado', tom: 'erro' },
  sem_itens: { titulo: 'O motor não retornou itens', tom: 'neutro' },
  rejeitado: { titulo: 'O motor recusou a requisição', tom: 'erro' },
}

export function Tag({ tom, children }: { tom: Tom; children: ReactNode }) {
  return <span className={`tag tag-${tom}`}>{children}</span>
}

function explicar(env: Envelope): string {
  const r = env.resumo
  switch (r.situacao) {
    case 'calculado':
      return 'O motor declarou cálculo para todos os itens. Continua sendo simulação local com exemplo, não apuração oficial.'
    case 'simulado':
      return 'O motor marcou itens como CALCULO_SIMULADO ou enviou cabeçalho de aviso. Use apenas para conferência.'
    case 'parcial':
      return `${r.itens_com_problema} de ${r.itens} itens sem cálculo ou com erros. Os valores exibidos não representam a operação completa.`
    case 'falha':
      return `Nenhum dos ${r.itens} itens tem estado com cálculo sem erros.`
    case 'sem_itens':
      return 'A resposta não contém itens em "objetos". Nada foi calculado.'
    case 'rejeitado':
      return `Status HTTP ${env.upstream.status} do motor. Códigos e ponteiros upstream aparecem abaixo sem alteração.`
  }
}

export function TabelaValores({ dados, titulo }: { dados: unknown; titulo: string }) {
  const linhas = folhas(dados)
  return (
    <div className="tabela-rolagem" role="region" aria-label={titulo} tabIndex={0}>
      <table>
        <caption className="sr-only">{titulo}</caption>
        <thead>
          <tr>
            <th scope="col">Campo do motor</th>
            <th scope="col" className="num">
              Valor retornado
            </th>
          </tr>
        </thead>
        <tbody>
          {linhas.map(([campo, valor], i) => (
            <tr key={`${campo}-${i}`}>
              <th scope="row">
                <code>{campo}</code>
              </th>
              <td className="num">{valor}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ListaErros({ erros }: { erros: unknown[] }) {
  return (
    <ul className="erros">
      {erros.map((e, i) => {
        const reg: Registro = eRegistro(e) ? e : { valor: e }
        const { code, pointer, ...resto } = reg
        return (
          <li key={i}>
            {code !== undefined && <code className="codigo">{texto(code)}</code>}
            {pointer !== undefined && (
              <>
                {' '}
                em <code>{texto(pointer)}</code>
              </>
            )}
            {Object.keys(resto).length > 0 && (
              <dl className="campos-erro">
                {folhas(resto).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function Item({ item, posicao }: { item: unknown; posicao: number }) {
  const reg: Registro = eRegistro(item) ? item : {}
  const estado = typeof reg.estadoItem === 'string' ? reg.estadoItem : undefined
  const erros = Array.isArray(reg.erros) ? reg.erros : []
  const info = estado ? ESTADOS[estado] : undefined
  const comCalculo = estado !== undefined && COM_CALCULO.has(estado) && erros.length === 0
  const { nObj, estadoItem: _e, erros: _r, tribCalc, ...outros } = reg
  void _e
  void _r
  const numero = nObj !== undefined ? texto(nObj) : String(posicao)
  return (
    <article className={`item ${comCalculo ? '' : 'item-problema'}`} aria-labelledby={`item-${posicao}`}>
      <header className="item-topo">
        <h4 id={`item-${posicao}`}>Item {numero}</h4>
        <Tag tom={info?.tom ?? 'neutro'}>{info?.rotulo ?? 'Estado não reconhecido'}</Tag>
        <code className="estado-cru">{estado ?? 'sem estadoItem'}</code>
      </header>
      {erros.length > 0 && (
        <>
          <h5>Erros informados pelo motor</h5>
          <ListaErros erros={erros} />
        </>
      )}
      {tribCalc !== undefined ? (
        <>
          {!comCalculo && (
            <p className="nota nota-erro">
              Há valores, mas o item não está em estado com cálculo sem erros. Não use como resultado.
            </p>
          )}
          <TabelaValores dados={tribCalc} titulo={`tribCalc do item ${numero}`} />
        </>
      ) : (
        <p className="nota">Sem valores calculados para este item.</p>
      )}
      {Object.keys(outros).length > 0 && (
        <details>
          <summary>Outros campos do item</summary>
          <TabelaValores dados={outros} titulo={`Outros campos do item ${numero}`} />
        </details>
      )}
    </article>
  )
}

function ConteudoResultado({ env }: { env: Envelope }) {
  const s = SITUACOES[env.resumo.situacao] ?? { titulo: env.resumo.situacao, tom: 'neutro' as Tom }
  const resposta: Registro = eRegistro(env.resposta) ? env.resposta : {}
  const itens = Array.isArray(resposta.objetos) ? resposta.objetos : []
  const { objetos: _o, total, erros, ...outros } = resposta
  void _o
  const avisos = env.upstream.cabecalhos_aviso
  return (
    <>
      <div className={`faixa faixa-${s.tom}`}>
        <p className="faixa-titulo">{s.titulo}</p>
        <p>{explicar(env)}</p>
        <p className="faixa-fixa">{env.aviso}</p>
      </div>

      <dl className="meta">
        <div>
          <dt>Regime</dt>
          <dd>{env.nome}</dd>
        </div>
        <div>
          <dt>Itens por estado</dt>
          <dd>
            {Object.entries(env.resumo.por_estado).length === 0
              ? 'nenhum'
              : Object.entries(env.resumo.por_estado).map(([k, n]) => (
                  <span key={k} className="contagem">
                    <code>{k}</code> {n}
                  </span>
                ))}
          </dd>
        </div>
      </dl>

      <section aria-labelledby="t-avisos" className={avisos.length > 0 ? 'bloco faixa faixa-aviso' : 'bloco'}>
        <h3 id="t-avisos">Cabeçalhos de aviso do motor</h3>
        {avisos.length > 0 ? (
          <ul className="avisos">
            {avisos.map((a, i) => (
              <li key={i}>
                <code>{a.nome}</code>: {a.valor}
              </li>
            ))}
          </ul>
        ) : (
          <p className="nota">Nenhum cabeçalho de aviso recebido. Isso não torna o resultado oficial.</p>
        )}
      </section>

      {Array.isArray(erros) && erros.length > 0 && (
        <section aria-labelledby="t-erros" className="bloco">
          <h3 id="t-erros">Erros da requisição</h3>
          <ListaErros erros={erros} />
        </section>
      )}

      {itens.length > 0 && (
        <section aria-labelledby="t-itens" className="bloco">
          <h3 id="t-itens">Itens ({itens.length})</h3>
          {itens.map((item, i) => (
            <Item key={i} item={item} posicao={i + 1} />
          ))}
        </section>
      )}

      {total !== undefined && (
        <section aria-labelledby="t-total" className="bloco">
          <h3 id="t-total">Totais informados pelo motor</h3>
          {env.resumo.situacao !== 'calculado' && (
            <p className="nota nota-erro">
              Há itens sem cálculo, com erros ou simulados. Os totais são exatamente os do motor; não os trate como total
              definitivo da operação.
            </p>
          )}
          <TabelaValores dados={total} titulo="Totais informados pelo motor" />
        </section>
      )}

      {Object.keys(outros).length > 0 && (
        <section aria-labelledby="t-outros" className="bloco">
          <h3 id="t-outros">Outros campos da resposta</h3>
          <TabelaValores dados={outros} titulo="Outros campos da resposta" />
        </section>
      )}

      <details className="bloco tecnico">
        <summary>Detalhes técnicos: motor, rota e JSON</summary>
        <dl className="meta">
          <div>
            <dt>Motor</dt>
            <dd>
              {env.motor.componente} {env.motor.versao}
              {env.motor.pre_release && ' (pré-release)'}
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

export type EstadoResultado =
  | { tipo: 'vazio' }
  | { tipo: 'carregando'; regime: string }
  | { tipo: 'erro'; erro: FalhaApi }
  | { tipo: 'resultado'; envelope: Envelope }

export const Resultado = forwardRef<HTMLHeadingElement, { estado: EstadoResultado }>(function Resultado(
  { estado },
  ref,
) {
  return (
    <section className="painel" aria-labelledby="t-resultado" aria-busy={estado.tipo === 'carregando'}>
      <h2 id="t-resultado" ref={ref} tabIndex={-1}>
        Resultado
      </h2>
      {estado.tipo === 'vazio' && (
        <p className="vazio">
          Nenhuma simulação executada nesta sessão. Escolha o regime, revise a operação e use “Executar simulação”.
          Nada é salvo.
        </p>
      )}
      {estado.tipo === 'carregando' && <p className="vazio">Consultando o motor {estado.regime}…</p>}
      {estado.tipo === 'erro' && (
        <div className="faixa faixa-erro" role="alert">
          <p className="faixa-titulo">Simulação não concluída</p>
          <p>{estado.erro.message}</p>
          <p>Nenhum resultado foi recebido. Revise a operação e execute de novo.</p>
          <p className="faixa-fixa">
            Código: <code>{estado.erro.codigo}</code>
            {estado.erro.status !== undefined && ` · HTTP ${estado.erro.status}`}
          </p>
        </div>
      )}
      {estado.tipo === 'resultado' && <ConteudoResultado env={estado.envelope} />}
    </section>
  )
})
