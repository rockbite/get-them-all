type NativeFunction = (...args: number[]) => number;
export type Native = Record<'create'|'add'|'remove'|'layout'|'set_lanes'|'clear_obstacles'|'obstacle'|'room'|'snapshot'|'prepare_snapshot'|'predict'|'relax'|'rebase'|'finish'|'commit'|
  'agent_size'|'resize_agents'|'counters'|'station_count'|'doors'|'door_count'|'nearby'|'waiting'|'planes'|'suspend_draw'|'draw_plan'|'draw_ids'|'draw_row'|'neighbors'|'neighbor_ids'|'count_visible'|'gait'|'placement'|'motion'|'by_station'|'pose', NativeFunction>
  & { memory: WebAssembly.Memory };

export interface PlanReply {
  id: number; count: number; buffer: ArrayBuffer; near: number; waiting: number;
}
export interface PlanJob {
  id: number; count: number; buffer: ArrayBuffer; entryPace: number; obstacles: number[];
  interval: number; lip: number; width: number; entry: number; speed: number;
}
export interface WorkerLayout {
  left: number; top: number; width: number; height: number; cells: Uint8Array; lanes: Float32Array;
}
