FROM node:22-bookworm-slim
WORKDIR /app
COPY vendor/lte-runner/package*.json ./vendor/lte-runner/
RUN npm ci --prefix vendor/lte-runner --omit=dev
COPY vendor/lte-runner/src ./vendor/lte-runner/src
COPY src/game/data/event-evacuation.json src/game/data/event-evacuation-fits.json src/game/data/managers.json src/game/data/city-itinerary.json ./src/game/data/
COPY src/game/data/levels ./src/game/data/levels
COPY src/game/data/route-lifetime.json src/game/data/reference-itinerary.json src/game/data/transport-shop.json ./src/game/data/
COPY src/game/data/crowd-balance.json src/game/data/crowd-rank-clock.json src/game/data/crowd-rank-order.json src/game/data/station-load-policy.json ./src/game/data/
COPY src/game/economy ./src/game/economy
COPY src/game/managers/ManagerEconomy.ts src/game/managers/ManagerRarity.ts ./src/game/managers/
COPY src/game/vault/VaultCatalog.ts ./src/game/vault/
COPY src/game-data/BigNumber.ts src/game-data/bignumberUtils.ts ./src/game-data/
COPY src/game-data/balance ./src/game-data/balance
COPY src/game/data/city-economy.json src/game/data/reference-shop.json src/game/data/crowd-wheel-prices.json src/game/data/v9-wheel-prices.json src/game/data/progression.json ./src/game/data/
COPY src/game/data/minigames.json ./src/game/data/
COPY src/platform/ads/InterstitialConfig.ts ./src/platform/ads/
COPY assets/raw/hud/flag-*.png ./assets/raw/hud/
COPY assets/raw/hud/cash.png assets/raw/hud/gem.png assets/raw/hud/box-small-mini.png assets/raw/hud/box-big-mini.png ./assets/raw/hud/
COPY src/game/rewards/RewardItem.ts ./src/game/rewards/
COPY src/game/layouts/layoutValidation.ts src/game/layouts/harborProps.ts ./src/game/layouts/
COPY assets/raw/hud/shop-doubleIncome.png assets/raw/hud/shop-fivefoldIncome.png assets/raw/hud/boost-super-door.png ./assets/raw/hud/
COPY src/game/daily-quests/DailyQuestData.ts ./src/game/daily-quests/
COPY src/game/data/daily-quests.json ./src/game/data/
COPY src/lte/economy/EventAmounts.ts src/lte/economy/TransitLedger.ts src/lte/economy/WalkerDispatch.ts ./src/lte/economy/
COPY src/lte/content ./src/lte/content
COPY src/localization/locales ./src/localization/locales
COPY src/localization/es/player.ts ./src/localization/es/player.ts
COPY src/localization/hy/player.ts ./src/localization/hy/player.ts
COPY src/ui/managers/area-51.json src/ui/managers/portraits.json src/ui/managers/portraits.webp ./src/ui/managers/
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
