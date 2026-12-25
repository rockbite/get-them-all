FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY dist ./dist
COPY serve-web.mjs ./
ENV PORT=8080
CMD ["node","serve-web.mjs"]
