import { Container, Text } from 'pixi.js';
import type { Restrictions } from '../lte/net/Restrictions';
import { t } from '../localization';
import { HudDialog } from './HudDialog';
import { ink, type HudKit } from './HudKit';
import type { BoxShopHud } from './boxes/BoxShopHud';
import type { GamePlatform } from '../platform/GamePlatform';
import { hudBottomInset } from './hudBottomInset';

const width = 344;
const pad = (n: number) => String(n).padStart(2,'0');

export class RestrictionNotice {
  readonly dialog: HudDialog;
  private height = 0;
  private top = 0;
  private bottom = 0;
  private heightKey = 0; private scale = 0;
  private shopping = false;
  private waitForShop = false;
  private timer?: ReturnType<HudKit['label']>;
  private last = -1;
  private restoring = false;
  private status = '';

  constructor(private host: HTMLElement, private kit: HudKit, private access: Restrictions,
    private shop: BoxShopHud, private billing: GamePlatform['billing']) {
    this.dialog = new HudDialog(kit,'account-restriction',.75,()=>{});
  }

  sync() {
    const {dialog,access} = this;
    if (!access.current) {
      this.shopping = false;
      dialog.closeImmediately();
      return;
    }
    if (dialog.closing) dialog.closeImmediately();
    if (this.shop.open && !dialog.modal.open) {
      this.waitForShop = true;
      return;
    }
    this.last = -1;
    this.draw();
    dialog.open();
    if (this.shopping) dialog.root.visible = false;
  }

  private draw(page = 0) {
    const {dialog,kit} = this, ban = this.access.current;
    if (!ban) return;
    dialog.face.removeChildren().forEach(node => node.destroy({children:true}));
    dialog.input.begin();
    const body = new Container();
    const title = ban.scope === 'online' ? t('Online play restricted') : t('Gameplay restricted');
    // Support can type arbitrary scripts and emoji outside the active bitmap subset.
    const reason = new Text({text:ban.reason,style:{fontFamily:'system-ui',fontSize:16,fill:ink,
      wordWrap:true,wordWrapWidth:292,breakWords:true,whiteSpace:'pre',lineHeight:21,align:'center'}});
    reason.anchor.set(.5,0);
    reason.position.set(width/2,68);
    body.addChild(reason);
    // Bound the texture even for hundreds of line breaks. Page at complete characters.
    const pages: string[] = [];
    const chars = Array.from(ban.reason);
    for (let start = 0; start < chars.length;) {
      let low = start + 1, high = chars.length;
      while (low < high) {
        const middle = Math.ceil((low+high)/2);
        reason.text = chars.slice(start,middle).join('');
        if (reason.height > 156) high = middle-1;
        else low = middle;
      }
      pages.push(chars.slice(start,low).join(''));
      start = low;
    }
    reason.text = pages[page];
    let y = 84 + Math.max(30,reason.height);
    const button = (key:string, caption:string, action:'primary'|'buy'|'continue', activate:()=>void) => {
      const tile = kit.dialogButton(body,action,26,y,width-52,42,false);
      const text = kit.label(tile.face,caption,width/2,y+19,17,tile.color,'black',.5);
      text.scale.set(Math.min(1,268/Math.max(1,text.width)));
      dialog.input.set(key,{ x:26,y,width:width-52,height:44 },{label:caption,press:tile.press,activate});
      y += 50;
    };
    if (pages.length > 1) button('page', (page+1)+' / '+pages.length+' →','continue',()=>this.draw((page+1)%pages.length));
    kit.panel(body,'well',26,y,width-52,38);
    this.timer = kit.label(body,'',width/2,y+19,17,ink,true,.5);
    this.last = -1;
    y += 52;
    button('contact',t('Contact support'),'primary',()=>{
      window.location.assign('mailto:support@rockbitegames.com?subject=Everybody%20Through');
    });
    button('store',t('Shop'),'buy',()=>{
      this.shop.openRestrictedShop();
      this.shopping = true;
      dialog.root.visible = false;
    });
    if (this.billing) button('restore',this.status || t('Restore purchases'),'continue',()=>void this.restore());
    if (ban.scope === 'online') button('offline',t('Play offline'),'continue',()=>dialog.close());
    this.height = y + 14;
    kit.dialogPanel(dialog.face,0,width,this.height,title);
    dialog.face.addChild(body);
    dialog.input.end();
  }

  private async restore() {
    if (this.restoring || !this.billing) return;
    this.restoring = true;
    try {
      await this.billing.restore();
      this.status = t('Purchase check complete.');
    } catch { this.status = t('Store unavailable. Try again later.'); }
    this.restoring = false;
    if (!this.dialog.root.destroyed && this.dialog.modal.open) this.draw();
  }

  update(dt: number) {
    const {dialog,host,access} = this;
    if (this.waitForShop && !this.shop.open) {
      this.waitForShop = false;
      this.sync();
    }
    if (!dialog.modal.open) return;
    if (this.shopping) {
      if (this.shop.open) return;
      this.shopping = false;
      dialog.root.visible = true;
    }
    const scale = host.clientWidth/390;
    if (!scale) return;
    const height = host.clientHeight/scale;
    if (this.heightKey !== height || this.scale !== scale) {
      this.heightKey = height;
      this.scale = scale;
      const style = getComputedStyle(host);
      this.top = parseFloat(style.getPropertyValue('--hud-top'))/scale || 0;
      this.bottom = hudBottomInset(style,scale);
    }
    const seconds = access.seconds;
    if (this.timer && this.last !== seconds) {
      this.last = seconds;
      const clock = pad(Math.floor(seconds/3600))+':'+pad(Math.floor(seconds/60)%60)+':'+pad(seconds%60);
      this.timer.text = seconds === Infinity ? t('Permanent restriction') : seconds === 0 ?
        t('Connect to check access') : t('Time left: {time}',{time:clock});
      this.timer.scale.set(1);
      this.timer.scale.set(Math.min(1,270/Math.max(1,this.timer.width)));
    }
    dialog.layout(width,this.height,height,this.top,this.bottom);
    dialog.update(dt);
  }
}
