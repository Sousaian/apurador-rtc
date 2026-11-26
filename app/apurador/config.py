"""Configuração restrita ao ambiente do servidor. O navegador nunca escolhe URI."""
import os
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

RAIZ = Path(__file__).resolve().parents[2]


def validar_base(nome, valor):
    """Aceita somente http(s)://host[:porta], sem credenciais, caminho, query ou fragmento."""
    try:
        partes = urlsplit(valor)
        partes.port  # porta inválida levanta ValueError
    except ValueError:
        raise ValueError(f'{nome}: URL inválida') from None
    if partes.scheme not in ('http', 'https') or not partes.hostname:
        raise ValueError(f'{nome}: use http(s)://host[:porta]')
    if partes.username is not None or partes.password is not None:
        raise ValueError(f'{nome}: credenciais na URL não são aceitas')
    if partes.path not in ('', '/') or partes.query or partes.fragment:
        raise ValueError(f'{nome}: informe só a origem; a rota é fixa no código')
    return f'{partes.scheme}://{partes.netloc}'


def _numero(env, nome, padrao, minimo, maximo, tipo):
    bruto = env.get(nome)
    if bruto in (None, ''):
        return padrao
    try:
        valor = tipo(bruto)
    except ValueError:
        raise ValueError(f'{nome}: número inválido') from None
    if not minimo <= valor <= maximo:
        raise ValueError(f'{nome}: fora do intervalo {minimo}..{maximo}')
    return valor


@dataclass(frozen=True)
class Config:
    regular_url: str
    simples_url: str
    timeout_s: float = 30.0
    max_requisicao: int = 256 * 1024
    max_resposta: int = 4 * 1024 * 1024
    hosts: tuple = ('127.0.0.1', 'localhost')

    @classmethod
    def from_env(cls, env=None):
        env = os.environ if env is None else env
        hosts = tuple(h.strip() for h in env.get('APURADOR_HOSTS', '127.0.0.1,localhost').split(',') if h.strip())
        if not hosts or '*' in hosts:
            raise ValueError('APURADOR_HOSTS: informe hosts explícitos')
        return cls(
            regular_url=validar_base('APURADOR_REGULAR_URL', env.get('APURADOR_REGULAR_URL', 'http://regular:8080')),
            simples_url=validar_base('APURADOR_SIMPLES_URL', env.get('APURADOR_SIMPLES_URL', 'http://simples:8082')),
            timeout_s=_numero(env, 'APURADOR_TIMEOUT_S', 30.0, 0.1, 120.0, float),
            max_requisicao=_numero(env, 'APURADOR_MAX_REQUISICAO', 256 * 1024, 1024, 2 * 1024 * 1024, int),
            max_resposta=_numero(env, 'APURADOR_MAX_RESPOSTA', 4 * 1024 * 1024, 1024, 16 * 1024 * 1024, int),
            hosts=hosts,
        )
