const socket = io();
let ASSETS = null;

fetch('config.json').then(r=>r.json()).then(cfg => {
  ASSETS = cfg;
  if (cfg.fonts && cfg.fonts.display){
    document.getElementById('fontLink').href = cfg.fonts.display;
  }
});

const logo = document.getElementById('logo');
const nameInput = document.getElementById('name');
const joinLobbyBtn = document.getElementById('joinLobby');
const createTableBtn = document.getElementById('createTable');
const listTablesBtn = document.getElementById('listTables');
const tablesEl = document.getElementById('tables');
const lobbyPanel = document.getElementById('lobby');
const tablePanel = document.getElementById('tablePanel');
const backToLobby = document.getElementById('backToLobby');
const startGameBtn = document.getElementById('startGame');
const tableTitle = document.getElementById('tableTitle');
const playersList = document.getElementById('playersList');
const betBtn = document.getElementById('betBtn');
const betAmount = document.getElementById('betAmount');
const foldBtn = document.getElementById('foldBtn');
const checkBtn = document.getElementById('checkBtn');
const dealBtn = document.getElementById('dealBtn');
const logs = document.getElementById('logs');
const canvas = document.getElementById('tableCanvas');
const ctx = canvas.getContext('2d');
const music = document.getElementById('music');
const sfxSwipe = document.getElementById('sfxSwipe');
const sfxDeal = document.getElementById('sfxDeal');
const sfxWin = document.getElementById('sfxWin');
const vipBanner = document.getElementById('vipBanner');
const chatFeed = document.getElementById('chatFeed');
const chatInput = document.getElementById('chatInput');
const chatSend = document.getElementById('chatSend');

let currentTable = null;
let you = null;
let winStreak = parseInt(localStorage.getItem('dp_winStreak')||'0',10);
let vipUnlocked = localStorage.getItem('dp_vip') === '1';
let theme = vipUnlocked ? 'vip' : 'main';

function log(msg){ const d = document.createElement('div'); d.textContent = msg; logs.prepend(d); }

function armAudio(){
  if (!ASSETS) return;
  music.src = (theme==='vip') ? ASSETS.audio.vip : ASSETS.audio.mainroom;
  sfxSwipe.src = ASSETS.audio.swipe;
  sfxDeal.src = ASSETS.audio.deal;
  sfxWin.src = ASSETS.audio.win;
  music.volume = 0.35;
  music.play().catch(()=>{});
}

let logoTapTimer = 0, tapCount = 0;
logo.addEventListener('touchend', () => {
  const now = Date.now();
  if (now - logoTapTimer < 400) tapCount++; else tapCount = 1;
  logoTapTimer = now;
  if (tapCount >= 2){
    winStreak = 0; vipUnlocked = false; theme = 'main';
    localStorage.removeItem('dp_vip');
    localStorage.setItem('dp_winStreak','0');
    alert('Win streak reset. VIP Room locked.');
  }
});

joinLobbyBtn.onclick = () => {
  const name = nameInput.value || undefined;
  socket.emit('joinLobby', name);
  you = name || 'You';
  log('Joined lobby as '+you);
  armAudio();
};
createTableBtn.onclick = () => socket.emit('createTable');
listTablesBtn.onclick = () => socket.emit('listTables');
backToLobby.onclick = () => { currentTable = null; tablePanel.classList.add('hidden'); lobbyPanel.classList.remove('hidden'); };
startGameBtn.onclick = () => { if (!currentTable) return; socket.emit('startGame', currentTable.id); sfxDeal.play().catch(()=>{}); };

betBtn.onclick = () => {
  const amt = parseInt(betAmount.value||'0',10);
  if (!currentTable) return;
  socket.emit('placeBet', { tableId: currentTable.id, amount: amt });
  sfxSwipe.currentTime = 0; sfxSwipe.play().catch(()=>{});
};
foldBtn.onclick = () => { if (!currentTable) return; socket.emit('fold', currentTable.id); };
checkBtn.onclick = () => { log('Check (no-op for prototype)'); };
dealBtn.onclick = () => { if (!currentTable) return; socket.emit('requestDeal', currentTable.id); sfxDeal.play().catch(()=>{}); };

