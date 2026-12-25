import type { Container } from 'pixi.js';

/** Frames the work being performed while keeping every object in the same world. */
export class TrainStoryCamera {
  private width = 390;
  private height = 390;
  private ready = false;
  private x = 0;
  private y = 0;
  private scale = 1;

  constructor(private readonly stage: Container) {}

  layout(width: number, height: number) {
    this.width = width; this.height = height;
    this.ready = false;
  }

  update(dt: number, quest: number, route: number, crane: number, questTime: number) {
    const { width, height } = this;
    let bridgeFocus = Math.max(0, 1 - Math.abs(route - 1));
    if (quest === 5) bridgeFocus *= 1 - Math.sin(Math.min(1, questTime / 4) * Math.PI);
    const zoom = 1 - crane * .18;
    let scale = Math.min(width / 370, height / 370) * (zoom + (.82 - zoom) * bridgeFocus);
    const normalX = (width - 390 * scale) / 2 + crane * 41 * scale;
    let x = normalX + (width / 2 - 308 * scale - normalX) * bridgeFocus;
    let y = Math.max(0, (height - 390 * scale) / 2 - 20) * (1 - bridgeFocus);
    if (quest >= 1 && quest <= 3) {
      const focusX = quest === 3 ? 145 : quest === 2 ? 249 : 257;
      const focusY = quest === 3 ? 265 : quest === 2 ? 132 : 150;
      const detailZoom = quest === 3 ? 1.22 : quest === 2 ? 1.46 : 1.28;
      scale = Math.min(width / 390, height / 390) * detailZoom;
      x = width / 2 - focusX * scale;
      y = height * .48 - focusY * scale;
    }
    const blend = this.ready ? 1 - Math.exp(-dt * 5) : 1;
    this.x += (x - this.x) * blend; this.y += (y - this.y) * blend;
    this.scale += (scale - this.scale) * blend;
    this.stage.position.set(this.x, this.y); this.stage.scale.set(this.scale);
    this.ready = true;
  }
}
