FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --prefer-offline --no-audit --no-fund
COPY public/ public/
COPY src/ src/
RUN GENERATE_SOURCEMAP=false npm run build

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY LICENSE /srv/LICENSE.txt
COPY --from=build /app/build/ /srv/
EXPOSE 8080
