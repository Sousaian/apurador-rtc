# Apurador RTC

## Fluxo de contribuição

- Trabalhe em branch própria a partir de `main`; envie mudanças via PR. Não faça force push, merge ou deploy sem autorização do mantenedor.
- O projeto é público sob Apache-2.0. Preserve `LICENSE`, `NOTICE` e os avisos MIT dos motores. Não inclua credenciais, dados de clientes, bases SQLite, binários, logs, prompts internos ou caminhos da máquina.
- O Apurador é uma interface independente; não reimplemente regras fiscais nem apresente uma simulação como apuração oficial.
- Use exemplos sintéticos e confira o contrato das versões fixadas. Rode os testes, o build e, quando alterar a integração, o E2E com os motores reais conforme `docs/simulador.md`.
- Mantenha os motores sem portas publicadas e a demonstração local em loopback.
