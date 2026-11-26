# Simulador local — primeiro corte de ponta a ponta

Demonstração local, **não produção**. Exemplos sintéticos das fixtures F0.
Não é apuração oficial nem homologação fiscal. Não emite nem transmite documentos.
Sem autenticação, banco, histórico, UI de XML/DANFSe, deploy ou publicação.
Não usar dados reais de clientes.

## O que existe

| Parte | Arquivo | Papel |
|---|---|---|
| UI | `web/` (React 18 + Vite 5, TS) | Regime, JSON editável com restauração do exemplo, execução, estados vazio/carregando/erro, resultado por item, avisos e versões |
| Adaptador | `app/apurador/` (FastAPI) | Mapeamento fixo regime → motor/rota, limites, prazos, erros sanitizados, envelope com resumo |
| Testes de API | `tests/test_api.py`, `tests/test_resultado.py` | Motor falso em loopback; não substituem os motores reais |
| E2E | `scripts/e2e_app.py` | UI servida + API + motores reais do F0, reaproveitando os validadores do smoke |
| Execução | `deploy/compose.app.yaml`, `deploy/Dockerfile.app` | Sobreposição ao F0; somente o app publica, em `127.0.0.1:8000` |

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

Valores: a resposta upstream é lida com `Decimal`; números não inteiros seguem como
**string com o texto exato do motor** (`"1000.00"`, `"56.76"`). Inteiros na faixa exata do
JavaScript (ex.: `nObj`, `tpRBSN`) seguem como número; acima disso, string. O navegador
envia o texto do editor sem `JSON.parse`/`stringify` e não faz aritmética com valores.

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
```

Sem FastAPI, `tests/test_api.py` aparece como `skipped` com motivo `PENDENTE`; isso não é aprovação.

## Verificação manual no navegador (pendente a cada mudança de UI)

- Teclado: Tab percorre regime, editor, executar, restaurar, detalhes; foco sempre visível.
- Regular com exemplo: faixa “Resultado parcial”, item 4 com `INCONSISTENCIA_ENTRADA`,
  `REG-011` em `#/itens/3/ncm`, três itens `CALCULO_SIMULADO`, totais com alerta.
- Simples com exemplo: item 1 `CALCULADO`, valores como texto do motor.
- JSON quebrado: mensagem junto ao editor, nada enviado. “Restaurar exemplo” volta à fixture.
- Motores parados: erro `APURADOR-MOTOR_INDISPONIVEL`, sem detalhes internos.
- Largura de 360 px: uma coluna, tabelas com rolagem horizontal.
- DevTools → Rede: nenhuma requisição fora do origin.

## Limites conhecidos

- Versão do motor é pin declarado, não leitura do motor em execução; versão da base fiscal não é exibida.
- `app/requirements.txt` tem versões fixadas, ainda sem hashes.
- Edição apenas em JSON (sem campos simples), para não reserializar decimais no navegador.
- Sem teste automatizado em navegador real; o E2E verifica HTML/bundle servidos e a API.
