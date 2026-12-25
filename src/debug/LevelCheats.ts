import { registerDailyQuestCheats } from './DailyQuestCheats';
import { BigNumber } from '../game-data/BigNumber';
import { formatRings } from '../game-data/formatAmount';
import type { GameSession } from '../game/GameSession';
import { levels } from '../game/economy/Balance';
import { crowdBalance, levelCrowdPeak } from '../game/economy/CrowdProgression';
import { cappedCardCash, cardsForLevel, managerCard, managerRoster } from '../game/managers/ManagerEconomy';
import { LevelRun } from '../game/economy/LevelRun';
import { doorUpgradeIds, type LevelDef } from '../game/economy/types';
import type { CheatCommandRegistry } from './CheatCommandRegistry';
import { registerHaykBalloonCheat } from '../experiments/hayk-balloon/HaykBalloonCheat';
import { registerConsumableCheat } from './ConsumableCheat';
import { registerEarlyGameCheat } from '../experiments/early-game/EarlyGameCheat';

/** A round balance large enough to buy everything, even starting with a fresh door. */
function fullLevelWallet(level: LevelDef) {
  const run = new LevelRun(level);
  const total = new BigNumber().set(run.finishPrice);
  for (let i = 0; i < level.stations.length; i++) {
    for (let price = run.stationCost(i); price; price = run.stationCost(i)) {
      total.add(price);
      run.upgradeStation(i);
    }
  }
  for (const upgrade of level.upgrades) if (!upgrade.gemOffer) total.add(run.upgradePrice(upgrade.id));
  for (const id of doorUpgradeIds) {
    for (const price of level.door[id]) total.add(new BigNumber().set(price));
  }
  const target = new BigNumber().set(1);
  while (target.lessThen(total)) target.mul(10);
  return target;
}

