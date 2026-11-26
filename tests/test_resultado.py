"""Leitura decimal e classificação por item. Somente stdlib."""
import sys
import unittest
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
from apurador import resultado  # noqa: E402


def item(n, estado, **extra):
    return {'nObj': n, 'estadoItem': estado, **extra}


class TransporteTest(unittest.TestCase):
    def test_decimal_preserva_texto_do_motor(self):
        dados = resultado.carregar_json(b'{"a": 1000.00, "b": 0.1, "c": 56.76, "d": 1e3}')
        self.assertIsInstance(dados['a'], Decimal)
        self.assertEqual(resultado.para_transporte(dados),
                         {'a': '1000.00', 'b': '0.1', 'c': '56.76', 'd': '1E+3'})

    def test_inteiros_seguros_e_grandes(self):
        dados = resultado.carregar_json(b'{"n": 1, "g": 9007199254740993, "t": true, "z": null}')
        self.assertEqual(resultado.para_transporte(dados),
                         {'n': 1, 'g': '9007199254740993', 't': True, 'z': None})

    def test_rejeita_nan_infinity_e_invalido(self):
        for corpo in [b'{"v": NaN}', b'{"v": Infinity}', b'{', b'\xff', b'[' * 100000]:
            with self.assertRaises(resultado.JsonInvalido):
                resultado.carregar_json(corpo)

    def test_profundidade(self):
        profundo = valor = {}
        for _ in range(100):
            valor['x'] = {}
            valor = valor['x']
        with self.assertRaises(resultado.JsonInvalido):
            resultado.para_transporte(profundo)


class ResumoTest(unittest.TestCase):
    def s(self, objetos, status=200, avisos=()):
        return resultado.resumir({'objetos': objetos}, status, list(avisos))

    def test_200_com_inconsistencia_e_parcial(self):
        r = self.s([item(1, 'CALCULO_SIMULADO'), item(2, 'INCONSISTENCIA_ENTRADA',
                    erros=[{'code': 'REG-011', 'pointer': '#/itens/1/ncm'}])])
        self.assertEqual(r['situacao'], 'parcial')
        self.assertEqual(r['itens_com_problema'], 1)
        self.assertEqual(r['por_estado'], {'CALCULO_SIMULADO': 1, 'INCONSISTENCIA_ENTRADA': 1})

    def test_calculado_com_erros_nao_conta(self):
        self.assertEqual(self.s([item(1, 'CALCULADO', erros=[{'code': 'X'}]),
                                 item(2, 'CALCULADO')])['situacao'], 'parcial')

    def test_nenhum_calculo_e_falha(self):
        for estado in ['NAO_CALCULADO', 'FALHA_TECNICA', 'INCONSISTENCIA_ENTRADA', 'ESTADO_NOVO', None]:
            self.assertEqual(self.s([item(1, estado)])['situacao'], 'falha')

    def test_simulado_por_estado_ou_cabecalho(self):
        self.assertEqual(self.s([item(1, 'CALCULO_SIMULADO')])['situacao'], 'simulado')
        r = self.s([item(1, 'CALCULADO')], avisos=[{'nome': 'Warning', 'valor': 'x'}])
        self.assertEqual(r['situacao'], 'simulado')
        self.assertTrue(r['cabecalho_aviso_presente'])

    def test_calculado(self):
        self.assertEqual(self.s([item(1, 'CALCULADO')])['situacao'], 'calculado')

    def test_vazio_e_rejeitado(self):
        self.assertEqual(self.s([])['situacao'], 'sem_itens')
        self.assertEqual(resultado.resumir({}, 200, [])['situacao'], 'sem_itens')
        self.assertEqual(resultado.resumir(None, 200, [])['situacao'], 'sem_itens')
        self.assertEqual(self.s([item(1, 'CALCULADO')], status=400)['situacao'], 'rejeitado')


if __name__ == '__main__':
    unittest.main()
