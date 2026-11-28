#!/usr/bin/env python3
"""E2E local: UI servida + API + motores reais F0, no mesmo origin em loopback.

Uso (após subir compose F0 + app, ver docs/simulador.md):
    python -B scripts/e2e_app.py [http://127.0.0.1:8000]
Reutiliza os validadores de negócio do smoke F0 sobre `resposta`. Somente stdlib.
Não imprime corpos nem identificadores; não persiste nada."""
import importlib.util
import json
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlencode, urlsplit

RAIZ = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location('f0_smoke', RAIZ / 'scripts' / 'f0_smoke.py')
smoke = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(smoke)
exigir = smoke.exigir


class _SemRedirecionamento(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), _SemRedirecionamento())


def base_loopback(valor):
    p = urlsplit(valor)
    exigir(p.scheme == 'http' and p.hostname in ('127.0.0.1', 'localhost') and p.path in ('', '/'),
           'base deve ser http://127.0.0.1:<porta> ou http://localhost:<porta>')
    return f'{p.scheme}://{p.netloc}'


def http(base, metodo, caminho, corpo=None, tipo=None, timeout=90):
    req = urllib.request.Request(base + caminho, data=corpo, method=metodo,
                                 headers={'Content-Type': tipo} if tipo else {})
    try:
        with OPENER.open(req, timeout=timeout) as r:
            return r.status, r.headers, r.read(8 * 1024 * 1024)
    except urllib.error.HTTPError as e:
        with e:
            return e.code, e.headers, e.read(64 * 1024)


def aguardar(base, segundos=60):
    limite = time.monotonic() + segundos
    while True:
        try:
            if http(base, 'GET', '/api/saude', timeout=5)[0] == 200:
                return
        except OSError:
            pass
        exigir(time.monotonic() < limite, 'adaptador não respondeu em /api/saude')
        time.sleep(2)


def verificar_ui(base):
    status, cab, html = http(base, 'GET', '/')
    exigir(status == 200 and cab.get_content_type() == 'text/html', 'UI não servida em /')
    exigir("default-src 'self'" in cab.get('Content-Security-Policy', ''), 'CSP ausente')
    texto = html.decode('utf-8')
    exigir('<div id="root">' in texto and 'lang="pt-BR"' in texto, 'index.html inesperado')
    exigir(not re.search(r'(src|href)="(https?:)?//', texto), 'recurso externo no index.html')
    scripts = re.findall(r'<script[^>]+src="(/assets/[^"]+\.js)"', texto)
    estilos = re.findall(r'<link[^>]+href="(/assets/[^"]+\.css)"', texto)
    exigir(scripts and estilos, 'bundle JS/CSS não referenciado')
    status, cab, js = http(base, 'GET', scripts[0])
    exigir(status == 200 and 'javascript' in cab.get_content_type(), 'bundle JS não servido')
    # Marcadores ASCII (esbuild escapa não-ASCII): textos e estados da tela.
    for marcador in (b'Restaurar exemplo', b'Adicionar item', b'CALCULO_SIMULADO', b'INCONSISTENCIA_ENTRADA',
                     b'/api/simular/', b'versions.lock', b'/api/consultas/', b'cclasstrib-cbs-ibs',
                     b'AAAA-MM-DD', b'nao_encontrado'):
        exigir(marcador in js, 'marcador de UI ausente no bundle')
    status, _, css = http(base, 'GET', estilos[0])
    exigir(status == 200 and b'focus-visible' in css, 'CSS sem foco visível')
    exigir(not re.search(rb'url\(\s*["\']?(https?:)?//', css) and b'@import' not in css,
           'recurso externo no CSS')
    exigir(b'gradient' not in css, 'gradiente no CSS')


def verificar_versoes(base):
    status, _, corpo = http(base, 'GET', '/api/versoes')
    exigir(status == 200, '/api/versoes falhou')
    lock = {c['commit']: c['versao'] for c in json.loads((RAIZ / 'upstream/versions.lock').read_text())['componentes']}
    motores = json.loads(corpo)['motores']
    exigir({m['regime'] for m in motores} == {'regular', 'simples'}, 'regimes divergentes')
    for m in motores:
        exigir(lock.get(m['commit']) == m['versao'], 'versão divergente do lock')
        exigir('não verificado' in m['origem_versao'], 'rótulo de origem da versão ausente')


