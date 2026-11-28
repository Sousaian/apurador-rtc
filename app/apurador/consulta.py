"""Consulta pontual de códigos nos dados abertos do motor Regular. Somente stdlib.

Tipos e rotas fixos no código, conferidos no `DadosAbertosController` do Regular
1.7.2 (`@RequestMapping("calculadora/dados-abertos")`):

- NCM → `GET /ncm?ncm=&data=`
- NBS → `GET /nbs?nbs=&data=`
- cClassTrib CBS/IBS → `GET /classificacoes-tributarias/cbs-ibs/class-trib/{cClassTrib}?data=`

O prefixo `/api` é o mesmo das rotas de cálculo conferidas no F0; para estas rotas
ele é inferido, não executado neste checkout (ver docs/consulta.md).

Validação só de formato e transporte (nunca regra fiscal): código como texto exato,
sem normalizar nem remover zeros à esquerda; data obrigatória em AAAA-MM-DD, sem
default. Campos do retorno não são interpretados."""
import re
from datetime import date
from urllib.parse import quote, urlencode

PREFIXO = '/api/calculadora/dados-abertos'
MAX_CODIGO = 20  # limite de transporte, não tamanho fiscal do código
_DATA = re.compile(r'[0-9]{4}-[0-9]{2}-[0-9]{2}')

AVISO = ('Consulta informativa aos dados abertos do motor local na versão fixada. '
         'Não é recomendação nem enquadramento fiscal; nada é aplicado à operação.')

# `parametro` None → código vai no caminho (somente dígitos, nunca segmento com ponto).
TIPOS = {
    'ncm': {
        'nome': 'NCM',
        'rota': PREFIXO + '/ncm',
        'parametro': 'ncm',
        'formato': re.compile(r'[0-9][0-9.]*'),
        'ajuda': 'dígitos, podendo conter pontos',
    },
    'nbs': {
        'nome': 'NBS',
        'rota': PREFIXO + '/nbs',
        'parametro': 'nbs',
        'formato': re.compile(r'[0-9][0-9.]*'),
        'ajuda': 'dígitos, podendo conter pontos',
    },
    'cclasstrib-cbs-ibs': {
        'nome': 'cClassTrib (CBS/IBS)',
        'rota': PREFIXO + '/classificacoes-tributarias/cbs-ibs/class-trib/{cClassTrib}',
        'parametro': None,
        'formato': re.compile(r'[0-9]+'),
        'ajuda': 'somente dígitos',
    },
}


class EntradaInvalida(ValueError):
    def __init__(self, status, codigo, mensagem):
        super().__init__(codigo)
        self.status = status
        self.codigo = codigo
        self.mensagem = mensagem


def _unico(valores, nome):
    if len(valores) > 1:
        raise EntradaInvalida(400, 'APURADOR-PARAMETRO_REPETIDO', f'Informe "{nome}" uma única vez.')
    if not valores or valores[0] == '':
        raise EntradaInvalida(422, f'APURADOR-{nome.upper()}_AUSENTE', f'Informe "{nome}".')
    return valores[0]


def validar_codigo(tipo, valores):
    """Mensagens nunca ecoam o valor recebido."""
    definicao = TIPOS[tipo]
    codigo = _unico(valores, 'codigo')
    if len(codigo) > MAX_CODIGO or not definicao['formato'].fullmatch(codigo):
        raise EntradaInvalida(422, 'APURADOR-CODIGO_INVALIDO',
                              f'Código {definicao["nome"]} inválido: use {definicao["ajuda"]}, '
                              f'até {MAX_CODIGO} caracteres, sem espaços.')
    return codigo


def validar_data(valores):
    texto = _unico(valores, 'data')
    if not _DATA.fullmatch(texto):
        raise EntradaInvalida(422, 'APURADOR-DATA_INVALIDA', 'Informe a data no formato AAAA-MM-DD.')
    try:
        date.fromisoformat(texto)
    except ValueError:
        raise EntradaInvalida(422, 'APURADOR-DATA_INVALIDA', 'Data inexistente no calendário.') from None
    return texto


def caminho(tipo, codigo, data):
    """Caminho upstream relativo à origem do motor. Parâmetros sempre codificados."""
    definicao = TIPOS[tipo]
    if definicao['parametro']:
        return definicao['rota'] + '?' + urlencode({definicao['parametro']: codigo, 'data': data})
    return (definicao['rota'].replace('{cClassTrib}', quote(codigo, safe=''))
            + '?' + urlencode({'data': data}))


def _vazio(dados):
    return dados is None or dados == {} or dados == []


def situacao(status, dados):
    """Só descreve o que o motor respondeu; não decide aplicabilidade fiscal.
    `dados` é o JSON já lido (None para corpo vazio ou JSON null)."""
    if 200 <= status < 300:
        return 'sem_dados' if _vazio(dados) else 'encontrado'
    if status == 404:
        return 'nao_encontrado'
    if 400 <= status < 500:
        return 'recusado'
    return 'falha_motor'
