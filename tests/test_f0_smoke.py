"""Testes locais do verificador; não substituem integração upstream."""
import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('smoke', Path(__file__).parents[1] / 'scripts/f0_smoke.py')
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)


class VerificadorTest(unittest.TestCase):
    def test_simples_valido(self):
        smoke.validar_simples({'objetos': [{'nObj': 1, 'estadoItem': 'CALCULADO', 'tribCalc': {
            'vRBSNitem': '1000.00', 'vBC': '1000.00', 'vCBSSN': '11.61',
            'vIBSSN': '0.13', 'tpRBSN': 1}}]})

    def test_200_sem_calculo_rejeitado(self):
        for estado in ['NAO_CALCULADO', 'FALHA_TECNICA', 'INCONSISTENCIA_ENTRADA']:
            with self.assertRaises(ValueError):
                smoke.validar_simples({'objetos': [{'nObj': 1, 'estadoItem': estado}]})

    def test_numero_divergente(self):
        with self.assertRaises(ValueError):
            smoke.numero('11.60', '11.61')

    def test_item_ausente(self):
        with self.assertRaises(ValueError):
            smoke.objetos({'objetos': []}, ['CALCULADO'])

    def test_pdf(self):
        smoke.validar_pdf('application/pdf', b'%PDF-1.7\n' + b' ' * 1100 + b'%%EOF')
        for tipo, corpo in [('application/json', b'{}'), ('application/pdf', b'%PDF-falso')]:
            with self.assertRaises(ValueError):
                smoke.validar_pdf(tipo, corpo)

    def test_regular_por_item(self):
        itens = []
        for indice, (base, cbs, ibs) in enumerate([
                ('100', '0', '0'), ('165', '14.52', '0.16'), ('1200', '42.24', '0.48')], 1):
            itens.append({'nObj': indice, 'estadoItem': 'CALCULO_SIMULADO', 'tribCalc': {
                'IBSCBS': {'gIBSCBS': {'vBC': base, 'gCBS': {'vCBS': cbs}, 'vIBS': ibs}}}})
        itens[1]['tribCalc']['IS'] = {'vIS': '15'}
        itens.append({'nObj': 4, 'estadoItem': 'INCONSISTENCIA_ENTRADA',
                      'erros': [{'code': 'REG-011', 'pointer': '#/itens/3/ncm'}]})
        resposta = {'objetos': itens, 'total': {'tribCalc': {'ISTot': {'vIS': '15'},
                    'IBSCBSTot': {'gCBS': {'vCBS': '56.76'}, 'gIBS': {'vIBS': '0.64'}}}}}
        smoke.validar_regular(resposta)
        itens[0]['tribCalc']['IBSCBS']['gIBSCBS']['gCBS']['vCBS'] = '1'
        with self.assertRaises(ValueError):
            smoke.validar_regular(resposta)
