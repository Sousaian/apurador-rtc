"""FastAPI: UI estática e API no mesmo origin. Sem autenticação, banco ou histórico.

Execução: uvicorn --app-dir app --factory apurador.main:criar_app
Nenhum corpo de requisição/resposta é registrado ou armazenado."""
import json

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import consulta, resultado, upstream
from .config import RAIZ, Config

# Mapeamento fixo regime → motor/rota. Rotas conferidas em scripts/f0_smoke.py e docs/f0.md.
MOTORES = {
    'regular': {
        'atributo': 'regular_url',
        'rota': '/api/calculadora/observabilidade/regime-geral',
        'exemplo': 'regular.json',
        'componente': 'calculadora-rtc-regime-regular',
        'nome': 'Regime regular',
    },
    'simples': {
        'atributo': 'simples_url',
        'rota': '/api/calculadora/observabilidade/simples-nacional/nao-assistido',
        'exemplo': 'simples.json',
        'componente': 'calculadora-rtc-simples-nacional',
        'nome': 'Simples Nacional',
    },
}
ORIGEM_VERSAO = 'pin declarado em upstream/versions.lock; não verificado no motor em execução'
AVISO = ('Simulação local com motor upstream e exemplo sintético. '
         'Não é apuração oficial, homologação fiscal nem resultado definitivo.')
TIPOS_JSON = ('application/json', 'application/problem+json')

CSP = ("default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; "
       "font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; "
       "form-action 'self'; frame-ancestors 'none'")
SEGURANCA = [
    (b'content-security-policy', CSP.encode()),
    (b'x-content-type-options', b'nosniff'),
    (b'referrer-policy', b'no-referrer'),
    (b'x-frame-options', b'DENY'),
    (b'cross-origin-opener-policy', b'same-origin'),
    (b'cross-origin-resource-policy', b'same-origin'),
]


