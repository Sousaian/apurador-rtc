# Simulador local — primeiro corte de ponta a ponta

Demonstração local, **não produção**. Exemplos sintéticos das fixtures F0.
Não é apuração oficial nem homologação fiscal. Não emite nem transmite documentos.
Sem autenticação, banco, histórico, UI de XML/DANFSe, deploy ou publicação.
Não usar dados reais de clientes.

## O que existe

| Parte | Arquivo | Papel |
|---|---|---|
| UI | `web/` (React 18 + Vite 5, TS) | Regime, formulário por regime a partir do exemplo (JSON avançado secundário), restauração do exemplo, execução, estados vazio/carregando/erro, resultado por item, avisos e versões |
| Núcleo do formulário | `web/src/arvore.js` (+ `.d.ts`), `web/src/esquema.ts` | Parser/serializador JSON sem perdas; campos exibidos por regime |
| Testes da UI | `web/test/arvore.test.mjs` | `node --test`, sem dependências: round-trip das fixtures, centavos, opcionais |
| Adaptador | `app/apurador/` (FastAPI) | Mapeamento fixo regime → motor/rota, limites, prazos, erros sanitizados, envelope com resumo |
| Testes de API | `tests/test_api.py`, `tests/test_resultado.py` | Motor falso em loopback; não substituem os motores reais |
| E2E | `scripts/e2e_app.py` | UI servida + API + motores reais do F0, reaproveitando os validadores do smoke |
| Execução | `deploy/compose.app.yaml`, `deploy/Dockerfile.app` | Sobreposição ao F0; somente o app publica, em `127.0.0.1:8000` |
| Consulta de códigos | `web/src/Consulta.tsx`, `web/src/consulta.js`, `app/apurador/consulta.py` | NCM, NBS e cClassTrib (CBS/IBS) por código e data no Regular; ver [consulta.md](consulta.md) |

F0 não foi alterado em comportamento: `compose.f0.yaml`, smoke, fixtures e Dockerfiles
originais seguem iguais; `.dockerignore` só ganhou entradas para o app.

## Contrato do adaptador

Rotas fixas no código (`app/apurador/main.py`), conferidas em `scripts/f0_smoke.py`:

| Regime | Destino |
|---|---|
| `regular` | `APURADOR_REGULAR_URL` + `/api/calculadora/observabilidade/regime-geral` |
| `simples` | `APURADOR_SIMPLES_URL` + `/api/calculadora/observabilidade/simples-nacional/nao-assistido` |

- `GET /api/exemplos/{regime}` → bytes exatos de `tests/fixtures/{regime}.json`.
- `GET /api/versoes` → pins de `upstream/versions.lock`, rotulados
  “não verificado no motor em execução”. O F0 proíbe `/versao/status`; não há verificação ao vivo.
- `POST /api/simular/{regime}` → corpo `application/json` repassado **byte a byte** ao motor.
  Resposta: envelope `{regime, nome, aviso, motor, upstream, resumo, resposta}`.
- `GET /api/consultas/{tipo}?codigo=&data=` → consulta pontual no Regular, tipos e rotas fixos;
  contrato, validação e limites em [consulta.md](consulta.md).

Valores: a resposta upstream é lida com `Decimal`; números não inteiros seguem como
**string com o texto exato do motor** (`"1000.00"`, `"56.76"`). Inteiros na faixa exata do
JavaScript (ex.: `nObj`, `tpRBSN`) seguem como número; acima disso, string. O navegador
não usa `JSON.parse`/`stringify`, `Number` nem `parseFloat` na operação e não faz
aritmética com valores (ver “Formulário da operação”).

## Formulário da operação

Entrada principal: formulário com campos por regime, carregado do exemplo da fixture.
O JSON fica em “Modo JSON avançado” (secundário).

