import { useEffect, useRef, useState } from 'react'
import {
  adicionarItem,
  chavesExtras,
  definir,
  interpretarEntrada,
  obter,
  removerItem,
  textoDoNo,
  tipoJson,
  type Caminho,
  type No,
  type TipoJson,
} from './arvore'
import { chaves, type Def, type DefCampo, type DefGrupo, type Esquema } from './esquema'

export type Alterar = (f: (raiz: No) => No) => void

interface Contexto {
  raiz: No
  alterar: Alterar
  prefixo: string
}

export function idCampo(prefixo: string, caminho: Caminho): string {
  return `${prefixo}-${caminho.join('.')}`
}

const NOME_TIPO = { number: 'número JSON', string: 'texto JSON', boolean: 'booleano JSON' } as const

function Extras({ chaves: lista, onde }: { chaves: string[]; onde: string }) {
  if (lista.length === 0) return null
  return (
    <p className="nota preservados">
      Preservado{lista.length > 1 ? 's' : ''} sem edição {onde}:{' '}
      {lista.map((k, i) => (
        <span key={k}>
          {i > 0 && ', '}
          <code>{k}</code>
        </span>
      ))}
      . Enviado{lista.length > 1 ? 's' : ''} sem alteração; edite no modo JSON avançado.
    </p>
  )
}

function CampoSimples({ def, caminho, ctx }: { def: DefCampo; caminho: Caminho; ctx: Contexto }) {
  const no = obter(ctx.raiz, caminho)
  const id = idCampo(ctx.prefixo, caminho)
  const rotulo = (
    <>
      {def.rotulo} <code className="chave">{def.chave}</code>
    </>
  )
  const tipoNo = no ? tipoJson(no) : def.json
  if (tipoNo === null) {
    return (
      <div className="campo">
        <span className="rotulo-campo">{rotulo}</span>
        <p className="nota">
          Valor {no?.t === 'null' ? 'null' : 'composto'} preservado sem alteração; edite no modo JSON avançado.
        </p>
      </div>
    )
  }
  // Valor existente mantém o próprio tipo JSON; o do exemplo vale só para campo ausente.
  const tipo: TipoJson = tipoNo
  const decimal = tipo === 'string' && def.decimal === true
  const erro = no?.t === 'pendente' ? no.erro : null
  const enviado =
    no && (no.t === 'num' || no.t === 'str') && no.entrada !== undefined ? (no.t === 'num' ? no.raw : no.v) : null
  const idAjuda = `${id}-ajuda`
  const idErro = `${id}-erro`
  const partesAjuda = [
    NOME_TIPO[tipo],
    tipo === 'number' || decimal ? 'decimal com vírgula ou ponto' : null,
    def.ajuda ?? null,
    no === undefined ? 'Ausente: não enviado.' : null,
  ].filter(Boolean)

  function mudar(texto: string) {
    const novo = interpretarEntrada(texto, tipo, decimal)
    ctx.alterar((r) => definir(r, caminho, novo))
  }

  const comum = {
    id,
    'aria-describedby': erro ? `${idAjuda} ${idErro}` : idAjuda,
    'aria-invalid': erro ? true : undefined,
  }

  return (
    <div className="campo">
      <label htmlFor={id} className="rotulo-campo">
        {rotulo}
      </label>
      {tipo === 'boolean' ? (
        <select {...comum} value={textoDoNo(no)} onChange={(e) => mudar(e.target.value)}>
          <option value="">(ausente, não enviado)</option>
          <option value="true">true</option>
          <option value="false">false</option>
        </select>
      ) : (
        <input
          {...comum}
          type="text"
          inputMode={tipo === 'number' || decimal ? 'decimal' : undefined}
          value={textoDoNo(no)}
          onChange={(e) => mudar(e.target.value)}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
      )}
      <p id={idAjuda} className="ajuda-campo">
        {partesAjuda.join('. ')}
        {enviado !== null && (
          <>
            {' '}
            Enviado como <code>{enviado}</code>.
          </>
        )}
      </p>
      {erro && (
        <p id={idErro} className="erro-campo">
          {erro}
        </p>
      )}
    </div>
  )
}

function Grupo({ def, caminho, ctx }: { def: DefGrupo; caminho: Caminho; ctx: Contexto }) {
  const no = obter(ctx.raiz, caminho)
  // Estado inicial só na montagem: o grupo não fecha sozinho com foco dentro.
  const [aberto] = useState(no !== undefined)
  const titulo = (
    <>
      {def.rotulo} <code className="chave">{def.chave}</code>
    </>
  )
  if (no !== undefined && no.t !== 'obj') {
    return (
      <div className="grupo">
        <p className="nota">
          {titulo}: valor que não é objeto, preservado sem alteração; edite no modo JSON avançado.
        </p>
      </div>
    )
  }
  return (
    <details className="grupo" open={aberto}>
      <summary>
        {titulo}
        {no === undefined && <span className="estado-grupo"> · ausente</span>}
      </summary>
      <fieldset>
        <legend className="sr-only">
          {def.rotulo} ({def.chave})
        </legend>
        {no === undefined && <p className="nota">Grupo ausente. Preencher um campo cria o grupo no corpo.</p>}
        <Campos defs={def.campos} base={caminho} ctx={ctx} />
        <Extras chaves={chavesExtras(no, chaves(def.campos))} onde={`em ${def.chave}`} />
      </fieldset>
    </details>
  )
}