chatSend.onclick = () => {
  const text = chatInput.value.trim();
  if (!text || !currentTable) return;
  socket.emit('chat', { tableId: currentTable.id, text });
  chatInput.value='';
};

socket.on('tableList', (list) => {
  tablesEl.innerHTML = '';
  list.forEach(id => {
    const b = document.createElement('button');
    b.textContent = id;
    b.onclick = () => { socket.emit('joinTable', id); currentTable = {id}; tableTitle.textContent = 'Table '+id; lobbyPanel.classList.add('hidden'); tablePanel.classList.remove('hidden'); };
    tablesEl.appendChild(b);
  });
});

socket.on('tableState', (t) => {
  currentTable = t;
  renderTable(t);
  updatePlayersList(t);
  updateChat(t.chat || []);
});

socket.on('betAnimation', ({playerId, name, amount}) => {
  animateSwipeFromPlayer(playerId, name, amount);
});

socket.on('winners', (winners) => {
  if (!winners || !winners.length) return;
  const youWin = winners.some(w => w.name === you);
  if (youWin){
    sfxWin.play().catch(()=>{});
    winStreak = (winStreak || 0) + 1;
    localStorage.setItem('dp_winStreak', String(winStreak));
    if (winStreak >= 3 && !vipUnlocked){
      vipUnlocked = true;
      localStorage.setItem('dp_vip','1');
      triggerVIP();
    }
  } else {
    winStreak = 0;
    localStorage.setItem('dp_winStreak','0');
  }
});

socket.on('chatUpdate', (list) => updateChat(list));
socket.on('toast', (m) => { log('[server] '+m); });

function updateChat(list){
  chatFeed.innerHTML = '';
  list.slice(-50).forEach(msg => {
    const d = document.createElement('div');
    d.textContent = msg.name + ': ' + msg.text;
    chatFeed.appendChild(d);
  });
  chatFeed.scrollTop = chatFeed.scrollHeight;
}

function updatePlayersList(t){
  playersList.innerHTML = '';
  t.players.forEach((p,i) => {
    const div = document.createElement('div');
    const turn = (i === t.turnIndex) ? ' ⬅' : '';
    div.textContent = p.name + ' — ' + p.credits + (p.folded ? ' (folded)' : '') + turn;
    playersList.appendChild(div);
  });
}

function triggerVIP(){
  theme = 'vip';
  music.src = ASSETS.audio.vip;
  music.play().catch(()=>{});
  vipBanner.classList.remove('hidden');
  setTimeout(()=> { vipBanner.classList.add('hidden'); }, 1800);
}

// --- Rendering ---
let swipeAnim = null; // {x,y,tx,ty,name,amount,progress}
let smokeTick = 0;
requestAnimationFrame(()=> { if (currentTable) renderTable(currentTable); });