def simular(base, regime):
    status, _, exemplo = http(base, 'GET', f'/api/exemplos/{regime}')
    exigir(status == 200 and exemplo == (RAIZ / 'tests/fixtures' / f'{regime}.json').read_bytes(),
           'exemplo servido difere da fixture F0')
    # A prontidão do FastAPI não implica que os motores Java já aceitaram conexões.
    limite = time.monotonic() + 90
    while True:
        status, cab, corpo = http(base, 'POST', f'/api/simular/{regime}', exemplo, 'application/json')
        if status != 502 or time.monotonic() >= limite:
            break
        if json.loads(corpo).get('erro', {}).get('codigo') != 'APURADOR-MOTOR_INDISPONIVEL':
            break
        time.sleep(2)
    exigir(status == 200 and cab.get_content_type() == 'application/json', f'simulação {regime} HTTP {status}')
    env = json.loads(corpo)
    exigir(env['upstream']['status'] == 200, 'motor não respondeu 200')
    exigir('Não é apuração oficial' in env['aviso'], 'aviso de simulação ausente')
    return env


def verificar_regular(env):
    smoke.validar_regular(env['resposta'])  # regras de negócio do F0, sem cálculo local
    r = env['resumo']
    exigir(r['situacao'] == 'parcial' and r['itens_com_problema'] == 1, '200 com inconsistência não marcado parcial')
    exigir(r['por_estado'].get('CALCULO_SIMULADO') == 3, 'estados por item divergentes')
    total = env['resposta']['total']['tribCalc']['IBSCBSTot']
    exigir(isinstance(total['gCBS']['vCBS'], str) and isinstance(total['gIBS']['vIBS'], str),
           'valor monetário não transportado como string')
    exigir(env['motor']['versao'] == '1.7.2', 'versão regular divergente')


def verificar_simples(env):
    smoke.validar_simples(env['resposta'])
    exigir(env['resumo']['situacao'] in ('calculado', 'simulado'), 'situação simples inesperada')
    exigir(isinstance(env['resposta']['objetos'][0]['tribCalc']['vCBSSN'], str), 'valor não string')
    exigir(env['motor']['versao'] == '1.0.2', 'versão simples divergente')


def consultar(base, tipo, codigo, data):
    caminho = f'/api/consultas/{tipo}?' + urlencode({'codigo': codigo, 'data': data})
    limite = time.monotonic() + 90
    while True:
        status, cab, corpo = http(base, 'GET', caminho)
        if status != 502 or time.monotonic() >= limite:
            break
        if json.loads(corpo).get('erro', {}).get('codigo') != 'APURADOR-MOTOR_INDISPONIVEL':
            break
        time.sleep(2)
    exigir(cab.get_content_type() == 'application/json', f'consulta {tipo}: resposta não JSON')
    return status, json.loads(corpo)


def _forma(valor):
    """Só nomes de campos e tipos JSON, nunca valores: ajuda a alinhar o DTO real."""
    if isinstance(valor, dict):
        return '{' + ', '.join(f'{k}: {type(v).__name__}' for k, v in sorted(valor.items())) + '}'
    if isinstance(valor, list):
        return f'lista[{len(valor)}] de ' + (_forma(valor[0]) if valor else '—')
    return type(valor).__name__