function Campos({ defs, base, ctx }: { defs: Def[]; base: Caminho; ctx: Contexto }) {
  return (
    <div className="campos">
      {defs.map((d) =>
        d.tipo === 'campo' ? (
          <CampoSimples key={d.chave} def={d} caminho={[...base, d.chave]} ctx={ctx} />
        ) : (
          <Grupo key={d.chave} def={d} caminho={[...base, d.chave]} ctx={ctx} />
        ),
      )}
    </div>
  )
}

interface Props {
  esquema: Esquema
  raiz: No
  alterar: Alterar
  prefixo: string
}

export function Formulario({ esquema, raiz, alterar, prefixo }: Props) {
  const ctx: Contexto = { raiz, alterar, prefixo }
  const chaveItens = esquema.chaveItens
  const lista = obter(raiz, [chaveItens])
  const itens = lista?.t === 'arr' ? lista.itens : null
  const total = itens?.length ?? 0
  const conhecidasRaiz = [...esquema.secoes.flatMap((s) => chaves(s.campos)), chaveItens]
  const tituloItens = useRef<HTMLHeadingElement>(null)
  const [foco, setFoco] = useState<string | null>(null)
  // Após remover, as chaves dos itens mudam para que nenhum item herde o estado
  // visual (grupos abertos) do vizinho que ocupava a mesma posição.
  const [geracao, setGeracao] = useState(0)

  useEffect(() => {
    if (foco === null) return
    const alvo = foco === 'itens' ? tituloItens.current : document.getElementById(foco)
    alvo?.focus()
    setFoco(null)
  }, [foco])

  function adicionar() {
    const n = total
    alterar((r) => adicionarItem(r, chaveItens))
    const primeiro = esquema.item.find((d) => d.tipo === 'campo')
    setFoco(primeiro ? idCampo(prefixo, [chaveItens, n, primeiro.chave]) : 'itens')
  }

  function remover(i: number) {
    alterar((r) => removerItem(r, chaveItens, i))
    setGeracao((g) => g + 1)
    setFoco('itens')
  }

  return (
    <div className="formulario">
      <Extras chaves={chavesExtras(raiz, conhecidasRaiz)} onde="na operação" />
      {esquema.secoes.map((s) => (
        <fieldset key={s.titulo} className="secao">
          <legend>{s.titulo}</legend>
          <Campos defs={s.campos} base={[]} ctx={ctx} />
        </fieldset>
      ))}

      <section className="secao-itens" aria-labelledby={`${prefixo}-t-itens`}>
        <h3 id={`${prefixo}-t-itens`} ref={tituloItens} tabIndex={-1}>
          Itens ({total}) <code className="chave">{chaveItens}</code>
        </h3>
        {lista === undefined && <p className="nota">A operação não tem a lista de itens.</p>}
        {lista !== undefined && itens === null && (
          <p className="nota nota-erro">
            <code>{chaveItens}</code> não é uma lista; preservado sem alteração. Edite no modo JSON avançado.
          </p>
        )}
        {itens?.map((item, i) => {
          const numero = item.t === 'obj' ? obter(item, ['numero']) : undefined
          const rotuloNumero = numero && (numero.t === 'num' || numero.t === 'str') ? textoDoNo(numero) : null
          return (
            <fieldset key={`${geracao}-${i}`} className="item-form">
              <legend>
                Item {i + 1}
                {rotuloNumero !== null && <span className="estado-grupo"> · numero {rotuloNumero}</span>}
              </legend>
              <div className="item-acoes">
                <button
                  type="button"
                  className="discreto"
                  onClick={() => remover(i)}
                  disabled={total <= 1}
                  aria-label={`Remover item ${i + 1}`}
                >
                  Remover item
                </button>
              </div>
              {item.t === 'obj' ? (
                <>
                  {item.campos.length === 0 && (
                    <p className="nota">Item novo, sem valores. Nada é preenchido automaticamente.</p>
                  )}
                  <Campos defs={esquema.item} base={[chaveItens, i]} ctx={ctx} />
                  <Extras chaves={chavesExtras(item, chaves(esquema.item))} onde="neste item" />
                </>
              ) : (
                <p className="nota">Item que não é objeto, preservado sem alteração; edite no modo JSON avançado.</p>
              )}
            </fieldset>
          )
        })}
        {itens !== null || lista === undefined ? (
          <div className="acoes">
            <button type="button" onClick={adicionar}>
              Adicionar item
            </button>
          </div>
        ) : null}
        {itens !== null && total <= 1 && (
          <p className="nota">A operação mantém pelo menos um item; remoção desativada.</p>
        )}
      </section>
    </div>
  )
}
