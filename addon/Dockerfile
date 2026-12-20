FROM node:24-alpine
WORKDIR /app
COPY configuration.mjs forecast.mjs health.mjs server.mjs ./
USER node
CMD ["node", "server.mjs"]
