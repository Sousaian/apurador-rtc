# Adaptador FastAPI + UI estática (mesmo origin). Pré-requisito: web/dist gerado
# no host (`npm run build`, ver docs/simulador.md). Build do pip requer rede;
# execução não. Sem dados de cliente, sem persistência.
FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /srv
COPY app/requirements.txt /srv/app/requirements.txt
RUN pip install --no-compile -r /srv/app/requirements.txt
COPY app/apurador/ /srv/app/apurador/
COPY upstream/versions.lock /srv/upstream/versions.lock
COPY tests/fixtures/regular.json tests/fixtures/simples.json /srv/tests/fixtures/
COPY web/dist/ /srv/web/dist/
COPY LICENSE NOTICE /srv/
COPY upstream/licenses/ /srv/upstream/licenses/
RUN chmod -R a-w,a+rX /srv
USER 10001:10001
EXPOSE 8000
CMD ["python", "-B", "-m", "uvicorn", "--app-dir", "/srv/app", "--factory", "apurador.main:criar_app", \
     "--host", "0.0.0.0", "--port", "8000", "--no-access-log", "--no-server-header", \
     "--no-proxy-headers", "--limit-concurrency", "16", "--timeout-keep-alive", "5"]
