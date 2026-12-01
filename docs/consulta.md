# Consulta de códigos — NCM, NBS e cClassTrib (CBS/IBS)

Incremento local sobre o [simulador](simulador.md). Consulta **pontual** de um código
numa data, nos dados abertos do motor Regular 1.7.2 em execução local (perfil offline).
Demonstração local, não produção. Não é recomendação, enquadramento nem regra fiscal;
nada é aplicado à operação do simulador.

Fora do escopo, de propósito: alíquotas, autocomplete/catálogo completo (`/ncm/vigentes`,
`/nbs/lista`), listagens por CST, Imposto Seletivo, CSV, login, histórico, storage,
recomendação ou qualquer regra tributária local.

## Contrato upstream conferido

Fonte: `DadosAbertosController` do Regular 1.7.2 (commit pinado em `upstream/versions.lock`),
`@RequestMapping("calculadora/dados-abertos")`, `produces = application/json`.

| Tipo no adaptador | Método Java | Rota upstream (fixa no código) |
|---|---|---|
| `ncm` | `consultarNcm(@RequestParam String ncm, @RequestParam LocalDate data)` | `GET /api/calculadora/dados-abertos/ncm?ncm=…&data=…` |
| `nbs` | `consultarNbs(@RequestParam String nbs, @RequestParam LocalDate data)` | `GET /api/calculadora/dados-abertos/nbs?nbs=…&data=…` |
| `cclasstrib-cbs-ibs` | `consultarClassificacaoTributariaCbsIbsPorCodigo(@PathVariable String cClassTrib, @RequestParam LocalDate data)` | `GET /api/calculadora/dados-abertos/classificacoes-tributarias/cbs-ibs/class-trib/{cClassTrib}?data=…` |

O perfil offline configura `server.servlet.context-path: /api`. No motor Regular real,
as três rotas retornaram JSON para os exemplos; códigos inexistentes de NCM e cClassTrib
retornaram HTTP 404 upstream. O exemplo de NCM retornou `x-warning-dados-simulados`.
A interface exibe os campos da resposta sem inferir regras fiscais nem aplicar o código
ao simulador. A validação não cobre todo o catálogo nem todas as datas.

Para alinhar: o E2E imprime, por consulta, status, content-type, nomes dos cabeçalhos de
aviso e a **forma** do retorno (nomes de campos e tipos JSON, sem valores). Com isso, ou
com uma fixture real sanitizada, dá para trocar a tabela genérica por rótulos.

## Adaptador

`GET /api/consultas/{tipo}?codigo=…&data=…` (`app/apurador/main.py`, `app/apurador/consulta.py`).

- `tipo` só pode ser um dos três acima; qualquer outro → 404 `APURADOR-CONSULTA_DESCONHECIDA`.
  Outros métodos → 405. O navegador nunca escolhe URL, host, rota ou nome de parâmetro upstream.
- `codigo`: texto exato, sem trim, sem normalizar, zeros à esquerda intactos (`000001`).
  Formato de transporte, **não** fiscal: NCM/NBS → dígitos, podendo ter pontos, começando por
  dígito; cClassTrib (vai no caminho) → só dígitos, nunca segmento `.`/`..`. Até 20 caracteres.
  Tamanho fiscal correto, existência e vigência ficam com o motor.
- `data`: obrigatória, `AAAA-MM-DD` com dígitos ASCII, data de calendário válida. Sem default,
  sem "hoje", sem vigência presumida.
- Parâmetro ausente → 422 `APURADOR-CODIGO_AUSENTE`/`APURADOR-DATA_AUSENTE`; formato → 422
  `APURADOR-CODIGO_INVALIDO`/`APURADOR-DATA_INVALIDA`; repetido → 400 `APURADOR-PARAMETRO_REPETIDO`.
  Mensagens não ecoam o valor recebido. Nada chega ao motor nesses casos.
- O servidor decodifica, valida e **recodifica** (`urlencode`/`quote`) antes de montar
  `APURADOR_REGULAR_URL` + rota fixa.
- Transporte reutiliza `upstream.py` (novo `obter`, GET sem corpo): sem proxy de ambiente, sem
  redirecionamento, prazo `APURADOR_TIMEOUT_S`, limite `APURADOR_MAX_RESPOSTA`, erros sanitizados
  (`APURADOR-MOTOR_INDISPONIVEL` 502, `APURADOR-TEMPO_ESGOTADO` 504,
  `APURADOR-REDIRECIONAMENTO_RECUSADO` 502, `APURADOR-RESPOSTA_EXCEDE_LIMITE` 502,
  `APURADOR-RESPOSTA_INVALIDA` 502 para 2xx com corpo não JSON). `no-store`, CSP, TrustedHost
  e ausência de log/armazenamento seguem iguais ao simulador.

Quando o motor responde, o adaptador devolve HTTP 200 com envelope (mesmo padrão de `simular`):

