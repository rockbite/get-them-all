import { Container, Graphics } from 'pixi.js';
import { localeRevision, t } from '../localization';
import { HudKit, placeInline } from './HudKit';

/** Clock and localized countdown shared by the left-side offer buttons. */
export const countdownHeight = 13.9;
export function offerCountdown(kit: HudKit, face: Container, x: number, top: number, minWidth: number) {
  const centerY = top + countdownHeight / 2;
  const track = face.addChild(new Graphics());
  const clock = kit.icon(face, 'clock', x, centerY, 12.6, 0xffffff);
  const timer = kit.label(face, '', x, centerY, 12.6, 0xffffff, 'shadow');
  let lastSeconds = -1, lastWidth = -1, language = -1;
  return (remaining: number) => {
    const seconds = Math.max(0, Math.ceil(remaining));
    if (seconds === lastSeconds && language === localeRevision()) return;
    lastSeconds = seconds;
    language = localeRevision();
    timer.text = seconds < 60 ? t('{seconds}s', { seconds }) :
      t('{minutes}m {seconds}s', { minutes: Math.floor(seconds / 60), seconds: seconds % 60 });
    const width = Math.max(minWidth, placeInline([clock, timer], x, centerY, 1.3, .5) + 10);
    if (width === lastWidth) return;
    lastWidth = width;
    track.clear().roundRect(x - width / 2, top, width, countdownHeight, countdownHeight / 2).fill({ color: 0x352f2a, alpha: .73 });
  };
}
