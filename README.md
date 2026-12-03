# Apurador RTC — Quokk

Projeto independente Apache-2.0, sem afiliação governamental.
F0 local → [comandos, evidências e limitações](docs/f0.md).
Simulador local (UI + FastAPI sobre os motores F0) → [execução, contrato e pendências](docs/simulador.md).
Entrada por formulário por regime, a partir dos exemplos sintéticos, sem perdas de decimais
→ [campos, vírgula/ponto e validação](docs/simulador.md#formulário-da-operação).
Testes do formulário: `cd web && npm test` (Node, sem dependências).
Consulta pontual de NCM, NBS e cClassTrib (CBS/IBS) por código e data no Regular, sem
alterar a operação → [contrato, limites e testes](docs/consulta.md).
CI em PRs para `main` (testes, build e Compose estático; sem motores reais) → [docs/ci.md](docs/ci.md).
Motores upstream MIT → [pins](upstream/versions.lock), [avisos](upstream/licenses/).
Integração local com exemplos verificada no F0. Simulador é demonstração local:
não é homologação fiscal, apuração oficial nem versão de produção.