```json
{"tipo": "cclasstrib-cbs-ibs", "nome": "cClassTrib (CBS/IBS)", "codigo": "000001", "data": "2027-03-10",
 "aviso": "Consulta informativa …", "motor": {"componente": "calculadora-rtc-regime-regular", "versao": "1.7.2",
 "commit": "…", "pre_release": false, "origem_versao": "pin declarado …; não verificado no motor em execução"},
 "upstream": {"status": 200, "rota": "/api/calculadora/dados-abertos/…/class-trib/{cClassTrib}",
 "content_type": "application/json", "cabecalhos_aviso": []},
 "situacao": "encontrado", "resposta": {"…": "DTO do motor, sem interpretação"}}
```

`situacao` só descreve o HTTP/corpo upstream: `encontrado` (2xx com JSON não vazio),
`sem_dados` (2xx sem corpo, `null`, `{}` ou `[]`), `nao_encontrado` (404), `recusado`
(outro 4xx), `falha_motor` (5xx). `resposta` usa o mesmo transporte decimal do simulador
(números não inteiros como string com o texto exato do motor); `null` se não houver JSON.

## Interface

Seção “Consulta de códigos” abaixo do simulador (atalho no topo), com estado próprio:
não lê nem altera a operação, o resultado da simulação ou o modo JSON.

- Tipo de código (rádio), código e data de referência (texto, `AAAA-MM-DD`, sem valor inicial).
- Validação só de formato, espelhando o adaptador (`web/src/consulta.js`); espaços nas pontas
  são ignorados, o miolo nunca é alterado. Erro no campo com `aria-invalid`/`aria-describedby`,
  foco no primeiro inválido, nada é enviado.
- Estados: vazio, carregando (com “Cancelar consulta”, prazo de 60 s no navegador), erro do
  adaptador com código `APURADOR-*`, e retorno com faixa por `situacao`.
- Retorno: código e data consultados, origem (componente, versão e commit pinados, com
  “não verificado no motor em execução”), rota upstream e HTTP, cabeçalhos de aviso, tabela
  campo → valor exatamente como recebidos e JSON completo. Texto fixo: nada foi aplicado à operação.
- Nenhum botão aplica o código à operação. Para usar, o usuário digita no formulário.

## Testes

```bash
python -B -m unittest tests.test_consulta -v      # stdlib: formato, data, rotas, situação
.local/venv/bin/python -B -m unittest discover -s tests -v   # inclui consultas em tests/test_api.py
(cd web && npm test)        # inclui test/consulta.test.mjs
(cd web && npm run typecheck && npm run build)
python -B scripts/e2e_app.py http://127.0.0.1:8000   # com F0 + app no ar (docs/simulador.md)
```

- `tests/test_consulta.py`: códigos com zero à esquerda e pontos preservados; recusa de espaço,
  barra, `..`, dígitos não ASCII, excesso de tamanho; datas inexistentes ou fora de `AAAA-MM-DD`;
  parâmetros repetidos; rotas exatas do contrato; tipos restritos ao escopo.
- `tests/test_api.py` (motor falso em loopback): rota/query upstream exatas e método GET sem
  corpo; envelope com origem e versão; decimais como texto; percent-encoding recodificado;
  entradas inválidas não chegam ao motor nem são ecoadas; tipos fora do escopo → 404, POST → 405;
  404 upstream → `nao_encontrado`; 2xx vazio → `sem_dados`; 4xx/5xx sem vazar HTML;
  redirecionamento, limite, prazo e motor indisponível sanitizados.
- `scripts/e2e_app.py` (motores reais): NCM `22030000`, NBS `122011200` e cClassTrib `000001`
  (zero à esquerda) em `2027-03-10`, todos do exemplo F0 do Regular (dados de teste, não
  default). Exige `encontrado`, código/data preservados e versão 1.7.2; recusa de formato e de
  tipo; códigos sintéticos inexistentes exigem envelope controlado e registram a situação real.
  Bundle precisa conter os marcadores da seção de consulta.

Sem FastAPI instalado, os testes de API aparecem como `skipped` (`PENDENTE`), não aprovados.
Testes do motor falso **não** comprovam o contrato real: isso é o E2E.

## Verificação manual no navegador

- Tab: atalho do topo → seção; tipo, código, data, Consultar; foco vai a “Retorno da consulta”.
- cClassTrib `000001`, data `2027-03-10`: retorno mostra `000001` (não `1`), origem Regular 1.7.2
  com commit, tabela de campos. Operação e resultado da simulação inalterados.
- Data `10/03/2027` ou vazia: erro no campo, nada enviado (DevTools → Rede sem requisição).
- Código inexistente: faixa da situação recebida, sem detalhes internos.
- Motores parados: `APURADOR-MOTOR_INDISPONIVEL`.
- 360 px: uma coluna, sem rolagem horizontal da página. DevTools → Rede: nada fora do origin.
