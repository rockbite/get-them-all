interface RowView { visible: boolean; y: number }

/** Keep overlapping ranks bound and give each entering rank a view that just left the viewport. */
export class LeaderboardRowWindow<T extends RowView> {
  private readonly active = new Map<number, T>();
  private readonly spare: T[] = [];
  private first = 0;
  private end = 0;

  constructor(private stride: number, private create: () => T, private bind: (row: T, index: number) => void) {}

  update(offset: number, height: number, count: number) {
    const first = Math.max(0, Math.min(count, Math.floor(offset / this.stride)));
    const end = height <= 0 ? first : Math.max(first, Math.min(count, Math.ceil((offset + height) / this.stride)));
    if (first === this.first && end === this.end) return;
    const previouslyHidden = this.spare.length;
    for (const [index, row] of this.active) {
      if (index >= first && index < end) continue;
      this.active.delete(index);
      this.spare.push(row);
    }
    for (let index = first; index < end; index++) {
      if (index >= this.first && index < this.end) continue;
      const row = this.spare.pop() ?? this.create();
      this.bind(row, index);
      row.y = index * this.stride;
      row.visible = true;
      this.active.set(index, row);
    }
    for (let i = previouslyHidden; i < this.spare.length; i++) this.spare[i].visible = false;
    this.first = first;
    this.end = end;
  }

  clear() {
    this.active.clear();
    this.spare.length = 0;
    this.first = 0;
    this.end = 0;
  }
}
