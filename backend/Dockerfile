FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb
WORKDIR /app
COPY package*.json ./
COPY backend/package.json backend/
COPY client/package.json client/
RUN npm ci
COPY . .
WORKDIR /app/backend
CMD ["node","../node_modules/tsx/dist/cli.mjs","watch","--clear-screen=false","src/index.ts"]
