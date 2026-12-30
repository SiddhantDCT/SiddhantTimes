FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76 AS assets
WORKDIR /build
COPY research/ research/
COPY web/ web/
RUN if [ ! -f web/runtime/minilm.onnx ] || [ ! -f web/runtime/pdf.worker.min.mjs ]; then python research/runtime.py; fi && python research/check.py

FROM nginxinc/nginx-unprivileged:stable-alpine@sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03
COPY --chmod=644 nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=assets --chown=101:101 /build/web /usr/share/nginx/html
EXPOSE 8080
