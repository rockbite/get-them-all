import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright-core');
const folder=path.dirname(fileURLToPath(import.meta.url));
const url=new URL('../index.html',import.meta.url).href;
const browser=await chromium.connectOverCDP('http://127.0.0.1:9367');
const context=await browser.newContext({viewport:{width:1440,height:1050}});
const page=await context.newPage();
const errors=[],requests=[],results=[];
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
const capture=async(name,target=page)=>target.screenshot({path:path.join(folder,name+'.png'),scale:'css'});
const check=(name,truth)=>{if(!truth)throw new Error(name);results.push(name);console.log('PASS '+name);};
try{
  await page.goto(url);await page.locator('#board canvas').waitFor();await page.waitForTimeout(500);
  await capture('desktop-lab');check('Offline HTML opens a visible WebGL board',await page.locator('#board canvas').isVisible());
  if(process.argv.includes('--preview')){console.log('Preview captured');}
  else{
    const ids=['relay','rotor','lure','rhythm','battery','linked','balance','flood','key','echo','combo'];
    await page.locator('#speed').selectOption('4');
    for(const id of ids){
      await page.locator(`[data-concept="${id}"]`).click();
      for(const kind of ['correct','wrong']){
        await page.locator('#watch-'+kind).click();
        const expected=kind==='correct'?'won':['linked','balance'].includes(id)?'blocked':'failed';
        await page.waitForFunction(expected=>document.querySelector('#live-message').classList.contains(expected),expected,{timeout:15000});
        check(`${id} ${kind} replay reaches visible ${expected}`,true);
        await page.waitForTimeout(450);await page.locator('.experiment').screenshot({path:path.join(folder,`${id}-${kind}.png`),scale:'css'});
      }
      for(const detail of ['progression','tradeoffs','play']){await page.locator(`[data-detail="${detail}"]`).click();check(`${id} ${detail} content is visible`,(await page.locator('#detail-content').innerText()).length>150);}
    }
    // Inputs, not state mutation, exercise a free solution and recovery.
    await page.locator('[data-concept="relay"]').click();
    await page.getByRole('button',{name:'HOLD A',exact:true}).click();
    check('On-board fixture arms the volunteer',await page.locator('[data-action="hold"]').getAttribute('aria-pressed')==='true');
    await page.locator('#step').click();await page.locator('#undo').click();check('Undo restores beat zero',await page.locator('#beat-indicator').innerText()==='BEAT 00');
    await page.locator('#reset').click();check('Reset restores initial control state',await page.locator('[data-action="hold"]').getAttribute('aria-pressed')==='false');
    await page.locator('#speed').selectOption('1');await page.locator('#play').click();await page.waitForTimeout(1050);await page.locator('#play').click();const paused=await page.locator('#beat-indicator').innerText();await page.waitForTimeout(1050);check('Run and Pause stop automatic advancement',await page.locator('#beat-indicator').innerText()===paused);
    await page.locator('[data-concept="battery"]').click();await page.locator('[data-action="A"]').click();await page.locator('#step').click();await page.locator('#step').click();await page.locator('[data-action="B"]').click();check('Manual occupied-bridge transfer fails visibly',await page.locator('#live-message').getAttribute('class')==='failed');await page.locator('#undo').click();check('Undo restores the person and usable controls',await page.locator('#step').isEnabled());
    await page.locator('[data-concept="rotor"]').click();await page.locator('#step').click();await page.locator('#step').click();await page.locator('#step').click();await page.waitForTimeout(450);await capture('rotor-aboard');await page.locator('[data-action="rotate"]').click();await page.waitForTimeout(80);await capture('rotor-turning');await page.waitForTimeout(500);await capture('rotor-turned');
    await page.locator('[data-view="research"]').click();check('All ten existing boards are included',await page.locator('.audit-row').count()===10);check('Eight reference games are included',await page.locator('.research-card').count()===8);await capture('desktop-research');
    for(const row of await page.locator('.audit-row').all()){await row.locator('summary').click();check('Expanded board includes proof',await row.locator('code').isVisible());}
    await page.locator('.audit-list').screenshot({path:path.join(folder,'all-ten-audits.png')});
    await page.locator('.research-grid').first().scrollIntoViewIfNeeded();await capture('research-sources');
    await page.locator('[data-view="decision"]').click();await page.evaluate(()=>scrollTo(0,0));await capture('desktop-decision');check('All ten concepts are ranked',await page.locator('tbody tr').count()===10);await page.locator('#toggle-scores').click();check('Score reasoning expands',await page.locator('#score-reasons').isVisible());await page.locator('#toggle-scores').click();check('Score reasoning collapses',!(await page.locator('#score-reasons').isVisible()));
    await page.locator('.table-wrap').scrollIntoViewIfNeeded();await capture('weighted-comparison');
    await page.locator('[data-open-concept="combo"]').click();check('Combined recommendation opens its playable board',await page.locator('#concept-title').innerText()==='Three Rules, One Rescue');
    await page.locator('#about-open').click();check('About dialog opens',await page.locator('dialog').isVisible());await page.keyboard.press('Escape');check('Escape closes about',!(await page.locator('dialog').isVisible()));
    const mobileContext=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const mobile=await mobileContext.newPage();mobile.on('pageerror',e=>errors.push(e.message));await mobile.goto(url);await mobile.waitForTimeout(600);await capture('mobile-lab-top',mobile);
    check('Mobile page has no horizontal overflow',await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await mobile.locator('#action-controls').scrollIntoViewIfNeeded();await capture('mobile-lab-controls',mobile);await mobile.locator('[data-action="hold"]').tap();await mobile.locator('#step').tap();check('Mobile touch changes the simulation',await mobile.locator('#beat-indicator').innerText()==='BEAT 01');
    await mobile.locator('[data-concept="combo"]').tap();await mobile.locator('#speed').selectOption('4');await mobile.locator('#watch-correct').tap();await mobile.waitForFunction(()=>document.querySelector('#live-message').classList.contains('won'),null,{timeout:15000});await mobile.locator('.experiment').screenshot({path:path.join(folder,'mobile-combo.png'),scale:'css'});
    await mobile.locator('[data-detail="progression"]').tap();await mobile.locator('#detail-content').scrollIntoViewIfNeeded();await capture('mobile-progression',mobile);
    await mobile.locator('[data-view="research"]').tap();check('Mobile research fits viewport',await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await mobile.evaluate(()=>scrollTo(0,0));await capture('mobile-research',mobile);
    await mobile.locator('[data-view="decision"]').tap();await mobile.locator('.table-wrap').scrollIntoViewIfNeeded();check('Comparison table scroll is contained',await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await capture('mobile-comparison',mobile);
    await mobileContext.close();check('No browser JavaScript errors',errors.length===0);check('No remote runtime dependencies',requests.every(r=>r.startsWith('file:')||r.startsWith('data:')));
    await writeFile(path.join(folder,'browser-results.json'),JSON.stringify({results,errors,remoteRequests:requests.filter(r=>!r.startsWith('file:')&&!r.startsWith('data:')),desktop:'1440x1050',mobile:'390x844'},null,2));
    console.log(`${results.length} browser checks passed`);
  }
}finally{await context.close();await browser.close();}
