"""Leitura decimal e classificação de estado. Somente stdlib.

Não calcula tributos: apenas preserva números upstream sem float binário e
classifica os estados por item que o próprio motor declarou."""
import json
from decimal import Decimal

ESTADOS_COM_CALCULO = frozenset({'CALCULADO', 'CALCULO_SIMULADO'})
INTEIRO_SEGURO = 2 ** 53 - 1
PROFUNDIDADE_MAXIMA = 64


class JsonInvalido(ValueError):
    pass


def _rejeitar_constante(_):
    raise JsonInvalido('constante não-JSON')


def carregar_json(corpo):
    """Números não inteiros viram Decimal; NaN/Infinity são recusados."""
    try:
        return json.loads(corpo.decode('utf-8'), parse_float=Decimal, parse_constant=_rejeitar_constante)
    except (ValueError, RecursionError):
        raise JsonInvalido('JSON inválido') from None


def para_transporte(valor, profundidade=0):
    """Decimal → string com o texto exato do motor (ex.: '1000.00').
    Inteiros fora da faixa exata do JavaScript também viram string."""
    if profundidade > PROFUNDIDADE_MAXIMA:
        raise JsonInvalido('profundidade excessiva')
    if valor is None or isinstance(valor, (bool, str)):
        return valor
    if isinstance(valor, int):
        return valor if abs(valor) <= INTEIRO_SEGURO else str(valor)
    if isinstance(valor, Decimal):
        return str(valor)
    if isinstance(valor, list):
        return [para_transporte(v, profundidade + 1) for v in valor]
    if isinstance(valor, dict):
        return {k: para_transporte(v, profundidade + 1) for k, v in valor.items()}
    raise JsonInvalido('tipo inesperado')


def resumir(resposta, status, avisos):
    """Situação do conjunto. HTTP 200 não basta: cada item precisa de estado
    com cálculo e nenhum erro. Precedência: rejeitado > sem_itens > falha >
    parcial > simulado > calculado."""
    objetos = resposta.get('objetos') if isinstance(resposta, dict) else None
    itens = objetos if isinstance(objetos, list) else []
    por_estado, com_calculo, com_problema, simulados = {}, 0, 0, 0
    for item in itens:
        item = item if isinstance(item, dict) else {}
        estado = item.get('estadoItem')
        chave = estado if isinstance(estado, str) else 'SEM_ESTADO'
        por_estado[chave] = por_estado.get(chave, 0) + 1
        if estado in ESTADOS_COM_CALCULO and not item.get('erros'):
            com_calculo += 1
            simulados += estado == 'CALCULO_SIMULADO'
        else:
            com_problema += 1
    if not 200 <= status < 300:
        situacao = 'rejeitado'
    elif not itens:
        situacao = 'sem_itens'
    elif com_calculo == 0:
        situacao = 'falha'
    elif com_problema:
        situacao = 'parcial'
    elif simulados or avisos:
        situacao = 'simulado'
    else:
        situacao = 'calculado'
    return {
        'situacao': situacao,
        'itens': len(itens),
        'itens_com_calculo': com_calculo,
        'itens_com_problema': com_problema,
        'por_estado': por_estado,
        'cabecalho_aviso_presente': bool(avisos),
    }
