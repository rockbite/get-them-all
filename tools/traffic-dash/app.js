const byId = id => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const detailUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });
let last;
let walkers = [];
const flags = new Map();
const countryNames = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });

function updateCrowd(countries, players) {
  const entries = Object.entries(countries).sort(([a, n], [b, m]) => m - n || a.localeCompare(b));
  const caption = [];
  const chips = [];
  const slots = Math.min(34, players);
  const parade = [];
  let cumulative = 0;
  for (const [code, count] of entries) {
    const valid = /^[A-Z]{2}$/.test(code);
    const name = valid && countryNames.of(code) || 'Unknown country';
    caption.push(name + ' · ' + count);
    const chip = document.createElement('span');
    if (valid && name !== 'Unknown country') {
      if (!flags.has(code)) {
        const image = new Image();
        image.src = '/flags/' + code.toLowerCase() + '.png';
        flags.set(code, image);
      }
      const icon = flags.get(code).cloneNode();
      icon.alt = '';
      icon.onerror = () => icon.remove();
      chip.append(icon);
    }
    chip.append(name + ' · ' + count);
    chips.push(chip);
    cumulative += count;
    // Sample the midpoint of each slot to preserve the live mix when the scene is full.
    while (parade.length < slots && (parade.length + 0.5) * players / slots < cumulative) {
      parade.push(code);
    }
  }
  walkers = parade;
  byId('geo').replaceChildren(...chips);
  const description = caption.join(', ') || 'No active players';
  park.setAttribute('aria-label', description);
  park.title = description;
}

function showVersions(versions, players) {
  const rows = Object.entries(versions)
    .sort(([a, n], [b, m]) => m - n || b.localeCompare(a, 'en', { numeric: true }))
    .map(([version, count]) => {
      const row = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = version || 'Unknown';
      const detail = document.createElement('b');
      detail.textContent = count.toLocaleString() + ' · ' + (100 * count / players).toFixed(1) + '%';
      row.append(label, detail);
      return row;
    });
  const list = byId('versions');
  list.replaceChildren(...rows);
  if (!rows.length) list.appendChild(document.createElement('li')).textContent = 'No active players';
}

function showPurchases(rows, sampledAt) {
  const items = rows.map(([sku, price, bought]) => {
    const item = document.createElement('li');
    const name = document.createElement('span');
    const short = sku.replace(/^com\.rockbite\.getthemout\./, '');
    const pack = /^(gems|ad_tickets)_(\d+)$/.exec(short);
    name.textContent = pack ? pack[2] + (pack[1] === 'gems' ? ' Gems' : ' Ad Tickets')
      : short.replaceAll('_', ' ').replace(/\b[a-z]/g, c => c.toUpperCase()) || 'Unknown item';
    name.title = sku;
    const amount = document.createElement('b');
    amount.textContent = price == null ? 'Unpriced' : usd.format(price);
    const time = document.createElement('time');
    const minutes = Math.max(0, Math.floor((sampledAt - bought) / 60000));
    time.textContent = minutes < 1 ? 'Just now' : minutes < 60 ? minutes + 'm ago' : Math.floor(minutes / 60) + 'h ago';
    time.dateTime = new Date(bought).toISOString();
    time.title = new Date(bought).toLocaleString();
    item.append(name, amount, time);
    return item;
  });
  const list = byId('sales');
  list.replaceChildren(...items);
  if (!items.length) list.appendChild(document.createElement('li')).textContent = 'No purchases in the last 24 hours';
}

