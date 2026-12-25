import { type Native, type PlanJob, type PlanReply, type WorkerLayout } from './packedSimulation';

let api: Native;
let plan = 0;

onmessage = ({ data }: MessageEvent<WebAssembly.Module | WorkerLayout | PlanJob>) => {
  if (data instanceof WebAssembly.Module) {
    api = new WebAssembly.Instance(data).exports as unknown as Native;
    plan = api.create();
    return;
  }
  const view = (ptr: number, length: number) => new Uint8Array(api.memory.buffer,ptr,length);
  if ('cells' in data) {
    const { left,top,width,height,cells,lanes } = data;
    view(api.layout(plan,left,top,width,height),cells.length).set(cells);
    const ptr=api.set_lanes(plan,lanes.length/2);
    new Float32Array(api.memory.buffer,ptr,lanes.length).set(lanes);
    return;
  }
  const { count,buffer,interval,lip,width,entry,speed,entryPace,obstacles,id } = data;
  const bytes = count*api.agent_size();
  view(api.resize_agents(plan,count),bytes).set(new Uint8Array(buffer,0,bytes));
  api.prepare_snapshot(plan);
  api.clear_obstacles(plan);
  for (let i=0; i<obstacles.length; i+=2) api.obstacle(plan,obstacles[i],obstacles[i+1]);
  api.predict(plan,interval,lip,width,entry,speed,entryPace);
  api.relax(plan,0,0,1); api.relax(plan,1,0,1); api.finish(plan,interval,lip,0,1);
  new Uint8Array(buffer,0,bytes).set(view(api.resize_agents(plan,count),bytes));
  const reply: PlanReply = {id,count,buffer,near:api.nearby(plan),waiting:api.waiting(plan)};
  self.postMessage(reply,{transfer:[buffer]});
};
