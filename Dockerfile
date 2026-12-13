FROM node:24-bookworm-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.ts index.html offline.html ./
COPY src/ src/
COPY public/ public/
RUN npm run build
CMD ["cp", "-R", "dist/.", "/output/"]

FROM python:3.12-slim-bookworm AS tools
WORKDIR /app
COPY requirements.txt ./
RUN pip install --disable-pip-version-check --no-cache-dir -r requirements.txt
ENTRYPOINT ["python", "-Bu"]

FROM nginx:stable-alpine AS web
RUN sed -i 's/^worker_processes .*;/worker_processes 2;/' /etc/nginx/nginx.conf
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
