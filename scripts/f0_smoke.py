#!/usr/bin/env python3
"""Smoke interno F0. Sem regras fiscais locais, sem persistir respostas/XML/PDF."""
import json
import sys
import time
import urllib.error
import urllib.request
from decimal import Decimal
from pathlib import Path

FIXTURES = Path(__file__).resolve().parents[1] / 'tests' / 'fixtures'
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def exigir(condicao, mensagem):
    if not condicao:
        raise ValueError(mensagem)


def requisitar(url, corpo=None, tipo='application/json'):
    req = urllib.request.Request(url, data=corpo, headers={'Content-Type': tipo})
    with OPENER.open(req, timeout=10) as resposta:
        exigir(resposta.status == 200, 'status diferente de 200')
        return resposta.headers.get_content_type(), resposta.read(10 * 1024 * 1024)


def aguardar(url, segundos=180):
    limite = time.monotonic() + segundos
    while True:
        try:
            _, corpo = requisitar(url)
            exigir(json.loads(corpo).get('status') in ('UP', 'ok'), 'probe não pronto')
            return
        except (OSError, ValueError):
            if time.monotonic() >= limite:
                raise ValueError('timeout de prontidão') from None
            time.sleep(2)


def numero(valor, esperado):
    exigir(Decimal(str(valor)) == Decimal(esperado), 'valor fiscal divergente do caso fixado')


def objetos(resposta, estados):
    itens = resposta['objetos']
    exigir(len(itens) == len(estados), 'quantidade de itens divergente')
    for indice, (item, estado) in enumerate(zip(itens, estados), 1):
        exigir(item['nObj'] == indice, 'identidade/ordem do item divergente')
        exigir(item['estadoItem'] == estado, f'estado divergente no item {indice}')
        if estado in ('CALCULADO', 'CALCULO_SIMULADO'):
            exigir(not item.get('erros'), f'erro no item {indice}')
    return itens


def validar_regular(resposta):
    itens = objetos(resposta, ['CALCULO_SIMULADO'] * 3 + ['INCONSISTENCIA_ENTRADA'])
    for i, (base, cbs, ibs) in enumerate([('100', '0', '0'), ('165', '14.52', '0.16'), ('1200', '42.24', '0.48')]):
        grupo = itens[i]['tribCalc']['IBSCBS']['gIBSCBS']
        numero(grupo['vBC'], base)
        numero(grupo['gCBS']['vCBS'], cbs)
        numero(grupo['vIBS'], ibs)
    numero(itens[1]['tribCalc']['IS']['vIS'], '15')
    exigir(any(e['code'] == 'REG-011' and e['pointer'] == '#/itens/3/ncm'
               for e in itens[3]['erros']), 'erro proposital REG-011 ausente')
    total = resposta['total']['tribCalc']
    numero(total['ISTot']['vIS'], '15')
    numero(total['IBSCBSTot']['gCBS']['vCBS'], '56.76')
    numero(total['IBSCBSTot']['gIBS']['vIBS'], '0.64')


def validar_simples(resposta):
    item = objetos(resposta, ['CALCULADO'])[0]['tribCalc']
    for campo, esperado in [('vRBSNitem', '1000'), ('vBC', '1000'),
                            ('vCBSSN', '11.61'), ('vIBSSN', '0.13')]:
        numero(item[campo], esperado)
    exigir(item['tpRBSN'] == 1, 'tipo de receita divergente')


def validar_pdf(tipo, corpo):
    exigir(tipo == 'application/pdf', 'Content-Type não é PDF')
    exigir(len(corpo) > 1000 and corpo.startswith(b'%PDF-') and
           b'%%EOF' in corpo[-1024:], 'bytes PDF inválidos/incompletos')


def main():
    falhas = []
    casos = [
        ('regular', 'http://regular:9101/health',
         'http://regular:8080/api/calculadora/observabilidade/regime-geral',
         'regular.json', validar_regular),
        ('simples', 'http://simples:9103/health',
         'http://simples:8082/api/calculadora/observabilidade/simples-nacional/nao-assistido',
         'simples.json', validar_simples),
        ('danfse', 'http://danfse:8080/health/ready',
         'http://danfse:8080/api/danfse?stc=0&canhoto=false', 'nfse.xml', None),
    ]
    for nome, probe, rota, arquivo, validar in casos:
        try:
            aguardar(probe)
            tipo, corpo = requisitar(rota, (FIXTURES / arquivo).read_bytes(),
                                     'application/json' if validar else 'application/xml')
            if validar:
                exigir(tipo == 'application/json', 'Content-Type não é JSON')
                validar(json.loads(corpo))
            else:
                validar_pdf(tipo, corpo)
            print(f'OK → {nome}: contrato e resultado conferidos')
        except (OSError, ValueError, KeyError, TypeError, ArithmeticError) as erro:
            # Não emitir corpos, URLs de exceção, XML ou identificadores fiscais.
            print(f'FALHA → {nome}: {type(erro).__name__}; verificar contrato, base e logs locais', file=sys.stderr)
            falhas.append(nome)
    return 1 if falhas else 0


if __name__ == '__main__':
    sys.exit(main())
