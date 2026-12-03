# Contribuindo

Abra uma branch a partir de `main` e proponha mudanças por pull request. Explique o problema, a solução e quais testes executou. Use apenas dados sintéticos em exemplos, testes e capturas.

Consulte [o guia do simulador](docs/simulador.md) para build, testes e integração local. Todo PR para `main` passa pela [CI](docs/ci.md) (testes, build e validação estática do Compose); ela não roda os motores reais, então mudanças na integração continuam exigindo o E2E local. Mudanças de contrato fiscal devem apontar para a origem e a versão do motor; não acrescente regras tributárias próprias.

O código do projeto é distribuído sob [Apache-2.0](LICENSE). Faça sign-off nos commits (`git commit -s`) conforme o [Developer Certificate of Origin](https://developercertificate.org/). Preserve também os [avisos MIT dos motores upstream](upstream/licenses/).