| Regime | Seções | Itens |
|---|---|---|
| `regular` | Identificação (`id`, `versao`); Fato gerador e local (`dhFatoGerador`, `uf`, `municipio`) | `numero`, `ncm`, `nbs`, `cst`, `cClassTrib`, `baseCalculo`, `quantidade`, `unidade`; grupos `aliquotasNominais` (`cbs`, `ibsEstadual`, `ibsMunicipal`, `impostoSeletivo.adValorem`) e `impostoSeletivo` (`cst`, `cClassTrib`, `baseCalculo`, `quantidade`, `unidade`, `impostoInformado`) |
| `simples` | Identificação; Documento e enquadramento (`data`, `tpDoc`, `CRT`, `aliquotasEfetivas.fatorR`, `.impedimentoSublimite`, `.anexoI.pCBSSN`, `.anexoI.pIBSSN`) | `numero`, `cAtivSN`, `cClassTrib`, `baseCalculo`, `valorImpostoSeletivo` |

Origem: somente chaves e tipos JSON presentes em `tests/fixtures/*.json`
(`web/src/esquema.ts`). Não há listas de opções, defaults, alíquotas ou datas
próprias. Rótulos em português acompanham sempre o nome exato do campo.

Como funciona, sem perdas:

- O exemplo é lido por `web/src/arvore.js`: cada número guarda o **texto original**
  (`100.00`, `10.0`), strings seguem strings (`"1000.00"`, `"000001"`), a ordem das
  chaves é mantida. O corpo enviado é a serialização dessa árvore (indentada); sem
  edição, tem exatamente os mesmos tokens da fixture (coberto por teste). O adaptador
  continua repassando os bytes recebidos sem alteração.
- Tipo preservado: valor existente mantém o próprio tipo JSON (número continua número,
  string continua string); o tipo do exemplo só vale para campo ausente que passa a ser preenchido.
- Campos fora do esquema (em qualquer nível) **não são descartados**: aparecem listados
  como “preservados sem edição” e voltam ao corpo como estavam. Editáveis no modo JSON.
  Com chave duplicada, o formulário edita a última ocorrência e mantém as demais.
- Campo vazio = campo **omitido** do corpo. Preencher um campo ausente o acrescenta ao
  fim do objeto; preencher campo de grupo ausente (ex.: `impostoSeletivo` do item 1)
  cria o grupo; esvaziar o último campo de um grupo remove o grupo vazio.
- Booleanos: seleção `(ausente)` / `true` / `false`.

Vírgula/ponto e validação (somente formato, nunca regra fiscal):

- Campos número JSON e campos string decimal do exemplo (`baseCalculo`,
  `valorImpostoSeletivo`, `pCBSSN`, `pIBSSN` no Simples) aceitam **um** separador
  decimal, vírgula ou ponto: `1234,56` é enviado como `1234.56`. O campo mostra
  “Enviado como …” quando o texto enviado difere do digitado. Casas e zeros à direita
  são mantidos (`0,10` → `0.10`). Espaços nas pontas são ignorados.
- Recusados, com erro no próprio campo: separador de milhar ou separadores misturados
  (`1.000,00`, `1,000.00`), espaço interno, `+`, zeros à esquerda (`01`; código com
  zeros deve ser texto), `.5`, `1.`, texto não numérico. Aceita-se a gramática de número
  JSON (RFC 8259), incluindo expoente.
- Campos de texto (códigos, UF, datas) seguem **exatamente** como digitados; zeros à
  esquerda intactos. Datas não são validadas na interface.
- Com campo inválido, nada é enviado: aparece o total de erros e o foco vai ao
  primeiro campo inválido (`aria-invalid`, mensagem ligada por `aria-describedby`).
- Obrigatoriedade, faixas, tamanhos de código e coerência fiscal ficam com o motor;
  as mensagens dele aparecem no resultado, como antes.

Itens: “Adicionar item” acrescenta `{}` (nada é pré-preenchido, nem `numero`);
“Remover item” fica desativado com um item só; remover não renumera `numero`.
“Restaurar exemplo” volta o regime atual à fixture. Cada regime guarda a própria
edição ao alternar.

Modo JSON avançado: mostra o corpo que será enviado. Editar o texto bloqueia o
formulário e o envio até “Aplicar JSON ao formulário” (substitui a operação inteira,
lida pelo mesmo parser sem perdas) ou “Descartar alterações do JSON”. Não há
sincronização automática a cada tecla, para não perder edições de nenhum dos lados.
JSON inválido mostra linha/coluna e não altera o formulário.

