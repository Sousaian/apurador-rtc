"""Cliente HTTP mínimo para os motores. Sem proxy de ambiente, sem redirecionamento,
com prazo total e limite de bytes. Nunca registra nem guarda corpos."""
import http.client
import re
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field


class ErroUpstream(Exception):
    def __init__(self, codigo, mensagem, status=502):
        super().__init__(codigo)
        self.codigo = codigo
        self.mensagem = mensagem
        self.status = status


class _SemRedirecionamento(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # urllib passa a tratar 3xx como HTTPError


# ProxyHandler({}) ignora HTTP_PROXY/HTTPS_PROXY/NO_PROXY do ambiente.
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), _SemRedirecionamento())

# O nome exato do cabeçalho de simulação não foi conferido nos fontes fixados
# neste checkout; capturam-se cabeçalhos com nome de aviso, sem interpretá-los.
_NOME_AVISO = re.compile(r'(?i)^(warning|.*simula.*|.*aviso.*)$')
_CONTROLE = re.compile(r'[\x00-\x1f\x7f]')
MAX_AVISOS = 10


@dataclass(frozen=True)
class RespostaUpstream:
    status: int
    content_type: str
    corpo: bytes
    avisos: list = field(default_factory=list)


def _tempo_esgotado():
    return ErroUpstream('APURADOR-TEMPO_ESGOTADO', 'O motor não respondeu dentro do prazo.', 504)


def _ler(fp, limite, prazo):
    partes, total = [], 0
    while True:
        if time.monotonic() > prazo:
            raise _tempo_esgotado()
        bloco = fp.read(min(65536, limite + 1 - total))
        if not bloco:
            return b''.join(partes)
        total += len(bloco)
        if total > limite:
            raise ErroUpstream('APURADOR-RESPOSTA_EXCEDE_LIMITE', 'Resposta do motor excede o limite configurado.')
        partes.append(bloco)


def avisos_de(cabecalhos):
    avisos = []
    for nome, valor in cabecalhos.items():
        if _NOME_AVISO.match(nome) and len(avisos) < MAX_AVISOS:
            avisos.append({'nome': nome, 'valor': _CONTROLE.sub(' ', valor)[:500]})
    return avisos


def enviar(url, corpo, *, timeout, limite):
    """POST JSON para URL montada no servidor. Erros saem sem URL, corpo ou detalhe interno."""
    req = urllib.request.Request(url, data=corpo, method='POST', headers={
        'Content-Type': 'application/json', 'Accept': 'application/json'})
    return _executar(req, timeout, limite)


def obter(url, *, timeout, limite):
    """GET sem corpo para URL montada no servidor; mesmas garantias de `enviar`."""
    req = urllib.request.Request(url, method='GET', headers={'Accept': 'application/json'})
    return _executar(req, timeout, limite)


def _executar(req, timeout, limite):
    prazo = time.monotonic() + timeout
    try:
        resp = OPENER.open(req, timeout=timeout)
    except urllib.error.HTTPError as erro:
        resp = erro
    except TimeoutError:
        raise _tempo_esgotado() from None
    except urllib.error.URLError as erro:
        if isinstance(erro.reason, TimeoutError):
            raise _tempo_esgotado() from None
        raise ErroUpstream('APURADOR-MOTOR_INDISPONIVEL', 'Motor de cálculo indisponível.') from None
    except (OSError, ValueError, http.client.HTTPException):
        raise ErroUpstream('APURADOR-MOTOR_INDISPONIVEL', 'Motor de cálculo indisponível.') from None
    try:
        status = resp.code
        if 300 <= status < 400:
            raise ErroUpstream('APURADOR-REDIRECIONAMENTO_RECUSADO', 'O motor respondeu com redirecionamento; recusado.')
        cabecalhos = resp.headers
        sem_corpo = isinstance(resp, urllib.error.HTTPError) and getattr(resp, 'fp', None) is None
        corpo_resp = b'' if sem_corpo else _ler(resp, limite, prazo)
        return RespostaUpstream(status, cabecalhos.get_content_type(), corpo_resp, avisos_de(cabecalhos))
    except TimeoutError:
        raise _tempo_esgotado() from None
    except ErroUpstream:
        raise
    except (OSError, ValueError, AttributeError, http.client.HTTPException):
        # HTTPException cobre IncompleteRead; AttributeError, HTTPError sem fp.
        raise ErroUpstream('APURADOR-MOTOR_INDISPONIVEL', 'Conexão com o motor interrompida.') from None
    finally:
        try:
            resp.close()
        except Exception:  # noqa: BLE001 — fechamento não deve vazar detalhe
            pass