def verificar_consultas(base):
    # Códigos e data vêm do exemplo F0 do Regular (itens com cálculo): dado de teste, não default.
    exemplo = json.loads((RAIZ / 'tests/fixtures/regular.json').read_text('utf-8'))
    data = exemplo['dhFatoGerador'][:10]
    itens = exemplo['itens']
    casos = [('ncm', itens[1]['ncm']), ('nbs', itens[2]['nbs']), ('cclasstrib-cbs-ibs', itens[1]['cClassTrib'])]
    exigir(casos[2][1].startswith('0'), 'caso de zero à esquerda ausente da fixture')
    for tipo, codigo in casos:
        status, env = consultar(base, tipo, codigo, data)
        exigir(status == 200, f'consulta {tipo}: adaptador HTTP {status}')
        exigir(env['codigo'] == codigo and env['data'] == data, f'consulta {tipo}: código/data não preservados')
        exigir(env['motor']['versao'] == '1.7.2' and 'não verificado' in env['motor']['origem_versao'],
               f'consulta {tipo}: versão/origem divergente')
        up = env['upstream']
        exigir(env['situacao'] == 'encontrado',
               f'consulta {tipo}: situação {env["situacao"]}, HTTP upstream {up["status"]}')
        exigir(env['resposta'] not in (None, {}, []), f'consulta {tipo}: resposta vazia')
        avisos = ', '.join(a['nome'] for a in up['cabecalhos_aviso']) or 'nenhum'
        print(f'   {tipo}: HTTP {up["status"]} {up["content_type"]}; avisos: {avisos}; forma: {_forma(env["resposta"])}')


def verificar_consultas_negativas(base):
    status, env = consultar(base, 'cclasstrib-cbs-ibs', '000001', '10/03/2027')
    exigir(status == 422 and env['erro']['codigo'] == 'APURADOR-DATA_INVALIDA', 'data fora do formato aceita')
    status, env = consultar(base, 'ncm', '2203 0000', '2027-03-10')
    exigir(status == 422 and env['erro']['codigo'] == 'APURADOR-CODIGO_INVALIDO', 'código fora do formato aceito')
    status, _ = consultar(base, 'is', '000001', '2027-03-10')
    exigir(status == 404, 'tipo fora do escopo aceito')
    # Código sintético provavelmente inexistente. Como o motor sinaliza "não encontrado"
    # ainda não foi observado: exige-se só envelope controlado e registra-se a situação.
    for tipo, codigo in [('ncm', '99999999'), ('cclasstrib-cbs-ibs', '999999')]:
        status, env = consultar(base, tipo, codigo, '2027-03-10')
        exigir(status == 200, f'inexistente {tipo}: adaptador HTTP {status}')
        exigir(env['situacao'] in ('nao_encontrado', 'sem_dados', 'recusado'),
               f'inexistente {tipo}: situação {env["situacao"]}, HTTP upstream {env["upstream"]["status"]}')
        print(f'   inexistente {tipo}: situação {env["situacao"]}, HTTP upstream {env["upstream"]["status"]}; '
              f'forma: {_forma(env["resposta"])}')


def verificar_negativos(base):
    status, _, corpo = http(base, 'POST', '/api/simular/regular', b'{', 'application/json')
    exigir(status == 422 and json.loads(corpo)['erro']['codigo'] == 'APURADOR-JSON_INVALIDO', 'JSON inválido aceito')
    status, _, _ = http(base, 'POST', '/api/simular/danfse', b'{}', 'application/json')
    exigir(status == 404, 'regime fora do mapeamento aceito')


def main():
    base = base_loopback(sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8000')
    passos = [
        ('prontidão do adaptador', lambda: aguardar(base)),
        ('UI servida no mesmo origin', lambda: verificar_ui(base)),
        ('versões fixadas', lambda: verificar_versoes(base)),
        ('regular real', lambda: verificar_regular(simular(base, 'regular'))),
        ('simples real', lambda: verificar_simples(simular(base, 'simples'))),
        ('entradas recusadas', lambda: verificar_negativos(base)),
        ('consulta de códigos real', lambda: verificar_consultas(base)),
        ('consulta: recusas e inexistente', lambda: verificar_consultas_negativas(base)),
    ]
    falhas = 0
    for nome, passo in passos:
        try:
            passo()
            print(f'OK → {nome}')
        except (OSError, ValueError, KeyError, TypeError, IndexError, ArithmeticError) as erro:
            print(f'FALHA → {nome}: {type(erro).__name__}: {erro if isinstance(erro, ValueError) else ""}',
                  file=sys.stderr)
            falhas += 1
            if nome == 'prontidão do adaptador':
                break
    print('Verificação manual no navegador ainda necessária (ver docs/simulador.md).')
    return 1 if falhas else 0


if __name__ == '__main__':
    sys.exit(main())