class Cabecalhos:
    """ASGI puro: cabeçalhos de segurança; API sem cache."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            return await self.app(scope, receive, send)
        api = scope['path'].startswith('/api/')

        async def enviar(mensagem):
            if mensagem['type'] == 'http.response.start':
                extras = list(SEGURANCA)
                if api:
                    extras.append((b'cache-control', b'no-store'))
                mensagem = {**mensagem, 'headers': [*mensagem.get('headers', []), *extras]}
            await send(mensagem)

        await self.app(scope, receive, enviar)


def erro(status, codigo, mensagem):
    return JSONResponse({'erro': {'codigo': codigo, 'mensagem': mensagem}}, status_code=status)


def _carregar_pins():
    dados = json.loads((RAIZ / 'upstream' / 'versions.lock').read_text('utf-8'))
    pins = {}
    for c in dados['componentes']:
        nome = c['repositorio'].rstrip('/').rsplit('/', 1)[-1]
        pins[nome] = {'componente': nome, 'versao': c['versao'], 'commit': c['commit'],
                      'pre_release': c['pre_release'], 'origem_versao': ORIGEM_VERSAO}
    return pins


def criar_app(config=None):
    config = config or Config.from_env()
    pins = _carregar_pins()
    for m in MOTORES.values():
        if m['componente'] not in pins:
            raise RuntimeError('pin ausente em upstream/versions.lock')
    exemplos = {r: (RAIZ / 'tests' / 'fixtures' / m['exemplo']).read_bytes() for r, m in MOTORES.items()}

    app = FastAPI(title='Apurador RTC — simulador local', docs_url=None, redoc_url=None, openapi_url=None)

    @app.exception_handler(Exception)
    async def _falha_interna(_request, _exc):
        return erro(500, 'APURADOR-FALHA_INTERNA', 'Falha interna do adaptador.')

    @app.get('/api/saude')
    def saude():
        return {'status': 'ok', 'escopo': 'somente o adaptador; não verifica os motores'}

    @app.get('/api/versoes')
    def versoes():
        return {'motores': [{**pins[m['componente']], 'regime': r, 'nome': m['nome']}
                            for r, m in MOTORES.items()]}

    @app.get('/api/exemplos/{regime}')
    def exemplo(regime: str):
        if regime not in exemplos:
            return erro(404, 'APURADOR-REGIME_DESCONHECIDO', 'Regime não disponível.')
        return Response(exemplos[regime], media_type='application/json')

    @app.post('/api/simular/{regime}')
    async def simular(regime: str, request: Request):
        motor = MOTORES.get(regime)
        if motor is None:
            return erro(404, 'APURADOR-REGIME_DESCONHECIDO', 'Regime não disponível.')
        tipo = request.headers.get('content-type', '').split(';', 1)[0].strip().lower()
        if tipo != 'application/json':
            return erro(415, 'APURADOR-TIPO_NAO_SUPORTADO', 'Envie a operação como application/json.')
        try:
            declarado = int(request.headers.get('content-length') or 0)
        except ValueError:
            return erro(400, 'APURADOR-CABECALHO_INVALIDO', 'Content-Length inválido.')
        if declarado > config.max_requisicao:
            return erro(413, 'APURADOR-REQUISICAO_EXCEDE_LIMITE', 'Operação excede o limite configurado.')
        corpo = bytearray()
        async for parte in request.stream():
            corpo += parte
            if len(corpo) > config.max_requisicao:
                return erro(413, 'APURADOR-REQUISICAO_EXCEDE_LIMITE', 'Operação excede o limite configurado.')
        corpo = bytes(corpo)
        try:
            entrada = resultado.carregar_json(corpo)
        except resultado.JsonInvalido:
            return erro(422, 'APURADOR-JSON_INVALIDO', 'A operação não é JSON válido.')
        if not isinstance(entrada, dict):
            return erro(422, 'APURADOR-JSON_NAO_OBJETO', 'A operação deve ser um objeto JSON.')

        # Bytes originais seguem intactos: nenhum valor é reconvertido no caminho.
        url = getattr(config, motor['atributo']) + motor['rota']
        try:
            resp = await run_in_threadpool(upstream.enviar, url, corpo,
                                           timeout=config.timeout_s, limite=config.max_resposta)
        except upstream.ErroUpstream as e:
            return erro(e.status, e.codigo, e.mensagem)

        sucesso_http = 200 <= resp.status < 300
        dados = None
        if resp.corpo and resp.content_type in TIPOS_JSON:
            try:
                dados = resultado.carregar_json(resp.corpo)
                transporte = resultado.para_transporte(dados)
            except resultado.JsonInvalido:
                dados = None
        if dados is None:
            if sucesso_http:
                return erro(502, 'APURADOR-RESPOSTA_INVALIDA', 'O motor respondeu sem JSON válido.')
            transporte = None

        return JSONResponse({
            'regime': regime,
            'nome': motor['nome'],
            'aviso': AVISO,
            'motor': pins[motor['componente']],
            'upstream': {
                'status': resp.status,
                'rota': motor['rota'],
                'content_type': resp.content_type,
                'cabecalhos_aviso': resp.avisos,
            },
            'resumo': resultado.resumir(dados, resp.status, resp.avisos),
            'resposta': transporte,
        })

    @app.get('/api/consultas/{tipo}')
    async def consultar(tipo: str, request: Request):
        """Consulta pontual no Regular. Tipo e rota fixos; o navegador só envia
        `codigo` e `data`, validados e recodificados aqui. Nada é armazenado."""
        definicao = consulta.TIPOS.get(tipo)
        if definicao is None:
            return erro(404, 'APURADOR-CONSULTA_DESCONHECIDA', 'Tipo de consulta não disponível.')
        q = request.query_params
        try:
            codigo = consulta.validar_codigo(tipo, q.getlist('codigo'))
            data = consulta.validar_data(q.getlist('data'))
        except consulta.EntradaInvalida as e:
            return erro(e.status, e.codigo, e.mensagem)

        url = config.regular_url + consulta.caminho(tipo, codigo, data)
        try:
            resp = await run_in_threadpool(upstream.obter, url,
                                           timeout=config.timeout_s, limite=config.max_resposta)
        except upstream.ErroUpstream as e:
            return erro(e.status, e.codigo, e.mensagem)

        dados, json_valido = None, False
        if resp.corpo and resp.content_type in TIPOS_JSON:
            try:
                dados = resultado.para_transporte(resultado.carregar_json(resp.corpo))
                json_valido = True
            except resultado.JsonInvalido:
                dados = None
        if 200 <= resp.status < 300 and resp.corpo and not json_valido:
            return erro(502, 'APURADOR-RESPOSTA_INVALIDA', 'O motor respondeu sem JSON válido.')

        return JSONResponse({
            'tipo': tipo,
            'nome': definicao['nome'],
            'codigo': codigo,
            'data': data,
            'aviso': consulta.AVISO,
            'motor': pins[MOTORES['regular']['componente']],
            'upstream': {
                'status': resp.status,
                'rota': definicao['rota'],
                'content_type': resp.content_type,
                'cabecalhos_aviso': resp.avisos,
            },
            'situacao': consulta.situacao(resp.status, dados),
            'resposta': dados,
        })

    web = RAIZ / 'web' / 'dist'
    if (web / 'index.html').is_file():
        app.mount('/', StaticFiles(directory=web, html=True), name='web')
    else:
        @app.get('/')
        def sem_interface():
            return PlainTextResponse('Interface não compilada. Ver docs/simulador.md.', status_code=503)

    app.add_middleware(TrustedHostMiddleware, allowed_hosts=list(config.hosts))
    app.add_middleware(Cabecalhos)
    return app