function metric(id, value, before, format) {
  const label = byId(id);
  label.textContent = format(value);
  if (before == null || format(before) === format(value) || reduced.matches) return;
  const start = performance.now();
  function frame(now) {
    const t = Math.min(1, (now - start) / 650);
    label.textContent = format(before + (value - before) * (1 - (1 - t) ** 3));
    if (t < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  if (value <= before) return;
  label.animate([{transform:'scale(1)'},{transform:'scale(1.065) rotate(-1deg)'},{transform:'scale(1)'}], 550);
  const delta = label.nextElementSibling;
  delta.textContent = '+' + format(value - before);
  delta.animate([{opacity:0,transform:'translateY(4px)'},{opacity:1,offset:.15},{opacity:1,offset:.76},{opacity:0,transform:'translateY(-8px)'}], 2000);
}

function chart(values) {
  const peak = Math.max(...values);
  byId('peak').textContent = peak;
  const top = Math.max(4, Math.ceil(peak / 4) * 4);
  const plot = byId('plot');
  const width = plot.clientWidth || 600, height = 118;
  const points = values.map((n,i) => [28 + (width-35)*i/(values.length-1), height-7-(height-18)*n/top]);
  const path = points.map(([x,y], i) => (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1)).join(' ');
  const lines = [0,top/2,top].map(n => {
    const y = height-7-(height-18)*n/top;
    return '<path d="M28 '+y+'H'+width+'" stroke="#dfd9e4" stroke-dasharray="3 4"/><text y="'+(y+3)+'" font-size="10" fill="#81788a">'+n+'</text>';
  }).join('');
  const [x,y] = points.at(-1);
  const marks = points.map(([cx,cy],i) => '<circle cx="'+cx+'" cy="'+cy+'" r="8" fill="transparent"><title>'+
    (i === 29 ? 'Now' : (29-i)+' min ago')+' · '+values[i]+' active players</title></circle>').join('');
  plot.innerHTML = '<svg aria-hidden="true" viewBox="0 0 '+width+' '+height+'"><defs><linearGradient id="fill" x2="0" y2="1"><stop stop-color="#aa7cec" stop-opacity=".46"/><stop offset="1" stop-color="#dcc9ff" stop-opacity=".15"/></linearGradient></defs>'+
    lines+'<path d="'+path+'V111H28Z" fill="url(#fill)"/><path d="'+path+'" fill="none" stroke="#8550c7" stroke-width="3" stroke-linejoin="round"/>'+
    '<circle cx="'+x+'" cy="'+y+'" r="5" fill="#7944b9" stroke="white" stroke-width="2"/>'+marks+'</svg>';
  plot.setAttribute('aria-label','Active player history. Current '+values.at(-1)+', low '+Math.min(...values)+', peak '+peak+'.');
}

// A miniature parade follows the live headcount, up to the visible capacity of the card.
const park = byId('park');
const ctx = park.getContext('2d');
function landscape(seconds) {
  const w = Math.round(park.clientWidth/2), h = Math.round(park.clientHeight/2);
  if (w < 1 || h < 1) return;
  if (park.width !== w || park.height !== h) { park.width = w; park.height = h; }
  function rect(x,y,width,height,color) { ctx.fillStyle=color; ctx.fillRect(Math.floor(x),Math.floor(y),width,height); }
  ctx.clearRect(0,0,w,h);
  const ground = h-10;
  // Clouds and the stepped outline of a distant hillside.
  for (const position of [.16,.52,.76]) {
    const x = (w * position + seconds * .55) % (w + 22) - 11;
    rect(x,10,20,3,'#eee1ff'); rect(x+4,7,10,3,'#eee1ff');
  }
  for (let x=0; x<w; x+=4) {
    const rise = Math.round(3+3*Math.sin(x*.039)+1.8*Math.cos(x*.091));
    rect(x,ground-3-rise,4,9+rise,'#a999cd');
  }
  rect(0,ground,w,3,'#49715a'); rect(0,ground+3,w,3,'#a6d76f'); rect(0,ground+6,w,6,'#79b468');
  const sunX=w-28;
  rect(sunX-5,1,11,15,'#ffdd78'); rect(sunX-8,4,17,9,'#ffdd78');
  rect(sunX-3,6,1,2,'#5c4252');rect(sunX+3,6,1,2,'#5c4252');rect(sunX-1,9,3,1,'#986139');
  const shirts=['#4c98bc','#f97868','#9165c7','#e9ab44','#4aa79b'];
  const skin=['#ffca99','#b97653','#f1ac80','#d29368'];
  const lanes = walkers.length * 15 > w ? 2 : 1;
  const stride = (w + 16) / Math.ceil(walkers.length / lanes || 1);
  for (let i = 0; i < walkers.length; i++) {
    const lane = i % lanes;
    const x = (Math.floor(i / lanes) * stride + stride * (.32 + .48 * lane) + seconds * 4) % (w + 16) - 8;
    const y = ground - (lanes - lane - 1) * 13, step = Math.floor(seconds * 3 + i) % 2;
    const flag = flags.get(walkers[i]);
    if (flag?.complete && flag.naturalWidth) {
      const pole = Math.floor(x + 5), top = y - 19 + step;
      rect(pole, top, 1, 16, '#55455c');
      ctx.drawImage(flag, pole + 1, top, 11, 8);
    }
    rect(x,y-9,3,3,skin[i%4]);rect(x,y-10,3,1,'#5a4255');
    rect(x-1,y-6,5,4,shirts[i%5]);rect(x+3,y-6+step,2,2,skin[i%4]);
    rect(x-1-step,y-2,2,2,'#44344b');rect(x+2+step,y-2,2,2,'#44344b');
  }
}
function animatePark() {
  if (!document.hidden) landscape(reduced.matches ? 0 : performance.now()/1000);
}
setInterval(animatePark, 100);
new ResizeObserver(() => { if(last) chart(last.players); animatePark(); }).observe(byId('plot'));

async function refresh() {
  const status = byId('status');
  try {
    const response = await fetch('/api/pulse', {signal:AbortSignal.timeout(12000)});
    if (!response.ok) throw Error();
    const data = await response.json();
    const total = data.rewarded + data.interstitial + data.purchases;
    const players = data.players.at(-1);
    metric('active',players,last?.players.at(-1),n => Math.round(n).toLocaleString());
    metric('total',total,last?.total,n => usd.format(n));
    for (const id of ['rewarded','interstitial','purchases']) byId(id).textContent = detailUsd.format(data[id]);
    updateCrowd(data.countries, players);
    showVersions(data.versions, players);
    showPurchases(data.recentPurchases, data.sampledAt);
    last = {...data,total};
    chart(data.players);
    status.textContent = 'Live'; status.className = 'status live';
    byId('stamp').textContent = 'Updated ' + new Date(data.sampledAt).toLocaleTimeString();
    byId('unpriced').textContent = data.unpriced ? ' · '+data.unpriced+' unpriced' : '';
  } catch {
    status.textContent = last ? 'Stale · reconnecting' : 'Feed offline';
    status.className = 'status off';
  } finally {
    setTimeout(refresh, 10000);
  }
}
refresh();

// Render Nasser's in-game portrait on the same coarse pixel grid as the crowd.
const nasser = new Image();
nasser.onload = () => {
  const canvas = byId('nasser');
  canvas.getContext('2d').drawImage(nasser, 0, 0, canvas.width, canvas.height);
};
nasser.src = '/nasser.png';

async function refreshHabibi() {
  let delay = 300000;
  try {
    const response = await fetch('/api/habibi', {signal: AbortSignal.timeout(12000)});
    if (!response.ok) throw Error();
    const data = await response.json();
    byId('habibi-sold').textContent = data.sold.toLocaleString();
    byId('habibi-reach').textContent = data.potentialPlayers.toLocaleString();
    byId('habibi-status').textContent = 'Updated ' + new Date(data.sampledAt).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
  } catch {
    byId('habibi-status').textContent = 'Feed offline';
    delay = 30000;
  } finally {
    setTimeout(refreshHabibi, delay);
  }
}
refreshHabibi();
