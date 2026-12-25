import type { PlayerAccount } from '../../accounts/PlayerAccount';
import { t } from '../../localization';
import { inlineX } from '../../localization/direction';
import { muted } from '../HudKit';
import type { PlayerPanel } from './PlayerPanel';

type Players = PlayerAccount['localPlayers'];
const pageSize = 4;

export class LocalPlayersPage {
  private page = 0;
  firstPage() { this.page = 0; }

  draw(panel: PlayerPanel, players: Players, busy: boolean, choose: (player: Players[number]) => void, redraw: () => void) {
    const pages = Math.max(1, Math.ceil(players.length / pageSize));
    this.page = Math.min(this.page, pages - 1);
    const visible = players.slice(this.page * pageSize, (this.page + 1) * pageSize);
    const bottom = 78 + visible.length * 73;
    panel.begin(bottom + (pages > 1 ? 73 : 33), t('Players on this device'));
    visible.forEach((player, index) => {
      const y = 78 + index * 73;
      panel.button(player.playerId, player.profile.name, 20, y, 300, 43, () => choose(player), busy);
      const detail = player.identity === 'unregistered'
        ? t('City {city} · Venue {venue}', { city: player.location + 1, venue: player.levelIndex + 1 })
        : t('ID: {id}', { id: player.playerId });
      panel.text(detail, 170, y + 53, 13, 290, false, muted);
    });
    if (pages > 1) {
      const step = (n: number) => { this.page += n; redraw(); };
      panel.tile('previous', t('Previous'), inlineX(340, 20, 100), bottom + 3, 100, 41, () => step(-1), { disabled: busy || this.page === 0 });
      panel.text((this.page + 1) + ' / ' + pages, 170, bottom + 21, 15, 68, true);
      panel.tile('next', t('Next'), inlineX(340, 220, 100), bottom + 3, 100, 41, () => step(1), { disabled: busy || this.page + 1 >= pages });
    }
  }
}
