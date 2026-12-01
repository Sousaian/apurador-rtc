"""Testes da API contra um motor falso local (127.0.0.1, porta efêmera).

Verifica o adaptador, não os motores reais: isso fica em scripts/e2e_app.py.
Sem FastAPI instalado, os testes são pulados e a verificação fica pendente."""
import asyncio
import json
import os
import socket
import sys
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ / 'app'))

try:
    from apurador.config import Config
    from apurador.main import criar_app
    FASTAPI = True
except ImportError:  # dependência ausente → pendente, nunca verde silencioso
    FASTAPI = False

ROTA_REGULAR = '/api/calculadora/observabilidade/regime-geral'
ROTA_SIMPLES = '/api/calculadora/observabilidade/simples-nacional/nao-assistido'


class MotorFalso(BaseHTTPRequestHandler):
    cenario = {}
    recebidos = []  # memória do teste apenas
    metodos = []

    def log_message(self, *args):
        pass

    def do_POST(self):
        corpo = self.rfile.read(int(self.headers.get('Content-Length', 0)))
        MotorFalso.recebidos.append((self.path, corpo))
        self._responder()

    def do_GET(self):
        MotorFalso.recebidos.append((self.path, None))
        MotorFalso.metodos.append((self.command, self.headers.get('Content-Length')))
        self._responder()

    def _responder(self):
        c = MotorFalso.cenario
        time.sleep(c.get('atraso', 0))
        self.send_response(c.get('status', 200))
        for nome, valor in c.get('cabecalhos', {'Content-Type': 'application/json'}).items():
            self.send_header(nome, valor)
        dados = c.get('corpo', b'{}')
        self.send_header('Content-Length', str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)


def chamar(app, metodo, caminho, corpo=b'', cabecalhos=None):
    """Driver ASGI mínimo (evita dependência extra só para testes)."""
    cabecalhos = {'host': '127.0.0.1:8000', **(cabecalhos or {})}
    if corpo:
        cabecalhos.setdefault('content-length', str(len(corpo)))
    caminho, _, query = caminho.partition('?')
    escopo = {'type': 'http', 'asgi': {'version': '3.0'}, 'http_version': '1.1',
              'method': metodo, 'scheme': 'http', 'path': caminho, 'raw_path': caminho.encode(),
              'query_string': query.encode(), 'root_path': '', 'client': ('127.0.0.1', 50000),
              'server': ('127.0.0.1', 8000),
              'headers': [(k.lower().encode(), v.encode()) for k, v in cabecalhos.items()]}
    saida = {'status': None, 'headers': {}, 'corpo': b''}

    async def executar():
        fim = asyncio.Event()
        entregue = False

        async def receive():
            nonlocal entregue
            if not entregue:
                entregue = True
                return {'type': 'http.request', 'body': corpo, 'more_body': False}
            await fim.wait()
            return {'type': 'http.disconnect'}

        async def send(msg):
            if msg['type'] == 'http.response.start':
                saida['status'] = msg['status']
                saida['headers'] = {k.decode().lower(): v.decode() for k, v in msg['headers']}
            elif msg['type'] == 'http.response.body':
                saida['corpo'] += msg.get('body', b'')
                if not msg.get('more_body'):
                    fim.set()

        await app(escopo, receive, send)

    asyncio.run(executar())
    return saida


# Forma inspirada no contrato do smoke F0; valores literais, não calculados aqui.
REGULAR_PARCIAL = b'''{"objetos": [
  {"nObj": 1, "estadoItem": "CALCULO_SIMULADO",
   "tribCalc": {"IBSCBS": {"gIBSCBS": {"vBC": 165.00, "gCBS": {"vCBS": 14.52}}}}},
  {"nObj": 2, "estadoItem": "INCONSISTENCIA_ENTRADA",
   "erros": [{"code": "REG-011", "pointer": "#/itens/1/ncm", "message": "texto upstream"}]}
 ],
 "total": {"tribCalc": {"IBSCBSTot": {"gCBS": {"vCBS": 56.76}}}}}'''