`resumo.situacao` só classifica o que o motor declarou, sem regra fiscal:
`rejeitado` (HTTP não 2xx) > `sem_itens` > `falha` (nenhum item com cálculo) >
`parcial` (algum item fora de `CALCULADO`/`CALCULO_SIMULADO` ou com `erros`) >
`simulado` (algum `CALCULO_SIMULADO` ou cabeçalho de aviso) > `calculado`.
HTTP 200 com `INCONSISTENCIA_ENTRADA` é `parcial`, nunca sucesso. Códigos (`code`),
`pointer` e demais campos de erro aparecem sem alteração. Totais são exibidos como
“informados pelo motor”, com alerta quando o conjunto não está todo `CALCULADO`.

Cabeçalho de simulação: o nome exato **não foi conferido** nos fontes fixados
neste checkout (`.local/src` ausente). O adaptador captura, sem interpretar,
cabeçalhos `Warning` ou com `simula`/`aviso` no nome (até 10, 500 caracteres,
sem caracteres de controle). Confirmar o nome real nos fontes e restringir a lista.

Erros próprios usam prefixo `APURADOR-` (ex.: `APURADOR-TEMPO_ESGOTADO`, 504;
`APURADOR-MOTOR_INDISPONIVEL`, 502; `APURADOR-REDIRECIONAMENTO_RECUSADO`, 502;
`APURADOR-JSON_INVALIDO`, 422; `APURADOR-REQUISICAO_EXCEDE_LIMITE`, 413) e não
ecoam corpo, URL interna ou exceção.

Proteções: sem proxy de ambiente (`ProxyHandler({})`), sem redirecionamento,
prazo total por chamada, limites de requisição (256 KiB) e resposta (4 MiB),
`TrustedHost` (`127.0.0.1`, `localhost`), CSP `'self'`, `no-store` na API,
sem documentação OpenAPI exposta, sem log de acesso nem de corpos.

Configuração apenas por ambiente do servidor:

| Variável | Padrão | Regra |
|---|---|---|
| `APURADOR_REGULAR_URL` / `APURADOR_SIMPLES_URL` | `http://regular:8080` / `http://simples:8082` | só `http(s)://host[:porta]`; sem credenciais, caminho, query |
| `APURADOR_TIMEOUT_S` | `30` | 0,1–120 |
| `APURADOR_MAX_REQUISICAO` / `APURADOR_MAX_RESPOSTA` | 262144 / 4194304 | bytes, com limites |
| `APURADOR_HOSTS` | `127.0.0.1,localhost` | lista explícita, sem `*` |

## Execução local reproduzível

Pré-requisito: F0 preparado conforme [docs/f0.md](f0.md) (`.local/artifacts`, `.local/db`)
e imagens base locais. Etapas de build com rede: `npm ci` e `pip install` na imagem.
Execução não precisa de rede externa.

```bash
# 1. UI estática (Node >= 18.18).
(cd web && npm ci --ignore-scripts && npm run build)

# 2. Validar e construir (motores F0 + app).
docker compose -f deploy/compose.f0.yaml -f deploy/compose.app.yaml config --quiet
docker compose -f deploy/compose.f0.yaml -f deploy/compose.app.yaml build --pull=false regular simples app

# 3. Subir somente o necessário. Motores sem portas; app em 127.0.0.1:8000.
docker compose -f deploy/compose.f0.yaml -f deploy/compose.app.yaml up -d --no-build --pull never regular simples app

# 4. E2E real (aguarda o adaptador; primeira chamada Java pode demorar).
python -B scripts/e2e_app.py http://127.0.0.1:8000

# 5. Encerrar.
docker compose -f deploy/compose.f0.yaml -f deploy/compose.app.yaml down
```

Navegador: `http://127.0.0.1:8000` (uma porta, UI e API no mesmo origin).
Se a porta estiver em uso, defina `APURADOR_PORT` ao executar o Compose e ajuste a URL do teste e do navegador.

Desenvolvimento da UI: com o passo 3 ativo, `cd web && npm run dev` e abrir
`http://127.0.0.1:5173`; o Vite repassa `/api` ao adaptador em `127.0.0.1:8000`.
O navegador continua falando com uma porta só.

Conferir portas sem subir nada:

