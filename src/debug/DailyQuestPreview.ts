import { Container } from 'pixi.js';
import { plural, t } from '../localization';
import { HudDialog } from '../ui/HudDialog';
import type { HudKit } from '../ui/HudKit';
import { questProgressCard } from '../ui/QuestProgressCard';

const width = 332, cardWidth = width - 40, cardHeight = 62, height = 295;

/** Sample objectives for the console preview. No claim or save is attached. */
export class DailyQuestPreview {
  private readonly dialog: HudDialog;
  get root() { return this.dialog.root; }
  get open() { return this.dialog.modal.open; }

  constructor(private readonly kit: HudKit) {
    this.dialog = new HudDialog(kit, 'daily-quests-preview', .58, () => this.dialog.close());
  }

  show() {
    const { dialog, kit } = this;
    kit.dialogPanel(dialog.face, 0, width, height, t('Daily quests'));
    dialog.input.begin();
    dialog.closeButton(width - 34, 32, t('Close'), () => dialog.close());
    dialog.input.end();

    const people = 25;
    const rows = [
      { title: plural('Get {count} person through', 'Get {count} people through', people), icon: 'quest-admit', current: 12, target: people },
      { title: t('gear to level {level}', { level: 3 }), icon: 'gear', current: 1, target: 3 },
      { title: t('Open {station}', { station: t('Subway') }), icon: 'quest-subway', current: 0, target: 1 },
    ];
    rows.forEach(({ title, icon, current, target }, index) => {
      const face = dialog.face.addChild(new Container());
      face.position.set(20, 66 + index * 73);
      const card = questProgressCard(face, kit, cardWidth, cardHeight, true, title, { icon, tint: 0xffffff }, 'gem');
      card.setCount(t('{current} / {target}', { current, target }));
      card.setFill(current / target);
    });
    dialog.open();
  }

  update(dt: number, viewHeight: number, top: number, bottom: number) {
    this.dialog.layout(width, height, viewHeight, top, bottom);
    this.dialog.update(dt);
  }

  destroy() { this.dialog.destroy(); }
}
