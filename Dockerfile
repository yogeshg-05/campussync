FROM node:20-alpine

ENV NODE_ENV=production
ENV PORT=8080

WORKDIR /app

# Install production dependencies only
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy application source and static assets
COPY src ./src
COPY public ./public

# Drop root privileges for security
RUN chown -R node:node /app
USER node

EXPOSE 8080

CMD ["node", "src/server.js"]
