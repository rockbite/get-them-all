import { LabRenderer } from './renderer.js';
import { Simulator } from './wheel-engine.mjs';
import concepts from './concepts.json';
import { escape, researchView, decisionView, conceptDetails } from './views.mjs';
const $=s=>document.querySelector(s),shortlist=new Set(['gears','clutch','noise']);
$('#app').innerHTML=`
<header class="topbar"><a href="#handoff" class="brand"><span class="brand-icon">✣</span><span>GET THEM OUT<small>WHEEL DOOR DESIGN LAB / 2026</small></span></a><span class="review-tag"><i></i> REVISION 02 · WHEEL DOORS ONLY</span><button id="about-open" class="icon-button" aria-label="About this presentation">?</button></header>
<main><div class="masthead"><div><span class="eyebrow">SAME CORE MECHANIC · TEN NEW RELATIONSHIPS</span><h1>Same wheel. New thinking<span>.</span></h1></div><p>Four compartments. Real angular motion.<br> Timing and interactions change the plan.</p></div>
<nav class="main-nav" aria-label="Presentation sections"><button data-view="research">01 <span>Diagnosis & research</span></button><button data-view="lab" class="active">02 <span>Wheel mechanic lab</span><b>10</b></button><button data-view="decision">03 <span>Compare & decide</span></button></nav>
<section id="research-view" class="view hidden"></section><section id="decision-view" class="view hidden"></section>
<section id="lab-view" class="view"><div class="lab-grid">
<aside class="concept-nav"><span class="eyebrow">ONE INPUT · TEN NEW QUESTIONS</span><div class="concept-list">${concepts.map((c,i)=>`<button data-concept="${c.id}" class="concept-link"><span class="concept-number">${i===10?'+':String(i+1).padStart(2,'0')}</span><span><strong>${escape(c.name)}</strong><small>${escape(c.dimension)}</small></span>${shortlist.has(c.id)?'<i class="shortlist-dot">●</i>':''}</button>`).join('')}</div><p class="nav-foot"><i class="shortlist-dot">●</i> Recommended first<br><span>Every mechanical action turns a four-compartment wheel.</span></p></aside>
<div class="experiment"><div class="experiment-top"><div><span id="concept-kicker" class="eyebrow"></span><h2 id="concept-title"></h2></div><span id="complexity" class="scope-tag"></span></div>
<div class="core-rail">FOUR POCKETS · CARRY OCCUPANTS · ANGLE OPENS & CLOSES MOUTHS</div>
<div class="board-shell"><div class="board-topline"><span id="time-indicator">TIME 0.0s</span><span id="rescue-indicator"></span><span id="mode-indicator">YOUR EXPERIMENT</span></div><div id="board"></div><div class="board-legend"><span><i class="dot human"></i> Person</span><span><i class="dot zombie"></i> Zombie</span><span><i class="dot exit"></i> Rescue</span><span>Drag around a wheel to turn it</span></div></div>
<div id="mechanic-metrics"></div><div id="live-message" role="status" aria-live="polite"></div>
<div class="wheel-input"><div class="wheel-selection"><span class="eyebrow">SELECT WHEEL</span><div id="wheel-selectors"></div><span id="angle-readout"></span></div><div id="action-controls" class="action-controls"><button data-turn="-90" class="mechanic-control">↶ 90°</button><button data-turn="-45" class="mechanic-control">↶ 45°</button><button data-turn="45" class="mechanic-control">↷ 45°</button><button data-turn="90" class="mechanic-control">↷ 90°</button><button id="stop-wheel" class="mechanic-control">Stop turning</button></div><div id="pocket-readout"></div></div>
<div class="playback-bar"><div class="transport"><button id="play" class="primary">▶ Run time</button><button id="step" class="secondary">+0.25s</button><button id="wait" class="secondary">Wait 1s</button><button id="undo" class="secondary">↶ Undo</button><button id="reset" class="icon-button" aria-label="Reset board">↺</button></div><label class="speed-label">Speed <select id="speed" aria-label="Playback speed"><option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option></select></label></div>
<div class="demo-bar"><span>Watch the same rules in action</span><button id="watch-wrong">Watch a mistake</button><button id="watch-correct">Watch the solution →</button></div><div id="replay-caption"></div>
<p class="model-note">Continuous concept simulation · angular shortcuts, pause and undo are review aids · no game saves</p></div>
<aside class="concept-summary"><span class="eyebrow">THE NEW QUESTION</span><h3 id="concept-question"></h3><div class="summary-line"></div><span class="eyebrow">THE ADDED RELATIONSHIP</span><p id="concept-extension"></p><div class="insight"><span>WHAT STAYS THE SAME</span><p id="concept-wheel-rule"></p></div><div class="lab-help"><strong>Turn the wheel, then observe.</strong><p>Drag the orange blades or use angular shortcuts. People keep moving after the handle stops. Pause time to inspect a plan; +0.25s advances the same simulation.</p><p>The numbered studs identify permanent pockets. Every wheel has four, including empty ones.</p></div></aside>
<div class="concept-deep"><div class="detail-tabs" role="tablist" aria-label="Concept details"><button data-detail="play" class="active" role="tab">Wheel rule & solution</button><button data-detail="progression" role="tab">Difficulty & combinations</button><button data-detail="tradeoffs" role="tab">Scope & risks</button></div><div id="detail-content" role="tabpanel"></div></div>
</div></section><footer><span>GET THEM OUT / WHEEL DOOR RESEARCH</span><span>10 wheel concepts + 1 combination · Production game unchanged</span></footer></main>
<dialog id="about"><button id="about-close" class="icon-button" aria-label="Close about">×</button><span class="eyebrow">REVISION 02 · THE CORE RULE IS FIXED</span><h2>Every concept turns the same wheel.</h2><p>The only mechanical input is selecting and rotating a four-compartment wheel. The orange blades and occupants turn together; ivory surrounds and corridor mouths remain fixed. Mouth clearance is checked continuously, including during rotation. Releasing a manual drag stops its rotation.</p><p>Gear links, delayed transmissions, weight clutches, crank attraction and timing constraints are explicit proposed additions. They do not replace the wheel with a binary door or introduce separate switches.</p><p>This is a presentation-only continuous model. It preserves pocket identity, angular carrying, geometric passage and capacity. It simplifies body clearance, routing and encounters; it is not the production simulator or a claim of numerical parity. Contact in a shared compartment resolves immediately here.</p><p>Angle buttons, pause, time step and undo are review aids. Harder variations are written proposals; each concept has one playable teaching board. A stalled example can often be repaired by continuing to turn the wheels.</p><p>All code, art geometry and fonts are included in this offline file. Research links open separately. No player storage, live services, production layouts or actual game rules are changed. The presentation is intentionally silent; crank attraction is shown visually.</p></dialog>`;
let selected=concepts[0],sim=new Simulator(selected.id),currentView='lab',detail='play',playing=false,replay=null,waitRemaining=null,previous=0,uiStamp='',drawingStamp='',lastPaint=0,outcomeNote='';
const renderer=new LabRenderer($('#board'),()=>{});
const terminal=()=>['won','failed'].includes(sim.state.status);
function pause(){playing=false;$('#play').textContent='▶ Run time';}
function play(){if(terminal())return;playing=true;$('#play').textContent='Ⅱ Pause';}
function takeControl(){pause();outcomeNote='';replay=null;waitRemaining=null;$('#replay-caption').textContent='';$('#mode-indicator').textContent='YOUR EXPERIMENT';}
renderer.setInteractionCallbacks({
 onSelectWheel(id){sim.select(id);refresh(true);},
 onDragStart(id){takeControl();sim.remember();sim.select(id);refresh(true);},
 onDrag(id,radians){if(sim.drag(id,radians))play();refresh(false);},
 onDragEnd(){sim.stop();refresh(true);},
});
function refresh(force=false){
 renderer.setScene(sim.scene());
 $('#time-indicator').textContent=`TIME ${sim.state.time.toFixed(1)}s`;$('#rescue-indicator').textContent=`${sim.rescued} / ${sim.total} RESCUED`;
 const w=sim.state.wheels.find(w=>w.id===sim.selected),angle=((w.angle*180/Math.PI)%360+360)%360;
 $('#angle-readout').textContent=`${angle.toFixed(0)}°${w.locked?' · drive locked':''}`;
 const stamp=sim.state.wheels.map(w=>`${w.id}:${w.locked}:${w.id===sim.selected}`).join('|');
 if(stamp!==uiStamp||force){uiStamp=stamp;$('#wheel-selectors').innerHTML=sim.state.wheels.map(w=>`<button data-wheel="${w.id}" class="wheel-selector ${w.id===sim.selected?'selected':''}" aria-pressed="${w.id===sim.selected}">${w.id}${w.locked?' · locked':''}</button>`).join('');}
 const counts=[0,1,2,3].map(p=>{const a=sim.state.actors.filter(a=>a.status==='alive'&&['wheel','entering'].includes(a.area)&&a.wheel===w.id&&a.pocket===p);return`<span><b>${p+1}</b> ${a.filter(a=>a.kind==='human').length} ${a.filter(a=>a.kind==='human').length===1?'person':'people'}${a.some(a=>a.kind==='zombie')?' · '+a.filter(a=>a.kind==='zombie').length+' zombie':''}</span>`;}).join('');
 if(counts!==drawingStamp){drawingStamp=counts;$('#pocket-readout').innerHTML=counts;}
 const metrics=sim.metrics().map(s=>`<span>${escape(s)}</span>`).join('');if($('#mechanic-metrics').innerHTML!==metrics)$('#mechanic-metrics').innerHTML=metrics;
 $('#live-message').textContent=terminal()?sim.state.message:outcomeNote||sim.state.message;$('#live-message').className=outcomeNote&&!terminal()?'waiting':sim.state.status;
 for(const b of document.querySelectorAll('[data-turn]'))b.disabled=terminal()||!!w.locked;
 $('#play').disabled=terminal();$('#step').disabled=terminal();$('#wait').disabled=terminal();$('#stop-wheel').disabled=!sim.busy;$('#undo').disabled=!sim.history.length;
 if(terminal()){pause();if(replay)finishReplay();}
}
function showDetail(which){detail=which;for(const b of document.querySelectorAll('[data-detail]')){const active=b.dataset.detail===which;b.classList.toggle('active',active);b.setAttribute('aria-selected',String(active));}$('#detail-content').innerHTML=conceptDetails(selected,which);}
function selectConcept(id,scroll=true){
 takeControl();selected=concepts.find(c=>c.id===id)||concepts[0];sim=new Simulator(selected.id);renderer.actorRecords.clear();uiStamp=drawingStamp='';
 for(const b of document.querySelectorAll('[data-concept]')){const active=b.dataset.concept===selected.id;b.classList.toggle('selected',active);b.setAttribute('aria-current',String(active));}
 $('#concept-kicker').textContent=selected.id==='combo'?'COMBINED WHEEL EXPERIMENT':`WHEEL CONCEPT ${String(concepts.indexOf(selected)+1).padStart(2,'0')} / 10`;
 $('#concept-title').textContent=selected.name;$('#complexity').textContent=selected.id==='combo'?'Combined scope':selected.complexity.label+' scope';
 $('#concept-question').textContent=selected.question;$('#concept-extension').textContent=selected.extension;$('#concept-wheel-rule').textContent=selected.wheelRule;
 showDetail(detail);refresh(true);history.replaceState(null,'','#'+selected.id);if(scroll&&currentView==='lab')$('#lab-view').scrollIntoView({block:'start',behavior:'smooth'});
}
function setView(view){pause();currentView=view;for(const b of document.querySelectorAll('[data-view]')){b.classList.toggle('active',b.dataset.view===view);b.setAttribute('aria-current',String(b.dataset.view===view));}for(const id of ['research','lab','decision'])$('#'+id+'-view').classList.toggle('hidden',id!==view);if(view==='research'&&!$('#research-view').innerHTML)$('#research-view').innerHTML=researchView();if(view==='decision'&&!$('#decision-view').innerHTML)$('#decision-view').innerHTML=decisionView();if(view==='lab')renderer.resize();history.replaceState(null,'',view==='lab'?'#'+selected.id:'#'+view);}
function finishReplay(){
 const kind=replay?.kind;pause();replay=null;
 if(sim.state.status==='won')$('#mode-indicator').textContent=kind==='wrong'?'THIS PLAN ALSO WORKS':'SOLUTION COMPLETE';
 else if(sim.state.status==='failed')$('#mode-indicator').textContent='MISTAKE · RESCUE FAILED';
 else{outcomeNote=selected.wrong+' You can keep experimenting or Undo.';$('#mode-indicator').textContent='MISTAKE · PLAN STALLED';$('#live-message').textContent=outcomeNote;$('#live-message').className='waiting';}
}
function nextPhase(){
 if(!replay)return;replay.index++;
 if(replay.index>=replay.phases.length){finishReplay();return;}
 const p=replay.phases[replay.index];$('#replay-caption').textContent=p.caption||'';replay.wait=p.wait||0;replay.turning=!!p.wheel;
 if(p.wheel)sim.turn(p.wheel,p.degrees);replay.turning=sim.busy;
}
function startReplay(kind){takeControl();sim.reset();renderer.actorRecords.clear();replay={kind,phases:sim.config[kind],index:-1,turning:false,wait:0};$('#mode-indicator').textContent=kind==='correct'?'SOLUTION REPLAY':'MISTAKE REPLAY';nextPhase();play();refresh(true);}
function tick(dt){
 sim.update(dt);
 if(replay&&!terminal()){
  if(replay.turning){if(!sim.busy)replay.turning=false;}
  else{replay.wait-=dt;if(replay.wait<=1e-6)nextPhase();}
 }
 if(waitRemaining!==null){waitRemaining-=dt;if(waitRemaining<=0){waitRemaining=null;pause();}}
}
document.addEventListener('click',event=>{
 const b=event.target.closest('button');if(!b)return;
 if(b.dataset.view)setView(b.dataset.view);if(b.dataset.concept)selectConcept(b.dataset.concept);if(b.dataset.detail)showDetail(b.dataset.detail);
 if(b.dataset.openConcept){selectConcept(b.dataset.openConcept,false);setView('lab');$('.main-nav').scrollIntoView({behavior:'smooth',block:'start'});}
 if(b.dataset.wheel){sim.select(b.dataset.wheel);refresh(true);}
 if(b.dataset.turn){takeControl();if(sim.turn(sim.selected,Number(b.dataset.turn)))play();refresh(true);}
 if(b.id==='toggle-scores'){$('#score-reasons').classList.toggle('hidden');b.textContent=$('#score-reasons').classList.contains('hidden')?'Show score reasoning':'Hide score reasoning';}
});
$('#play').onclick=()=>{if(playing)pause();else{if(!replay)sim.remember();play();}};
$('#step').onclick=()=>{pause();if(!replay)sim.remember();tick(.25);refresh(true);};
$('#wait').onclick=()=>{takeControl();sim.remember();sim.stop();waitRemaining=1;play();refresh(true);};
$('#stop-wheel').onclick=()=>{sim.remember();sim.stop();replay=null;$('#mode-indicator').textContent='YOUR EXPERIMENT';refresh(true);};
$('#undo').onclick=()=>{takeControl();sim.undo();uiStamp=drawingStamp='';refresh(true);};
$('#reset').onclick=()=>{takeControl();sim.reset();renderer.actorRecords.clear();uiStamp=drawingStamp='';refresh(true);};
$('#watch-correct').onclick=()=>startReplay('correct');$('#watch-wrong').onclick=()=>startReplay('wrong');
$('#about-open').onclick=()=>{pause();$('#about').showModal();};$('#about-close').onclick=()=>$('#about').close();$('#about').onclick=e=>{if(e.target===$('#about'))$('#about').close();};
document.addEventListener('visibilitychange',()=>{if(document.hidden){pause();sim.stop();}});
document.addEventListener('keydown',e=>{if(e.code==='Space'&&!['BUTTON','SELECT','INPUT'].includes(document.activeElement.tagName)&&currentView==='lab'&&!$('#about').open){e.preventDefault();$('#play').click();}});
function animate(now){const dt=Math.min(.05,Math.max(0,(now-previous)/1000));previous=now;if(currentView==='lab'&&!document.hidden){if(playing)tick(dt*Number($('#speed').value));if(now-lastPaint>1000/30){refresh();renderer.draw(now);lastPaint=now;}else renderer.draw(now);}requestAnimationFrame(animate);}
const initial=location.hash.slice(1);selectConcept(concepts.some(c=>c.id===initial)?initial:'handoff',false);if(initial==='research'||initial==='decision')setView(initial);requestAnimationFrame(animate);
window.addEventListener('pagehide',()=>pause());
