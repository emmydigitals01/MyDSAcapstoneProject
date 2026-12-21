FROM node:22-slim AS ui
WORKDIR /app/vite-project
COPY vite-project/package*.json ./
RUN npm ci
COPY vite-project/ ./
RUN npm run build

FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PUBLIC_DIR=vite-project/dist
COPY package*.json ./
COPY src ./src
COPY scripts ./scripts
COPY public ./public
COPY --from=ui /app/vite-project/dist ./vite-project/dist
COPY data ./data
RUN npm ci --omit=dev
EXPOSE 3000
CMD ["node", "src/server.js"]