function renderTable(t){
  ctx.clearRect(0,0,canvas.width,canvas.height);

  // background felt
  ctx.fillStyle = theme==='vip' ? '#1c1022' : '#16401f';
  ctx.beginPath(); ctx.ellipse(480,270,400,190,0,0,Math.PI*2); ctx.fill();

  // neon edge
  ctx.strokeStyle = theme==='vip' ? '#b38cff' : '#ff2d55';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.ellipse(480,270,402,192,0,0,Math.PI*2); ctx.stroke();

  // smoke overlay
  smokeTick += 0.01;
  for (let i=0;i<80;i++){
    const a = Math.sin(smokeTick + i*0.17)*0.08 + 0.1;
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    const x = (Math.sin(i*0.3 + smokeTick*2)*0.5 + 0.5) * canvas.width;
    const y = (Math.cos(i*0.23 + smokeTick*1.6)*0.5 + 0.5) * canvas.height;
    ctx.beginPath(); ctx.ellipse(x,y,120,28, i, 0, Math.PI*2); ctx.fill();
  }

  // pot + round
  ctx.fillStyle = '#ffffffcc';
  ctx.font = '18px Orbitron, monospace';
  ctx.fillText('Pot: ' + t.pot, 20, 28);
  ctx.fillText('Round: ' + t.round, 20, 50);

  // community cards
  const cx = 480 - (t.community.length*40);
  t.community.forEach((c,i) => drawCard(cx + i*80, 210, c));

  // players
  const n = t.players.length || 1;
  t.players.forEach((p,i) => {
    const angle = (i / n) * Math.PI*2;
    const x = 480 + Math.cos(angle) * 320;
    const y = 270 + Math.sin(angle) * 170;
    ctx.fillStyle = (i===t.turnIndex) ? '#ffffff' : '#282828';
    ctx.beginPath(); ctx.arc(x,y,36,0,Math.PI*2); ctx.fill();
    ctx.strokeStyle = (i===t.turnIndex) ? (theme==='vip'?'#b38cff':'#ff2d55') : '#444';
    ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '12px Orbitron, sans-serif';
    ctx.fillText(p.name, x-30, y+52);
    ctx.fillText(p.credits, x-30, y+66);
    if (p.hand && p.hand.length){ drawCard(x-30, y-20, p.hand[0]); drawCard(x+5, y-20, p.hand[1]); }
  });

  // swipe animation
  if (swipeAnim){
    swipeAnim.progress += 0.04;
    const tprog = Math.min(1, swipeAnim.progress);
    const sx = swipeAnim.x + (swipeAnim.tx - swipeAnim.x)*tprog;
    const sy = swipeAnim.y + (swipeAnim.ty - swipeAnim.y)*tprog;
    drawCreditCard(sx, sy, swipeAnim.name, swipeAnim.amount);
    if (tprog >= 1) swipeAnim = null;
  }

  requestAnimationFrame(()=> { if (currentTable) renderTable(currentTable); });
}

function drawCard(x,y,code){
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x,y,60,90);
  ctx.strokeStyle = '#000'; ctx.strokeRect(x,y,60,90);
  ctx.fillStyle = '#000';
  ctx.font = '16px monospace';
  ctx.fillText(code||'??', x+8, y+20);
}

function drawCreditCard(x,y,name,amt){
  const w=120, h=70, r=10;
  ctx.save();
  ctx.translate(x,y);
  ctx.fillStyle = (theme==='vip') ? '#c0c0c0' : '#111';
  ctx.strokeStyle = (theme==='vip') ? '#f5d76e' : '#ff2d55';
  ctx.lineWidth = 3;
  roundRect(ctx, -w/2, -h/2, w, h, r, true, true);
  ctx.shadowColor = (theme==='vip') ? '#f5d76e' : '#ff2d55';
  ctx.shadowBlur = 18;
  ctx.fillStyle = (theme==='vip') ? '#000' : '#fff';
  ctx.font = '12px Orbitron, sans-serif';
  ctx.fillText(name, -w/2+10, -h/2+20);
  ctx.font = '16px Orbitron, sans-serif';
  ctx.fillText('$'+amt, -w/2+10, -h/2+42);
  ctx.fillStyle = (theme==='vip') ? '#d9c67b' : '#44ffee';
  ctx.fillRect(w/2-26, -h/2+10, 16, 12);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r, fill, stroke) {
  if (typeof r === 'number') { r = {tl:r, tr:r, br:r, bl:r}; }
  ctx.beginPath();
  ctx.moveTo(x + r.tl, y);
  ctx.lineTo(x + w - r.tr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r.tr);
  ctx.lineTo(x + w, y + h - r.br);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r.br, y + h);
  ctx.lineTo(x + r.bl, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r.bl);
  ctx.lineTo(x, y + r.tl);
  ctx.quadraticCurveTo(x, y, x + r.tl, y);
  if (fill) ctx.fill();
  if (stroke) ctx.stroke();
}

function animateSwipeFromPlayer(playerId, name, amount){
  if (!currentTable) return;
  const idx = currentTable.players.findIndex(p => p.id===playerId);
  const n = currentTable.players.length || 1;
  const angle = (idx / n) * Math.PI*2;
  const startX = 480 + Math.cos(angle) * 320;
  const startY = 270 + Math.sin(angle) * 170;
  const targetX = 480; const targetY = 270;
  swipeAnim = { x:startX, y:startY, tx:targetX, ty:targetY, name, amount, progress:0 };
}
