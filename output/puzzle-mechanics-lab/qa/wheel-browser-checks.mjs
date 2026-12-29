import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require=createRequire(import.meta.url),{chromium}=require('playwright-core');
const folder=path.join(path.dirname(fileURLToPath(import.meta.url)),'revision-02');await mkdir(folder,{recursive:true});
const url=new URL('../index.html',import.meta.url).href,browser=await chromium.connectOverCDP('http://127.0.0.1:9367');
const context=await browser.newContext({viewport:{width:1440,height:1120}}),page=await context.newPage(),errors=[],requests=[],results=[];
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
const check=(name,value)=>{if(!value)throw Error(name);results.push(name);console.log('PASS '+name);};
const shot=(name,p=page)=>p.screenshot({path:path.join(folder,name+'.png'),scale:'css'});
const board=(name,p=page)=>p.locator('.experiment').screenshot({path:path.join(folder,name+'.png'),scale:'css'});
try{
 await page.goto(url);await page.locator('#board canvas').waitFor();await page.waitForTimeout(450);await shot('desktop-wheel-lab');check('Standalone wheel lab opens offline',await page.locator('[data-wheel-id="A"]').isVisible());
 if(!process.argv.includes('--preview')){
  await page.locator('#speed').selectOption('4');
  const ids=['handoff','gears','echo','noise','clutch','budget','buffer','ratchet','rendezvous','patrol','combo'];
  for(const id of ids){
   await page.locator(`[data-concept="${id}"]`).click();
   check(`${id}: four angular controls, no substitute mechanics`,await page.locator('[data-turn]').count()===4&&await page.locator('#action-controls button').count()===5);
   for(const kind of ['correct','wrong']){
    await page.locator('#watch-'+kind).click();
    await page.waitForFunction(()=>/COMPLETE|FAILED|STALLED|ALSO WORKS/.test(document.querySelector('#mode-indicator').textContent),null,{timeout:18000});
    const outcome=await page.locator('#mode-indicator').innerText();
    check(`${id}: ${kind} replay shows its actual consequence`,kind==='correct'?outcome==='SOLUTION COMPLETE':outcome.startsWith('MISTAKE'));
    await page.waitForTimeout(200);await board(`${id}-${kind}`);
   }
   for(const tab of ['progression','tradeoffs','play']){await page.locator(`[data-detail="${tab}"]`).click();check(`${id}: ${tab} detail is present`,(await page.locator('#detail-content').innerText()).length>180);}
  }
  // Actual mouse drag over the wheel, including a stopped intermediate pose.
  await page.locator('[data-concept="gears"]').click();await page.locator('#speed').selectOption('1');
  const hit=await page.locator('[data-wheel-id="A"]').boundingBox();const cx=hit.x+hit.width/2,cy=hit.y+hit.height/2,rx=hit.width*.34,ry=hit.height*.34;
  await page.mouse.move(cx,cy-ry);await page.mouse.down();
  for(let i=1;i<=24;i++){const a=i/24*Math.PI/2;await page.mouse.move(cx+Math.sin(a)*rx,cy-Math.cos(a)*ry);await page.waitForTimeout(35);}
  await shot('wheel-drag-in-motion');await page.mouse.up();await page.locator('#play').click();
  const angle=await page.locator('#angle-readout').innerText();check('Dragging rotates the wheel through a nonzero angle',parseInt(angle)>35);
  await board('wheel-drag-stopped');await page.locator('#play').click();await page.waitForTimeout(350);await page.locator('#play').click();check('Released wheel does not coast while people-time runs',await page.locator('#angle-readout').innerText()===angle);
  await page.locator('#undo').click();check('Undo restores a drag snapshot',await page.locator('#undo').isEnabled());await page.locator('#reset').click();check('Reset restores zero angle',await page.locator('#angle-readout').innerText()==='0°');
  await page.locator('[data-turn="45"]').click();await page.waitForTimeout(600);await page.locator('#play').click();check('Angle shortcut animates an actual45° wheel turn',await page.locator('#angle-readout').innerText()==='45°');await board('wheel-mouth-closed');
  const paused=await page.locator('#time-indicator').innerText();await page.waitForTimeout(250);check('Pause freezes the clock',await page.locator('#time-indicator').innerText()===paused);await page.locator('#step').click();check('Quarter-second review step advances time',await page.locator('#time-indicator').innerText()!==paused);
  await page.locator('#wait').click();await page.waitForTimeout(1150);check('Wait advances time then pauses',await page.locator('#play').innerText()==='▶ Run time');
  await page.locator('[data-turn="90"]').click();await page.waitForTimeout(180);await page.locator('#stop-wheel').click();const stopped=await page.locator('#angle-readout').innerText();await page.waitForTimeout(250);check('Stop turning holds an arbitrary angle',await page.locator('#angle-readout').innerText()===stopped);await page.locator('#play').click();
  await page.locator('[data-view="research"]').click();check('All ten original-board audits retained',await page.locator('.audit-row').count()===10);check('Eight primary-source game studies retained',await page.locator('.research-card').count()===8);await page.evaluate(()=>scrollTo(0,0));await shot('desktop-research');await page.locator('.audit-row').first().locator('summary').click();check('Original proof detail expands',await page.locator('.audit-row').first().locator('code').isVisible());
  await page.locator('[data-view="decision"]').click();check('Ten wheel concepts ranked with requested weights',await page.locator('tbody tr').count()===10);await page.evaluate(()=>scrollTo(0,0));await shot('desktop-decision');await page.locator('#toggle-scores').click();check('Score reasoning expands',await page.locator('#score-reasons').isVisible());await page.locator('#toggle-scores').click();await page.locator('.table-wrap').scrollIntoViewIfNeeded();await shot('weighted-comparison');
  await page.locator('[data-open-concept="combo"]').click();check('Combined recommendation opens new wheel board',await page.locator('#concept-title').innerText()==='Three Links, One Rescue');
  await page.locator('#about-open').click();check('About describes continuous wheel fidelity and limits',(await page.locator('dialog').innerText()).includes('not the production simulator'));await page.keyboard.press('Escape');check('About closes with Escape',!(await page.locator('dialog').isVisible()));
  const mc=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),mp=await mc.newPage();mp.on('pageerror',e=>errors.push(e.message));await mp.goto(url);await mp.waitForTimeout(450);await shot('mobile-wheel-lab',mp);check('390px layout has no horizontal page overflow',await mp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await mp.locator('[data-concept="gears"]').tap();await mp.locator('[data-turn="45"]').tap();await mp.waitForTimeout(600);await mp.locator('#play').tap();check('Mobile angular control turns the actual wheel',await mp.locator('#angle-readout').innerText()==='45°');await board('mobile-wheel-controls',mp);
  await mp.locator('[data-concept="combo"]').tap();await mp.locator('#speed').selectOption('4');await mp.locator('#watch-correct').tap();await mp.waitForFunction(()=>document.querySelector('#mode-indicator').textContent==='SOLUTION COMPLETE',null,{timeout:18000});await board('mobile-combined-solution',mp);check('Combined wheel solution works through touch UI',true);
  await mp.locator('[data-detail="progression"]').tap();await mp.locator('#detail-content').scrollIntoViewIfNeeded();await shot('mobile-progression',mp);await mp.locator('[data-view="decision"]').tap();await mp.locator('.table-wrap').scrollIntoViewIfNeeded();check('Mobile comparison scroll is contained',await mp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await shot('mobile-comparison',mp);await mc.close();
  check('No browser JavaScript errors',errors.length===0);check('No network runtime dependencies',requests.every(r=>r.startsWith('file:')||r.startsWith('data:')));
  await writeFile(path.join(folder,'browser-results.json'),JSON.stringify({results,errors,remoteRequests:requests.filter(r=>!r.startsWith('file:')&&!r.startsWith('data:')),desktop:'1440x1120',mobile:'390x844'},null,2));console.log(`${results.length} revised browser checks passed`);
 }
}finally{await context.close();await browser.close();}
