"""Validação de formato e montagem de rota da consulta pontual. Somente stdlib.

Não testa regra fiscal (não há nenhuma): só transporte, formato e texto exato."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
from apurador import consulta  # noqa: E402

PREFIXO = '/api/calculadora/dados-abertos'


class ValidacaoTest(unittest.TestCase):
    def assertInvalido(self, funcao, *args, status=422, codigo=None):
        with self.assertRaises(consulta.EntradaInvalida) as ctx:
            funcao(*args)
        self.assertEqual(ctx.exception.status, status)
        if codigo:
            self.assertEqual(ctx.exception.codigo, codigo)
        return ctx.exception

    def test_codigo_preservado_exatamente(self):
        self.assertEqual(consulta.validar_codigo('ncm', ['02013000']), '02013000')
        self.assertEqual(consulta.validar_codigo('nbs', ['1.2201.12.00']), '1.2201.12.00')
        self.assertEqual(consulta.validar_codigo('cclasstrib-cbs-ibs', ['000001']), '000001')
        self.assertEqual(consulta.validar_codigo('ncm', ['0' * consulta.MAX_CODIGO]), '0' * 20)

    def test_codigo_invalido_nao_ecoa(self):
        for tipo in consulta.TIPOS:
            for valor in [' 0100', '0100 ', 'SEGREDO1', '../x', '1/2', '%2e', '.', '..', '.01',
                          '0' * 21, '１２３', '12\n3', '12;3', '-1']:
                e = self.assertInvalido(consulta.validar_codigo, tipo, [valor],
                                        codigo='APURADOR-CODIGO_INVALIDO')
                self.assertNotIn('SEGREDO', e.mensagem)
        # Código no caminho: sem pontos, para nunca formar segmento '.'/'..'.
        self.assertInvalido(consulta.validar_codigo, 'cclasstrib-cbs-ibs', ['000.01'])

    def test_codigo_ausente_ou_repetido(self):
        self.assertInvalido(consulta.validar_codigo, 'ncm', [], codigo='APURADOR-CODIGO_AUSENTE')
        self.assertInvalido(consulta.validar_codigo, 'ncm', [''], codigo='APURADOR-CODIGO_AUSENTE')
        self.assertInvalido(consulta.validar_codigo, 'ncm', ['1', '2'], status=400,
                            codigo='APURADOR-PARAMETRO_REPETIDO')

    def test_data_explicita(self):
        self.assertEqual(consulta.validar_data(['2027-03-10']), '2027-03-10')
        self.assertEqual(consulta.validar_data(['2028-02-29']), '2028-02-29')
        self.assertInvalido(consulta.validar_data, [], codigo='APURADOR-DATA_AUSENTE')
        self.assertInvalido(consulta.validar_data, [''], codigo='APURADOR-DATA_AUSENTE')
        for valor in ['2027-3-10', '10/03/2027', '20270310', '2027-02-30', '2027-13-01', '0000-01-01',
                      ' 2027-03-10', '2027-03-10T00:00', '2027-W10-1', '２０２７-03-10', 'hoje']:
            self.assertInvalido(consulta.validar_data, [valor], codigo='APURADOR-DATA_INVALIDA')
        self.assertInvalido(consulta.validar_data, ['2027-03-10', '2027-03-11'], status=400)


class RotaTest(unittest.TestCase):
    def test_rotas_fixas_do_contrato(self):
        self.assertEqual(consulta.caminho('ncm', '02013000', '2027-03-10'),
                         PREFIXO + '/ncm?ncm=02013000&data=2027-03-10')
        self.assertEqual(consulta.caminho('nbs', '1.2201.12.00', '2027-03-10'),
                         PREFIXO + '/nbs?nbs=1.2201.12.00&data=2027-03-10')
        self.assertEqual(consulta.caminho('cclasstrib-cbs-ibs', '000001', '2027-03-10'),
                         PREFIXO + '/classificacoes-tributarias/cbs-ibs/class-trib/000001?data=2027-03-10')

    def test_somente_tipos_do_escopo(self):
        self.assertEqual(set(consulta.TIPOS), {'ncm', 'nbs', 'cclasstrib-cbs-ibs'})
        for d in consulta.TIPOS.values():
            self.assertTrue(d['rota'].startswith(PREFIXO + '/'))
            self.assertNotIn('://', d['rota'])


class SituacaoTest(unittest.TestCase):
    def test_situacoes(self):
        self.assertEqual(consulta.situacao(200, {'x': 1}), 'encontrado')
        self.assertEqual(consulta.situacao(200, ['A']), 'encontrado')
        for vazio in (None, {}, []):
            self.assertEqual(consulta.situacao(200, vazio), 'sem_dados')
        self.assertEqual(consulta.situacao(404, None), 'nao_encontrado')
        self.assertEqual(consulta.situacao(400, {'erro': 'x'}), 'recusado')
        self.assertEqual(consulta.situacao(500, None), 'falha_motor')


if __name__ == '__main__':
    unittest.main()
