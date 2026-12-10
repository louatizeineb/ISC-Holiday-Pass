FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY lib ./lib
COPY public ./public
ENV NODE_ENV=production
ENV DATA_DIR=/data
ENV TRUST_PROXY=1
CMD ["node", "server.js"]
