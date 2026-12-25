import { castName } from '../../lte/content/skinText';
import { t } from '../../localization';
import { inlineX } from '../../localization/direction';
import { formatPrice } from '../../game-data/formatAmount';
import type { EventEconomy, EventStationView } from '../../lte/economy/EventEconomy';
import { ink, muted } from '../HudKit';
import { Container } from 'pixi.js';
import { eventVenueLevel } from '../../lte/content/eventVenue';
import { cardWidth, inventoryTile } from '../managers/InventoryTile';
import { loadManagerArt, loadedPortraitIcons } from '../managers/ManagerArt';
import { eventManagerScopeIcon } from './eventManagerBadge';
import type { PlayArt } from './EventPlayArt';
import type { EventGoto } from './EventUiTypes';

export function automationDialogHeight(station: EventStationView) {
  const needsHint = station.automation.state === 'needs-rings' || station.automation.state === 'needs-station-level';
  return needsHint ? 390 : 364;
}

export function drawAutomation(art: PlayArt, economy: EventEconomy, station: EventStationView,
  navigate: (id: EventGoto) => void, showStation: () => void, dismiss: () => void) {
  const { kit, face } = art, a = station.automation;
  const manager = economy.model.managers.find(m => m.id === a.managerId);
  const binding = manager && economy.content.managers.get(manager.id);
  art.text(t("Sends each trip, even while you're away."), 170, 87, 16, 298);
  if (manager && binding) {
    const name = castName(economy.content.skin, binding);
    // Figma's Automate dialog shows the Manager's collection card, centred under the description.
    const card = face.addChild(new Container());
    card.position.set(170 - cardWidth / 2, 108);
    const icons = loadedPortraitIcons();
    if (!icons) void loadManagerArt();
    inventoryTile(kit, card, {
      name, rarity: manager.rarity, texture: icons?.get(binding.art),
      stationIcon: eventManagerScopeIcon(eventVenueLevel(economy.content), binding),
      level: manager.level, cards: manager.cards, canUpgrade: manager.canUpgrade, locked: !manager.owned,
      requiredCards: manager.level >= manager.maxLevel ? undefined : manager.cardsRequired,
    });

    kit.panel(face, 'quiet', 24, 244, 292, 43);
    art.text(t('Requires {name} at level {level}', { name, level: a.managerLevelRequired }),
      inlineX(340, 153), 264, 15, 231);
    const x = inlineX(340, 291);
    kit.panel(face, 'meter', x - 10, 254, 20, 20).tint = 0xb6a99d;
    if (manager.owned && manager.level >= a.managerLevelRequired)
      kit.icon(face, 'check', x, 264, 20, 0x365f2e);
  } else {
    kit.icon(face, 'automate', 170, 177, 65, ink);
  }

  let action = t('Automate');
  let price: string | undefined;
  let activate = () => { if (economy.automate(station.id)) dismiss(); };
  if (a.state === 'needs-manager' && manager) {
    action = t('Upgrade manager');
    activate = () => navigate(`manager:${manager.id}`);
  } else if (a.state === 'needs-station-level') {
    art.text(t('Station Lv {level} / {required}', { level: station.level, required: a.stationLevelRequired }),
      170, 304, 15, 285, muted);
    action = t('Upgrade station');
    activate = showStation;
  } else {
    price = t('{amount} rings', { amount: formatPrice(a.price) });
    if (a.state === 'needs-rings') {
      art.text(t('{amount} more rings needed', { amount: formatPrice(a.missing) }), 170, 304, 15, 285, muted);
      activate = () => navigate('shop:time');
    }
  }
  const x = 24, width = 292, height = 52;
  const y = automationDialogHeight(station) - height - 17;
  const button = kit.finishButton(face, action, x, y, width, height, 19, price ? -7 : 0, 'green');
  if (price) {
    const label = kit.label(button.face, price, 170, y + 36, 13, a.state === 'needs-rings' ? 0x621b12 : ink, true, .5);
    label.scale.set(Math.min(1, (width - 14) / Math.max(1, label.width)));
  }
  art.input.set('automation-action', { x, y, width, height }, {
    label: price ? action + ', ' + price : action, activate, press: button.press,
  });
}
