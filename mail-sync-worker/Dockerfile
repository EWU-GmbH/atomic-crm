FROM node:22-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

COPY src ./src

ENV NODE_ENV=production
ENV PORT=3001

USER node
EXPOSE 3001

CMD ["npm", "start"]