```bash
docker compose -f deploy/compose.f0.yaml -f deploy/compose.app.yaml config --format json | python -c "
import json, sys
c = json.load(sys.stdin)['services']
assert all('ports' not in c[s] for s in ('regular', 'simples', 'danfse'))
assert [p['host_ip'] for p in c['app']['ports']] == ['127.0.0.1']
print('OK: motores sem portas; app só em loopback')"
```

## Testes

```bash
python -B -m unittest discover -s tests -v   # F0 + resultado (stdlib); API pula sem FastAPI
python -m venv .local/venv && .local/venv/bin/pip install -r app/requirements.txt
.local/venv/bin/python -B -m unittest discover -s tests -v   # inclui tests/test_api.py
(cd web && npm run typecheck)
(cd web && npm test)   # node --test, sem dependências; lê tests/fixtures/
```

`npm test` cobre: round-trip das duas fixtures (mesmos tokens, nenhum campo perdido),
números e códigos com texto exato, centavos com vírgula/ponto, valores que `float`
arredondaria, entradas ambíguas recusadas, edição que preserva opcionais, IS aninhado e
campos desconhecidos, criação/remoção de grupo, mínimo de um item e bloqueio por campo inválido.
Não cobre renderização React nem navegador. `test/consulta.test.mjs` cobre o formato da
consulta de códigos (ver [consulta.md](consulta.md#testes)).

Sem FastAPI, `tests/test_api.py` aparece como `skipped` com motivo `PENDENTE`; isso não é aprovação.
Na CI ([ci.md](ci.md)) as dependências estão instaladas e qualquer skip faz o job falhar;
`python -B scripts/ci.py python` aplica a mesma regra localmente.

## Verificação manual no navegador (pendente a cada mudança de UI)

- Teclado: Tab percorre regime, campos, grupos (`summary`), adicionar/remover item,
  executar, restaurar, modo JSON, detalhes; foco sempre visível.
- Regular com exemplo sem edição: faixa “Resultado parcial”, item 4 com `INCONSISTENCIA_ENTRADA`,
  `REG-011` em `#/itens/3/ncm`, três itens `CALCULO_SIMULADO`, totais com alerta.
  Item 2 mostra os dois grupos de IS preenchidos; itens 1, 3 e 4 mostram `impostoSeletivo` ausente e recolhido.
- Simples com exemplo sem edição: item 1 `CALCULADO`, valores como texto do motor;
  `pCBSSN` continua `"1.1612"` (string) no modo JSON.
- `baseCalculo` do item 1 (regular) como `100,50`: “Enviado como 100.50”; modo JSON mostra `100.50` sem aspas.
- `1.000,00` em campo numérico: erro no campo, executar não envia e foca o campo.
- Adicionar item: item vazio, foco no primeiro campo; com um item, “Remover item” desativado.
- JSON avançado quebrado: mensagem com linha/coluna, formulário intacto. “Restaurar exemplo” volta à fixture.
- Motores parados: erro `APURADOR-MOTOR_INDISPONIVEL`, sem detalhes internos.
- Largura de 360 px: uma coluna, campos empilhados, **sem rolagem horizontal da página**
  (só tabelas do resultado rolam dentro da própria região).
- Leitor de tela: cada campo com rótulo, ajuda e erro anunciados; seções e itens como `fieldset`/`legend`.
- DevTools → Rede: nenhuma requisição fora do origin.

## Limites conhecidos

- Versão do motor é pin declarado, não leitura do motor em execução; versão da base fiscal não é exibida.
- `app/requirements.txt` tem versões fixadas, ainda sem hashes.
- Formulário cobre só os campos presentes nas fixtures; demais campos do contrato
  ficam no modo JSON avançado (preservados no envio). Nomes e tipos não foram
  conferidos nos fontes upstream (`.local/src` ausente neste checkout), só nas fixtures.
- O corpo enviado pela UI é a serialização indentada da árvore: mesmos tokens da
  fixture, não os mesmos bytes (espaços diferem). O E2E continua enviando a fixture byte a byte.
- Campo vazio é omitido: a UI não envia string vazia `""`; isso só é possível no modo JSON.
- Sem teste automatizado em navegador real; o E2E verifica HTML/bundle servidos e a API;
  `npm test` cobre o núcleo do formulário, não a renderização.
