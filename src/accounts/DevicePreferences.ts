import { STORAGE_PREFIX } from '../shared/constants';

type Quality = 'Low' | 'Medium' | 'High';
export class DevicePreferences {
  constructor(private storage: Storage) {}
  private read(name: string) {
    return this.storage.getItem(STORAGE_PREFIX + ':' + name);
  }
  private write(name: string, value: string) {
    this.storage.setItem(STORAGE_PREFIX + ':' + name, value);
  }
  private volume(name: string) {
    const raw = this.read(name),
      stored = Number(raw);
    return raw !== null && Number.isFinite(stored) ? Math.max(0, Math.min(1, stored)) : 1;
  }
  get music() {
    return this.volume('music');
  }
  set music(v: number) {
    this.write('music', String(v));
  }
  get sound() {
    return this.volume('sound');
  }
  set sound(v: number) {
    this.write('sound', String(v));
  }
  get quality(): Quality {
    const q = this.read('graphics');
    return q === 'low' ? 'Low' : q === 'medium' ? 'Medium' : 'High';
  }
  set quality(q: Quality) {
    this.write('graphics', q.toLowerCase());
  }
  get frameRate(): 30 | 60 {
    return this.read('frame-limit') === '30' ? 30 : 60;
  }
  set frameRate(v: 30 | 60) {
    this.write('frame-limit', String(v));
  }
  get vibration() {
    return this.read('vibration') !== 'off';
  }
  set vibration(v: boolean) {
    this.write('vibration', v ? 'on' : 'off');
  }
  get confirmGems() {
    return this.read('confirm-gems') !== 'off';
  }
  set confirmGems(v: boolean) {
    this.write('confirm-gems', v ? 'on' : 'off');
  }
}