export function registerLevelCheats(registry: CheatCommandRegistry, game: GameSession, afterLevelJump?: () => void) {
  registerDailyQuestCheats(registry, game);
  registerHaykBalloonCheat(registry, game);
  registerEarlyGameCheat(registry, game);
  registerConsumableCheat(registry, game);
  registry.register({
    name: 'supplytime', args: '<seconds>', help: 'Shorten the Special Delivery countdown for a phone playtest.',
    execute(args, context) {
      const seconds = Number(args[0]), state = game.data.supplyRun, now = Date.now();
      if (args.length !== 1 || !Number.isSafeInteger(seconds) || seconds < 1 ||
          !state || state.expired || now >= state.endsAt || state.index === state.rules.steps.length || game.suspended) {
        context.print('Enter a positive number of seconds while Special Delivery is active in the campaign.', 'error');
        return;
      }
      game.inventory.commitPermanent(data => {
        data.supplyRun = { ...state, endsAt: Math.min(state.endsAt, now + seconds * 1000) };
      });
      context.print('Special Delivery countdown updated.');
    },
  });
  registry.register({
    name: 'vault', args: '[on|off|auto]', help: 'Inspect or override the campaign Vault experiment. Owned ranks are retained.',
    execute(args, context) {
      if (!args.length) {
        context.print(`Vault ${game.vault.enabled ? 'on' : 'off'} (${game.data.vaultTestMode ?? 'auto'}).`);
        return;
      }
      const [mode] = args;
      if (args.length !== 1 || (mode !== 'on' && mode !== 'off' && mode !== 'auto')) {
        context.print('Use vault on, vault off, or vault auto.', 'error');
        return;
      }
      if (game.suspended) { context.print('Go Home first.', 'error'); return; }
      const previous = game.data.vaultTestMode;
      game.data.vaultTestMode = mode === 'auto' ? undefined : mode;
      try { game.savePlayerData(); }
      catch (error) { game.data.vaultTestMode = previous; throw error; }
      window.location.reload();
    },
  });
  registry.register({
    name: 'dailycash', args: '[reset]', help: 'Show the shop daily cash step, or reset today’s claims.',
    button: { label: 'Reset daily cash', args: ['reset'] },
    execute(args, context) {
      if (args.length > 1 || (args.length === 1 && args[0] !== 'reset')) { context.print('Use dailycash or dailycash reset.', 'error'); return; }
      if (args[0] === 'reset') game.inventory.dailyCash.resetToday();
      context.print('Daily cash: ' + game.inventory.dailyCash.step() + '.');
    },
  });
  registry.register({
    name: 'maxwalkers', args: '', help: 'Fill the current venue with the largest crowd in the campaign for FPS testing.',
    execute(args, context) {
      if (args.length) { context.print('Enter maxwalkers on its own.', 'error'); return; }
      if (game.suspended) { context.print('Go Home first.', 'error'); return; }
      if (game.levelFinished) { context.print('Enter the next venue first.', 'error'); return; }
      const peak = levelCrowdPeak(crowdBalance.peakCity, crowdBalance.levelsPerCity);
      // The simulation needs one physical body per person in this bounded population.
      const count = game.world.fillWalkerCrowd(Number(peak.toIntegerString()));
      context.print(`${count} live walkers (campaign peak ${peak.toIntegerString()}).`);
    },
  });
  registry.register({
    name: 'level', args: '<number>', help: `Start venue 1 to ${levels.length} in this city with its campaign unlocks.`,
    execute(args, context) {
      if (game.suspended) { context.print('Go Home first.', 'error'); return; }
      const number = Number(args[0]);
      if (args.length !== 1 || !/^\d+$/.test(args[0]) || number < 1 || number > levels.length) {
        context.print(`Enter level followed by a number from 1 to ${levels.length}.`, 'error');
        return;
      }
      game.jumpToLevel(number - 1);
      afterLevelJump?.();
    },
  });
  registry.register({
    name: 'evac', args: '<instant%> <double%> <high%> <highest%> [highBonus%] [highestBonus%] | off',
    help: 'Preview evacuation effects for this session. Value tiers start at 6× and 26×.',
    execute(args, context) {
      if (game.suspended) { context.print('Go Home first.', 'error'); return; }
      if (args.length === 1 && args[0] === 'off') {
        game.effects.replaceSources([]);
        game.run.refreshEffects();
        context.print('Evacuation preview off.');
        return;
      }
      const values = args.map(value => Number(value) / 100);
      if (args.length < 4 || args.length > 6 || values.some((value, i) =>
        !Number.isFinite(value) || value < 0 || (i < 4 && value > 1))) {
        context.print('Use evac <instant%> <double%> <high%> <highest%> [highBonus%] [highestBonus%], or evac off.', 'error');
        return;
      }
      const [instantArrival, doubleGroup, highValueChance, highestValueChance, highValueBonus, highestValueBonus] = values;
      game.effects.replaceSources([{ instantArrival, doubleGroup, highValueChance, highestValueChance, highValueBonus, highestValueBonus }]);
      game.run.refreshEffects();
      context.print('Evacuation preview active for this session.');
    },
  });
  registry.register({
    name: 'coins', args: '', help: 'Fill the wallet with enough rings for every purchase in this level.',
    execute(args, context) {
      if (game.suspended) { context.print('Go Home first.', 'error'); return; }
      if (args.length) {
        context.print('Enter coins on its own.', 'error');
        return;
      }
      const balance = game.topUpRings(fullLevelWallet(game.level));
      context.print(`Level ${game.levelIndex + 1} wallet: ${formatRings(balance)} rings.`);
    },
  });
  registry.register({
    name: 'allcards', args: '', help: 'Unlock every campaign manager and fill the cards and cash for their upgrades.',
    execute(args, context) {
      if (args.length) { context.print('Enter allcards on its own.', 'error'); return; }
      if (game.suspended) { context.print('Go Home first.', 'error'); return; }
      if (game.levelFinished) { context.print('Enter the next venue first.', 'error'); return; }
      game.inventory.commit(data => {
        const cash = new BigNumber();
        for (const manager of managerRoster) {
          const { level, cards, maxLevel } = managerCard(data, manager.id);
          const ownedLevel = Math.max(1, level);
          let needed = 0;
          if (!manager.eventExclusive) {
            for (let next = ownedLevel + 1; next <= maxLevel; next++) needed += cardsForLevel(next);
            cash.add(cappedCardCash(manager.id, needed));
          }
          data.managers[manager.id] = { level: ownedLevel, cards: Math.max(cards, needed) };
        }
        cash.round();
        if (data.cash.lessThen(cash)) data.cash.set(cash);
      });
      context.print('All campaign managers unlocked. Cards and upgrade cash filled.');
    },
  });
  registry.register({
    name: 'gems', args: '', help: 'Add 1,000 gems.',
    execute(args, context) {
      if (args.length) {
        context.print('Enter gems on its own.', 'error');
        return;
      }
      const balance = game.creditCurrency('gems', new BigNumber().set(1000));
      context.print(`Added 1,000 gems. Balance: ${formatRings(balance)} gems.`);
    },
  });
}
