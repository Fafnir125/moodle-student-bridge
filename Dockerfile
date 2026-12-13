# moodle-student-bridge im Remote-Modus (für claude.ai im Web und am Handy).
# Pflichtvariablen: MOODLE_URL, MOODLE_TOKEN, MOODLE_REMOTO_CLAVE. Siehe docs/REMOTO.md.
FROM node:22-alpine

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000

# Ohne Root-Rechte.
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- "http://127.0.0.1:${PORT}/salud" || exit 1

CMD ["node", "src/index.js", "--http"]
