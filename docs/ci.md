# Integração contínua (CI)

Primeiro incremento de CI. Roda checagens que já existiam no projeto, agora
automáticas em cada PR. **Não substitui o E2E com os motores reais.**

## Quando roda

Workflow `.github/workflows/ci.yml`:

- `pull_request` para `main`;
- `push` em `main`.

Runner hospedado `ubuntu-24.04`. Token `GITHUB_TOKEN` com `contents: read` e nada além.
Sem segredos, sem `pull_request_target`, `actions/checkout` com
`persist-credentials: false`, sem cache entre execuções e sem publicar artefatos.
Actions fixadas por commit SHA (versão no comentário ao lado):

| Action | Versão | Commit |
|---|---|---|
| `actions/checkout` | v7.0.1 | `3d3c42e5aac5ba805825da76410c181273ba90b1` |
| `actions/setup-python` | v7.1.0 | `6d4fd22b20465ccc0f7354476588e8df7c9ca0e0` |
| `actions/setup-node` | v7.2.0 | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` |

Atualizar um pin = trocar SHA e comentário juntos, em PR próprio, conferindo a release.

## O que verifica

Três jobs independentes, todos pelo mesmo ponto de entrada `scripts/ci.py`
(biblioteca padrão, sem shell):

| Job | Comando | Conteúdo |
|---|---|---|
| Python 3.13 | `pip install --only-binary=:all: -r app/requirements.txt` e `python -B scripts/ci.py python` | Suíte `unittest` existente em `tests/`, com as dependências reais do app. **Falha se algum teste for pulado** (`skipped`), se houver `expectedFailure`/`unexpectedSuccess` ou se nenhum teste rodar. Não há contagem fixa de testes. |
| Node 22 | `python3 -B scripts/ci.py web` | Em `web/`: `npm ci --ignore-scripts`, `npm test`, `npm run build` (inclui `tsc --noEmit`). |
| Compose | `python3 -B scripts/ci.py compose` | `docker compose config --quiet` para `compose.f0.yaml`, com e sem `compose.app.yaml`, com e sem `--profile teste`. Depois confere, na configuração resolvida: motores e smoke sem portas, motores só na rede `f0`, rede `f0` `internal`, app publicado somente em `127.0.0.1`. |

O skip é falha no CI porque lá o FastAPI está instalado: `tests/test_api.py` pulado
significaria que a API não foi testada. Localmente, sem as dependências, o skip
`PENDENTE` continua aparecendo como antes (ver [simulador.md](simulador.md#testes)).

O job Compose **só lê e resolve** os arquivos: não constrói imagens, não baixa
imagens, não sobe containers e não precisa de `.local/` (artefatos, base SQLite).

## O que não verifica (continua separado)

O E2E com os motores reais **não roda no GitHub Actions** e continua sendo feito
pelo responsável, localmente, conforme [f0.md](f0.md) e
[simulador.md](simulador.md#execução-local-reproduzível):

- preparação dos motores a partir dos pins de `upstream/versions.lock`, base fiscal
  SQLite, builds Java/Go e imagens;
- smoke F0 (`--profile teste run smoke`) e `scripts/e2e_app.py` contra os motores;
- verificação manual no navegador.

Nenhum artefato upstream, base fiscal, conta ou credencial é provisionado no CI.
Os testes de API usam um motor falso em loopback e **não** comprovam o contrato
dos motores reais. CI verde não é homologação fiscal, apuração oficial nem
aprovação de integração: mudanças na integração ainda exigem o E2E real (ver `AGENTS.md`).

## Rodar localmente

Na raiz, com Python 3.13, Node 22 e Docker Compose v2:

```bash
python -m venv .local/venv && .local/venv/bin/pip install --only-binary=:all: -r app/requirements.txt
.local/venv/bin/python -B scripts/ci.py python
python -B scripts/ci.py web       # recria web/node_modules via npm ci
python -B scripts/ci.py compose   # só docker compose config
python -B scripts/ci.py tudo      # as três; "python" exige o venv acima
```

## Limites conhecidos

- `app/requirements.txt` está fixado, mas ainda **sem hashes**; o `pip install` usa
  somente wheels (`--only-binary=:all:`), sem executar build de pacotes-fonte.
- `npm ci` usa `web/package-lock.json` com `--ignore-scripts`.
- Ainda não há regras de proteção de branch exigindo este workflow; isso fica para
  o mantenedor configurar no repositório.
- `npm test` cobre o núcleo do formulário e da consulta, não a renderização React
  nem navegador real.
