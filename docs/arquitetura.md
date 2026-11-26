# Apurador RTC — arquitetura inicial

O Apurador RTC, por Quokk, é uma central fiscal open source (Apache-2.0) para escritórios contábeis. É um produto independente: simula e consulta as regras da reforma usando os componentes da Receita Federal, sem reimplementar fórmulas, emitir notas ou transmitir apurações oficiais. Não requer domínio próprio.

## Fronteiras

- React + Vite exibe os insumos, resultados por item, avisos e versões. O navegador não fala direto com os motores tributários.
- FastAPI será o ponto de entrada da aplicação. Adaptadores internos traduzem os contratos de Regular, Simples e DANFSe, preservando códigos e avisos upstream. Status HTTP 200 não comprova sucesso fiscal: resultados parciais e simulados não devem aparecer como definitivos.
- Postgres será o banco **da aplicação**, com escritório, empresas e simulações. Uma instalação por escritório no início. Escopo por organização, validado no servidor, permite evoluir depois; um SaaS ainda exigirá autenticação, testes de isolamento, operação e avaliação de privacidade próprios.
- SQLite é a **base fiscal upstream**, não o banco da aplicação. Verificar nos releases como preparar a base via Regular, disponibilizá-la ao Simples e identificar sua versão. Não misturar dados fiscais de referência com dados de clientes.
- DANFSe converte XML de NFS-e em representação PDF. Não emite, autentica ou transmite a nota. O XML e dados identificáveis ficam fora de logs e não devem ser retidos por padrão.

## Primeiro corte: F0

Sem frontend, FastAPI, Postgres, conta real ou deploy. Docker Compose isolado, sem publicar portas. Fixar tags e commits e validar um cálculo por regime com exemplos sanitizados e um PDF com XML sintético. Verificar resultados de negócio, não apenas healthchecks. Não mascarar dependências ausentes com mocks.

- Regular `1.7.2`: `39363aa84103c6d58f7e8e76acb2f592691ec382`.
- Simples `1.0.2`: `f90b6525e6d5823e784baecfc6fef0ad2f04b74f`.
- DANFSe `1.0.0` (pré-release): `8d79e6b2f7fad6375340afcb51c85ed370c64a14`.

Guardar a versão de cada motor e, quando disponível, a versão/identidade da base junto de cada resultado futuro. Mudanças upstream passam por testes de contrato e casos de referência antes de promoção. Preservar os avisos MIT nos componentes redistribuídos.
