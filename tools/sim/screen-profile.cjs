/** Runs inside the isolated game page after its normal 60 Hz traffic has warmed.
 * Consecutive frozen phases retain one physical frame and its foreground HUD.
 */
module.exports = async function profile(seconds) {
  const { view, hud } = window.screenProbe;
  const w = view.world, batch = w.crowd.dense;
  const originals = [], elapsed = {};
  function time(owner, name, label) {
    const fn = owner[name];
    originals.push(() => { owner[name] = fn; });
    owner[name] = function(...args) {
      const start = performance.now();
      try { return fn.apply(this,args); }
      finally { elapsed[label] = (elapsed[label] ?? 0) + performance.now() - start; }
    };
  }
  time(w.plaza.dense, 'tick', 'denseSimulation');
  time(batch, 'draw', 'densePlacementAndUpload');
  time(w,'update','worldInclDense');
  time(view.renderer,'render','renderSubmission');
  time(hud,'update','hudUpdate');
  time(view.ui,'render','hudSubmission');
  const liveUpdate=w.update, uiUpdate=hud.update;
  const root=batch.batch.root;
  const result=[];
  async function windowFrames(label, duration) {
    const values=[], intervals=[];
    let start, first, previous;
    const keep=()=>({submitted:batch.batch.geometry.instanceCount,denseResidents:w.plaza.dense.people.length,gateAngle:w.gate.angle});
    const begin=keep();
    await new Promise(resolve => {
      view.start(now=>{
        start ??= now;
        if (now-start>=2000) {
          first ??= now;
          if (previous!==undefined) {intervals.push(now-previous); values.push({...elapsed});}
          previous=now;
          if (now-first>=duration*1000) {
            void view.renderer.setAnimationLoop(null);
            resolve();
          }
        }
        for(const name in elapsed) elapsed[name]=0;
      },dt=>hud.update(dt));
    });
    const median=xs=>xs.sort((a,b)=>a-b)[Math.floor(xs.length*.5)];
    result.push({label,seconds:(previous-first)/1000,frames:intervals.length,fps:1000*intervals.length/(previous-first),
      frameMsMedian:median(intervals),frameMsP95:intervals[Math.floor(intervals.length*.95)],
      cpuMedians:Object.fromEntries(Object.keys(elapsed).map(k=>[k,median(values.map(v=>v[k]??0))])),
      begin,end:keep()});
  }
  try {
    await windowFrames('live',seconds);
    // Keep all published buffers, camera matrices, actor poses and the HUD from this exact frame.
    w.update=()=>{}; hud.update=()=>{};
    await windowFrames('frozen-with-people',3);
    root.visible=false;
    await windowFrames('frozen-people-draw-hidden',3);
    root.visible=true;
    await windowFrames('frozen-draw-restored',3);
    w.update=liveUpdate; hud.update=uiUpdate;
    await windowFrames('live-restored',seconds);
    return result;
  } finally {
    root.visible=true; w.update=liveUpdate; hud.update=uiUpdate;
    for(const restore of originals.reverse()) restore();
  }
};