@unittest.skipUnless(FASTAPI, 'PENDENTE: fastapi/starlette ausentes; instalar app/requirements.txt')
class ApiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.servidor = ThreadingHTTPServer(('127.0.0.1', 0), MotorFalso)
        threading.Thread(target=cls.servidor.serve_forever, daemon=True).start()
        base = f'http://127.0.0.1:{cls.servidor.server_address[1]}'
        cls.config = Config.from_env({'APURADOR_REGULAR_URL': base, 'APURADOR_SIMPLES_URL': base,
                                      'APURADOR_TIMEOUT_S': '0.5', 'APURADOR_MAX_RESPOSTA': '4096',
                                      'APURADOR_MAX_REQUISICAO': '2048'})
        cls.app = criar_app(cls.config)

    @classmethod
    def tearDownClass(cls):
        cls.servidor.shutdown()
        cls.servidor.server_close()

    def setUp(self):
        MotorFalso.cenario = {}
        MotorFalso.recebidos.clear()
        MotorFalso.metodos.clear()

    def simular(self, corpo, regime='regular', tipo='application/json'):
        r = chamar(self.app, 'POST', f'/api/simular/{regime}', corpo, {'content-type': tipo})
        return r, json.loads(r['corpo']) if r['corpo'] else None

    def assertErro(self, r, dados, status, codigo):
        self.assertEqual(r['status'], status)
        self.assertEqual(dados['erro']['codigo'], codigo)

    def test_200_com_inconsistencia_nao_e_sucesso(self):
        MotorFalso.cenario = {'corpo': REGULAR_PARCIAL, 'cabecalhos': {
            'Content-Type': 'application/json', 'Warning': '199 - "teste\x01"'}}
        r, d = self.simular(b'{"itens": []}')
        self.assertEqual(r['status'], 200)
        self.assertEqual(d['resumo']['situacao'], 'parcial')
        self.assertEqual(d['resumo']['itens_com_problema'], 1)
        itens = d['resposta']['objetos']
        self.assertEqual(itens[0]['tribCalc']['IBSCBS']['gIBSCBS']['vBC'], '165.00')
        self.assertEqual(itens[0]['tribCalc']['IBSCBS']['gIBSCBS']['gCBS']['vCBS'], '14.52')
        self.assertEqual(d['resposta']['total']['tribCalc']['IBSCBSTot']['gCBS']['vCBS'], '56.76')
        self.assertEqual(itens[1]['erros'][0],
                         {'code': 'REG-011', 'pointer': '#/itens/1/ncm', 'message': 'texto upstream'})
        self.assertEqual(itens[0]['nObj'], 1)
        aviso = d['upstream']['cabecalhos_aviso'][0]
        self.assertEqual(aviso['nome'].lower(), 'warning')
        self.assertNotIn('\x01', aviso['valor'])
        self.assertEqual(d['motor']['versao'], '1.7.2')
        self.assertIn('não verificado', d['motor']['origem_versao'])
        self.assertEqual(MotorFalso.recebidos[0][0], ROTA_REGULAR)

    def test_corpo_repassado_byte_a_byte(self):
        MotorFalso.cenario = {'corpo': b'{"objetos": [{"nObj": 1, "estadoItem": "CALCULADO"}]}'}
        original = b'{ "baseCalculo": 100.10,\n "x": 1000.00 }'
        r, d = self.simular(original, 'simples')
        self.assertEqual(MotorFalso.recebidos, [(ROTA_SIMPLES, original)])
        self.assertEqual(d['resumo']['situacao'], 'calculado')
        self.assertEqual(d['motor']['versao'], '1.0.2')

    def test_proxy_de_ambiente_ignorado(self):
        MotorFalso.cenario = {'corpo': b'{"objetos": []}'}
        antigo = {k: os.environ.get(k) for k in ('HTTP_PROXY', 'http_proxy')}
        os.environ.update({'HTTP_PROXY': 'http://127.0.0.1:9', 'http_proxy': 'http://127.0.0.1:9'})
        try:
            r, d = self.simular(b'{}')
        finally:
            for k, v in antigo.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v
        self.assertEqual(r['status'], 200)
        self.assertEqual(d['resumo']['situacao'], 'sem_itens')

    def test_erro_http_upstream_preservado(self):
        MotorFalso.cenario = {'status': 400, 'corpo': b'{"erros": [{"code": "VAL-001", "pointer": "#/data"}]}',
                              'cabecalhos': {'Content-Type': 'application/problem+json'}}
        r, d = self.simular(b'{}')
        self.assertEqual(r['status'], 200)
        self.assertEqual(d['upstream']['status'], 400)
        self.assertEqual(d['resumo']['situacao'], 'rejeitado')
        self.assertEqual(d['resposta']['erros'][0]['code'], 'VAL-001')

    def test_erro_http_upstream_sem_json(self):
        MotorFalso.cenario = {'status': 500, 'corpo': b'<html>stack</html>',
                              'cabecalhos': {'Content-Type': 'text/html'}}
        r, d = self.simular(b'{}')
        self.assertEqual(d['resumo']['situacao'], 'rejeitado')
        self.assertIsNone(d['resposta'])
        self.assertNotIn(b'stack', r['corpo'])

    def test_200_sem_json_e_502(self):
        MotorFalso.cenario = {'corpo': b'ok', 'cabecalhos': {'Content-Type': 'text/plain'}}
        r, d = self.simular(b'{}')
        self.assertErro(r, d, 502, 'APURADOR-RESPOSTA_INVALIDA')

    def test_redirecionamento_recusado(self):
        MotorFalso.cenario = {'status': 307, 'corpo': b'',
                              'cabecalhos': {'Location': ROTA_SIMPLES}}
        r, d = self.simular(b'{}')
        self.assertErro(r, d, 502, 'APURADOR-REDIRECIONAMENTO_RECUSADO')
        self.assertEqual([p for p, _ in MotorFalso.recebidos], [ROTA_REGULAR])

    def test_resposta_acima_do_limite(self):
        MotorFalso.cenario = {'corpo': b'{"x": "' + b'a' * 5000 + b'"}'}
        r, d = self.simular(b'{}')
        self.assertErro(r, d, 502, 'APURADOR-RESPOSTA_EXCEDE_LIMITE')

    def test_tempo_esgotado(self):
        MotorFalso.cenario = {'atraso': 1.2, 'corpo': b'{}'}
        r, d = self.simular(b'{}')
        self.assertErro(r, d, 504, 'APURADOR-TEMPO_ESGOTADO')

    def test_requisicao_acima_do_limite(self):
        r, d = self.simular(b'{"x": "' + b'a' * 3000 + b'"}')
        self.assertErro(r, d, 413, 'APURADOR-REQUISICAO_EXCEDE_LIMITE')
        self.assertEqual(MotorFalso.recebidos, [])

    def test_entrada_invalida_nao_chega_ao_motor_nem_ecoa(self):
        for corpo, codigo in [(b'{"cpf": "SEGREDO123"', 'APURADOR-JSON_INVALIDO'),
                              (b'{"v": NaN}', 'APURADOR-JSON_INVALIDO'),
                              (b'["SEGREDO123"]', 'APURADOR-JSON_NAO_OBJETO')]:
            r, d = self.simular(corpo)
            self.assertErro(r, d, 422, codigo)
            self.assertNotIn(b'SEGREDO123', r['corpo'])
        r, d = self.simular(b'{}', tipo='text/plain')
        self.assertErro(r, d, 415, 'APURADOR-TIPO_NAO_SUPORTADO')
        self.assertEqual(MotorFalso.recebidos, [])

    def test_regime_desconhecido(self):
        for regime in ['danfse', '..', 'http:']:
            r, d = self.simular(b'{}', regime)
            self.assertEqual(r['status'], 404)
        self.assertEqual(MotorFalso.recebidos, [])

    def test_motor_indisponivel_sanitizado(self):
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            porta = s.getsockname()[1]
        cfg = Config.from_env({'APURADOR_REGULAR_URL': f'http://127.0.0.1:{porta}',
                               'APURADOR_SIMPLES_URL': f'http://127.0.0.1:{porta}'})
        r = chamar(criar_app(cfg), 'POST', '/api/simular/regular', b'{}',
                   {'content-type': 'application/json'})
        d = json.loads(r['corpo'])
        self.assertErro(r, d, 502, 'APURADOR-MOTOR_INDISPONIVEL')
        self.assertNotIn(str(porta).encode(), r['corpo'])
        self.assertNotIn(b'127.0.0.1', r['corpo'])

    def test_exemplos_versoes_e_cabecalhos(self):
        for regime in ['regular', 'simples']:
            r = chamar(self.app, 'GET', f'/api/exemplos/{regime}')
            self.assertEqual(r['corpo'], (RAIZ / 'tests/fixtures' / f'{regime}.json').read_bytes())
            self.assertEqual(r['headers']['cache-control'], 'no-store')
            self.assertIn("default-src 'self'", r['headers']['content-security-policy'])
        r = chamar(self.app, 'GET', '/api/versoes')
        lock = json.loads((RAIZ / 'upstream/versions.lock').read_text())
        esperado = {c['versao']: c['commit'] for c in lock['componentes']}
        for m in json.loads(r['corpo'])['motores']:
            self.assertEqual(esperado[m['versao']], m['commit'])
            self.assertIn('versions.lock', m['origem_versao'])

    def test_host_nao_confiavel(self):
        r = chamar(self.app, 'GET', '/api/saude', cabecalhos={'host': 'atacante.example'})
        self.assertEqual(r['status'], 400)

    def test_config_restrita(self):
        for valor in ['ftp://x', 'http://u:p@x', 'http://x/outra', 'http://x?a=1', 'http://x#f',
                      'file:///etc/passwd', 'x', 'http://x:99999']:
            with self.assertRaises(ValueError):
                Config.from_env({'APURADOR_REGULAR_URL': valor})
        with self.assertRaises(ValueError):
            Config.from_env({'APURADOR_HOSTS': '*'})
        with self.assertRaises(ValueError):
            Config.from_env({'APURADOR_TIMEOUT_S': '0'})
        self.assertEqual(Config.from_env({'APURADOR_REGULAR_URL': 'http://regular:8080/'}).regular_url,
                         'http://regular:8080')

    # ---- Consulta pontual (dados abertos do Regular) ----

    def consultar(self, tipo, query='', app=None):
        r = chamar(app or self.app, 'GET', f'/api/consultas/{tipo}' + (f'?{query}' if query else ''))
        return r, json.loads(r['corpo']) if r['corpo'] else None

    def test_consulta_transporte_e_envelope(self):
        # Forma do DTO desconhecida: campos arbitrários, só para conferir transporte.
        MotorFalso.cenario = {'corpo': b'{"campoQualquer": "02013000", "valor": 10.50, "lista": [1, "x"]}',
                              'cabecalhos': {'Content-Type': 'application/json',
                                             'Warning': '199 - "dados simulados\x02"'}}
        casos = [
            ('ncm', 'codigo=02013000&data=2027-03-10',
             '/api/calculadora/dados-abertos/ncm?ncm=02013000&data=2027-03-10', '02013000'),
            ('nbs', 'codigo=1.2201.12.00&data=2027-03-10',
             '/api/calculadora/dados-abertos/nbs?nbs=1.2201.12.00&data=2027-03-10', '1.2201.12.00'),
            ('cclasstrib-cbs-ibs', 'data=2027-03-10&codigo=000001',
             '/api/calculadora/dados-abertos/classificacoes-tributarias/cbs-ibs/class-trib/000001?data=2027-03-10',
             '000001'),
        ]
        for tipo, query, destino, codigo in casos:
            MotorFalso.recebidos.clear()
            MotorFalso.metodos.clear()
            r, d = self.consultar(tipo, query)
            self.assertEqual(r['status'], 200, tipo)
            self.assertEqual(MotorFalso.recebidos, [(destino, None)])
            self.assertEqual(MotorFalso.metodos[0], ('GET', None))  # sem corpo
            self.assertEqual(d['tipo'], tipo)
            self.assertEqual(d['codigo'], codigo)  # zeros à esquerda intactos
            self.assertEqual(d['data'], '2027-03-10')
            self.assertEqual(d['situacao'], 'encontrado')
            self.assertEqual(d['resposta'], {'campoQualquer': '02013000', 'valor': '10.50', 'lista': [1, 'x']})
            self.assertEqual(d['motor']['versao'], '1.7.2')
            self.assertEqual(d['motor']['componente'], 'calculadora-rtc-regime-regular')
            self.assertIn('não verificado', d['motor']['origem_versao'])
            self.assertNotIn('?', d['upstream']['rota'])
            self.assertEqual(d['upstream']['status'], 200)
            self.assertNotIn('\x02', d['upstream']['cabecalhos_aviso'][0]['valor'])
            self.assertIn('nada é aplicado', d['aviso'])
            self.assertEqual(r['headers']['cache-control'], 'no-store')
            self.assertNotIn(b'127.0.0.1', r['corpo'])

    def test_consulta_parametros_codificados_pelo_servidor(self):
        MotorFalso.cenario = {'corpo': b'{"a": 1}'}
        # Navegador manda percent-encoding; o adaptador decodifica, valida e recodifica.
        r, d = self.consultar('ncm', 'codigo=%30%32%30%31&data=2027%2D03%2D10')
        self.assertEqual(r['status'], 200)
        self.assertEqual(MotorFalso.recebidos[0][0], '/api/calculadora/dados-abertos/ncm?ncm=0201&data=2027-03-10')
        self.assertEqual(d['codigo'], '0201')

    def test_consulta_entrada_invalida_nao_chega_ao_motor(self):
        casos = [
            ('', 422, 'APURADOR-CODIGO_AUSENTE'),
            ('data=2027-03-10', 422, 'APURADOR-CODIGO_AUSENTE'),
            ('codigo=22030000', 422, 'APURADOR-DATA_AUSENTE'),
            ('codigo=22030000&data=', 422, 'APURADOR-DATA_AUSENTE'),
            ('codigo=22030000&data=10%2F03%2F2027', 422, 'APURADOR-DATA_INVALIDA'),
            ('codigo=22030000&data=2027-02-30', 422, 'APURADOR-DATA_INVALIDA'),
            ('codigo=SEGREDO123&data=2027-03-10', 422, 'APURADOR-CODIGO_INVALIDO'),
            ('codigo=%2E%2E&data=2027-03-10', 422, 'APURADOR-CODIGO_INVALIDO'),
            ('codigo=2203%2F0000&data=2027-03-10', 422, 'APURADOR-CODIGO_INVALIDO'),
            ('codigo=+22030000&data=2027-03-10', 422, 'APURADOR-CODIGO_INVALIDO'),
            ('codigo=http%3A%2F%2Fatacante.example&data=2027-03-10', 422, 'APURADOR-CODIGO_INVALIDO'),
            ('codigo=1&codigo=2&data=2027-03-10', 400, 'APURADOR-PARAMETRO_REPETIDO'),
            ('codigo=1&data=2027-03-10&data=2027-03-11', 400, 'APURADOR-PARAMETRO_REPETIDO'),
        ]
        for tipo in ('ncm', 'nbs', 'cclasstrib-cbs-ibs'):
            for query, status, codigo in casos:
                r, d = self.consultar(tipo, query)
                self.assertErro(r, d, status, codigo)
                self.assertNotIn(b'SEGREDO', r['corpo'])
                self.assertNotIn(b'atacante', r['corpo'])
        r, d = self.consultar('cclasstrib-cbs-ibs', 'codigo=000.01&data=2027-03-10')
        self.assertErro(r, d, 422, 'APURADOR-CODIGO_INVALIDO')
        self.assertEqual(MotorFalso.recebidos, [])

    def test_consulta_tipo_fora_do_escopo(self):
        for tipo in ['is', 'aliquotas', 'ncm-vigentes', 'NCM', '..', 'http:', 'classificacoes-tributarias']:
            r, d = self.consultar(tipo, 'codigo=000001&data=2027-03-10')
            self.assertEqual(r['status'], 404, tipo)
        r = chamar(self.app, 'POST', '/api/consultas/ncm?codigo=1&data=2027-03-10', b'{}',
                   {'content-type': 'application/json'})
        self.assertEqual(r['status'], 405)
        self.assertEqual(MotorFalso.recebidos, [])

    def test_consulta_nao_encontrado_e_sem_dados(self):
        MotorFalso.cenario = {'status': 404, 'corpo': b'{"erros": [{"code": "X-404"}]}',
                              'cabecalhos': {'Content-Type': 'application/problem+json'}}
        r, d = self.consultar('cclasstrib-cbs-ibs', 'codigo=999999&data=2027-03-10')
        self.assertEqual(r['status'], 200)
        self.assertEqual((d['situacao'], d['upstream']['status']), ('nao_encontrado', 404))
        self.assertEqual(d['resposta']['erros'][0]['code'], 'X-404')

        MotorFalso.cenario = {'status': 404, 'corpo': b'<html>stack</html>', 'cabecalhos': {'Content-Type': 'text/html'}}
        r, d = self.consultar('ncm', 'codigo=99999999&data=2027-03-10')
        self.assertEqual((d['situacao'], d['resposta']), ('nao_encontrado', None))
        self.assertNotIn(b'stack', r['corpo'])

        for corpo in (b'', b'null', b'[]', b'{}'):
            MotorFalso.cenario = {'corpo': corpo}
            r, d = self.consultar('nbs', 'codigo=122011200&data=2027-03-10')
            self.assertEqual((r['status'], d['situacao']), (200, 'sem_dados'), corpo)

    def test_consulta_recusa_e_falha_do_motor(self):
        MotorFalso.cenario = {'status': 400, 'corpo': b'{"mensagem": "texto upstream"}'}
        r, d = self.consultar('ncm', 'codigo=22030000&data=2027-03-10')
        self.assertEqual((d['situacao'], d['resposta']['mensagem']), ('recusado', 'texto upstream'))
        MotorFalso.cenario = {'status': 500, 'corpo': b'<html>stack</html>', 'cabecalhos': {'Content-Type': 'text/html'}}
        r, d = self.consultar('ncm', 'codigo=22030000&data=2027-03-10')
        self.assertEqual((d['situacao'], d['resposta']), ('falha_motor', None))
        self.assertNotIn(b'stack', r['corpo'])

    def test_consulta_erros_de_transporte(self):
        q = 'codigo=22030000&data=2027-03-10'
        MotorFalso.cenario = {'corpo': b'ok', 'cabecalhos': {'Content-Type': 'text/plain'}}
        self.assertErro(*self.consultar('ncm', q), 502, 'APURADOR-RESPOSTA_INVALIDA')
        MotorFalso.cenario = {'status': 302, 'corpo': b'', 'cabecalhos': {'Location': 'http://atacante.example/'}}
        self.assertErro(*self.consultar('ncm', q), 502, 'APURADOR-REDIRECIONAMENTO_RECUSADO')
        MotorFalso.cenario = {'corpo': b'{"x": "' + b'a' * 5000 + b'"}'}
        self.assertErro(*self.consultar('ncm', q), 502, 'APURADOR-RESPOSTA_EXCEDE_LIMITE')
        MotorFalso.cenario = {'atraso': 1.2, 'corpo': b'{}'}
        self.assertErro(*self.consultar('ncm', q), 504, 'APURADOR-TEMPO_ESGOTADO')

    def test_consulta_motor_indisponivel_sanitizado(self):
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            porta = s.getsockname()[1]
        cfg = Config.from_env({'APURADOR_REGULAR_URL': f'http://127.0.0.1:{porta}',
                               'APURADOR_SIMPLES_URL': f'http://127.0.0.1:{porta}'})
        r, d = self.consultar('cclasstrib-cbs-ibs', 'codigo=000001&data=2027-03-10', app=criar_app(cfg))
        self.assertErro(r, d, 502, 'APURADOR-MOTOR_INDISPONIVEL')
        self.assertNotIn(str(porta).encode(), r['corpo'])
        self.assertNotIn(b'127.0.0.1', r['corpo'])
        self.assertNotIn(b'000001', r['corpo'])


if __name__ == '__main__':
    unittest.main()
