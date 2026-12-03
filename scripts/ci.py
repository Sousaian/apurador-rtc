"""Verificações de CI do Apurador RTC (mesmas checagens já documentadas).

Uso, na raiz do repositório:
    python -B scripts/ci.py python    # unittest; falha com skip inesperado
    python -B scripts/ci.py web       # npm ci --ignore-scripts, npm test, npm run build
    python -B scripts/ci.py compose   # docker compose config, somente estático
    python -B scripts/ci.py tudo      # as três, em sequência

Não sobe containers, não constrói imagens, não baixa artefatos dos motores e
não substitui o E2E com os motores reais (docs/simulador.md, docs/f0.md).
Somente biblioteca padrão; nenhum comando passa por shell.
"""
import json
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
F0 = 'deploy/compose.f0.yaml'
APP = 'deploy/compose.app.yaml'
MOTORES = ('regular', 'simples', 'danfse')


def executar(comando, cwd=RAIZ):
    print('+', ' '.join(comando), flush=True)
    subprocess.run(comando, cwd=cwd, check=True)


def capturar(comando):
    print('+', ' '.join(comando), flush=True)
    return subprocess.run(comando, cwd=RAIZ, check=True, stdout=subprocess.PIPE).stdout


def binario(nome):
    caminho = shutil.which(nome)
    if not caminho:
        raise SystemExit(f'FALHA: {nome} não encontrado no PATH')
    return caminho


def verificar_python():
    """Suíte unittest existente. Qualquer skip é falha: no CI todas as
    dependências do app estão instaladas, então skip indica teste não executado."""
    suite = unittest.TestLoader().discover(str(RAIZ / 'tests'))
    resultado = unittest.TextTestRunner(verbosity=2).run(suite)
    problemas = []
    if not resultado.wasSuccessful():
        problemas.append('falhas ou erros')
    if resultado.testsRun == 0:
        problemas.append('nenhum teste executado')
    for teste, motivo in resultado.skipped:
        problemas.append(f'skip inesperado: {teste.id()} ({motivo})')
    if resultado.expectedFailures:
        problemas.append(f'{len(resultado.expectedFailures)} expectedFailure')
    if resultado.unexpectedSuccesses:
        problemas.append(f'{len(resultado.unexpectedSuccesses)} unexpectedSuccess')
    if problemas:
        raise SystemExit('FALHA (Python): ' + '; '.join(problemas))
    print(f'OK (Python): {resultado.testsRun} testes executados, nenhum skip')


def verificar_web():
    npm = binario('npm')
    web = RAIZ / 'web'
    executar([npm, 'ci', '--ignore-scripts', '--no-audit', '--no-fund'], cwd=web)
    executar([npm, 'test'], cwd=web)
    executar([npm, 'run', 'build'], cwd=web)  # tsc --noEmit && vite build
    print('OK (web): npm ci, testes, typecheck e build')


def verificar_compose():
    """Somente `docker compose config`: não constrói, não baixa, não sobe nada."""
    docker = binario('docker')
    base = [docker, 'compose', '-f', F0]
    sobreposto = [*base, '-f', APP]
    teste = ['--profile', 'teste']
    for argumentos in (base, [*base, *teste], sobreposto, [*sobreposto, *teste]):
        executar([*argumentos, 'config', '--quiet'])

    config = json.loads(capturar([*sobreposto, *teste, 'config', '--format', 'json']))
    servicos = config['services']
    erros = []
    for nome in (*MOTORES, 'smoke'):
        if nome not in servicos:
            erros.append(f'serviço {nome} ausente')
        elif servicos[nome].get('ports'):
            erros.append(f'{nome} publica portas')
    portas = servicos.get('app', {}).get('ports') or []
    if not portas or any(p.get('host_ip') != '127.0.0.1' for p in portas):
        erros.append('app deve publicar somente em 127.0.0.1')
    if config.get('networks', {}).get('f0', {}).get('internal') is not True:
        erros.append('rede f0 deve ser internal')
    for nome in MOTORES:
        if set(servicos.get(nome, {}).get('networks') or {}) - {'f0'}:
            erros.append(f'{nome} fora da rede interna f0')
    if erros:
        raise SystemExit('FALHA (Compose): ' + '; '.join(erros))
    print('OK (Compose): base, sobreposição e perfil teste válidos; '
          'motores sem portas e só na rede interna; app só em loopback')


ETAPAS = {'python': verificar_python, 'web': verificar_web, 'compose': verificar_compose}


def main(argv):
    if len(argv) != 1 or argv[0] not in (*ETAPAS, 'tudo'):
        raise SystemExit(f'uso: python -B scripts/ci.py {{{"|".join((*ETAPAS, "tudo"))}}}')
    for nome in (ETAPAS if argv[0] == 'tudo' else [argv[0]]):
        ETAPAS[nome]()


if __name__ == '__main__':
    try:
        main(sys.argv[1:])
    except subprocess.CalledProcessError as erro:
        raise SystemExit(f'FALHA: comando terminou com código {erro.returncode}')
