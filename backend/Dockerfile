FROM node:20-alpine
WORKDIR /app
ARG APP_VERSION=unknown
LABEL org.opencontainers.image.version=$APP_VERSION
COPY package.json ./
RUN npm install --omit=dev
COPY server.js ./
USER node
EXPOSE 3000
CMD ["node", "server.js"]
