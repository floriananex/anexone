# ANEX ONE – Container (keine npm-Abhängigkeiten nötig)
FROM node:22-alpine
WORKDIR /app
COPY . .
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATA_DIR=/app/data
RUN addgroup -S anex && adduser -S anex -G anex && mkdir -p /app/data && chown -R anex:anex /app/data
USER anex
VOLUME ["/app/data"]
EXPOSE 3000
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
