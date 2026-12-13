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

FROM node:24-bookworm-slim AS web
WORKDIR /app
COPY server/*.mjs ./
USER 10001:10001
EXPOSE 8888
CMD ["node", "main.mjs"]
