# danielsilion remote MCP (Streamable HTTP) for Google Cloud Run.
# Zero runtime dependencies: no npm install step is needed.
FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

COPY package.json core.js http-server.js ./

USER node
EXPOSE 8080
CMD ["node", "http-server.js"]
