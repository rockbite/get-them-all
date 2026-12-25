# Keep the runtime dependencies aligned with backend/Dockerfile. Only the final COPY/CMD adds the isolated load generator.
FROM node:22-bookworm-slim
WORKDIR /app
COPY vendor/lte-runner/package*.json ./vendor/lte-runner/
RUN npm ci --prefix vendor/lte-runner --omit=dev
COPY vendor/lte-runner/src ./vendor/lte-runner/src
COPY src/game/data/event-evacuation.json src/game/data/event-evacuation-fits.json src/game/data/managers.json src/game/data/city-itinerary.json ./src/game/data/
COPY src/game-data/BigNumber.ts src/game-data/bignumberUtils.ts ./src/game-data/
COPY assets/raw/hud/cash.png assets/raw/hud/gem.png assets/raw/hud/box-small-mini.png assets/raw/hud/box-big-mini.png ./assets/raw/hud/
COPY src/lte/content ./src/lte/content
COPY src/localization/locales ./src/localization/locales
COPY src/localization/es/player.ts ./src/localization/es/player.ts
COPY src/localization/hy/player.ts ./src/localization/hy/player.ts
COPY src/ui/managers/portraits.json src/ui/managers/portraits.webp ./src/ui/managers/
COPY src/lte/contract ./src/lte/contract
COPY src/shared/campaignLeaderboard.ts src/shared/countries.ts ./src/shared/
COPY config/app.json ./config/app.json
COPY backend/package*.json ./
RUN npm ci --omit=dev
WORKDIR /app/backend
COPY backend/package.json ./
COPY backend/lte ./lte
COPY backend/migrations ./migrations
COPY backend/src ./src
# Check the packaged runtime graph without starting the API or connecting to services.
RUN node --import tsx -e "Promise.all([import('./src/app.ts'), import('./src/context.ts')])"
ENV HOST=0.0.0.0
CMD ["node","--import","tsx","src/main.ts"]

COPY backend/perf/remote ./perf/remote
CMD ["node","--import","tsx","perf/remote/idle.ts"]
