const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const MAX_PLAYERS = 6;
let tables = {}; // tableId -> table state

function makeDeck() {
  const suits = ['s','h','d','c'];
  const ranks = '23456789TJQKA'.split('');
  let deck = [];
  for (let r of ranks) for (let s of suits) deck.push(r+s);
  return deck;
}
function shuffle(a){ for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]] } }

function createTable(id){
  return {
    id,
    players: [], // {id, name, credits, seat, hand:[], folded:false, bet:0, connected:true, showHand:false}
    deck: [],
    community: [],
    pot: 0,
    dealerIndex: 0,
    turnIndex: 0,
    round: 'waiting',
    currentBet: 0,
    minBet: 10,
    chat: []
  };
}

io.on('connection', (socket) => {
  socket.on('joinLobby', (name) => {
    socket.data.name = name || ('Player-'+socket.id.slice(0,4));
    socket.emit('lobbyState', { you: socket.data.name });
    socket.emit('tableList', Object.keys(tables));
  });

  socket.on('createTable', () => {
    const id = 'table-'+Math.random().toString(36).slice(2,8);
    tables[id] = createTable(id);
    io.emit('tableList', Object.keys(tables));
  });

  socket.on('listTables', () => {
    socket.emit('tableList', Object.keys(tables));
  });

  socket.on('joinTable', (tableId) => {
    const t = tables[tableId];
    if (!t) return;
    if (t.players.length >= MAX_PLAYERS) {
      socket.emit('toast', 'Table full');
      return;
    }
    const player = { id: socket.id, name: socket.data.name || 'Anon', credits: 1000, seat: t.players.length, hand: [], folded:false, bet:0, connected:true, showHand:false };
    t.players.push(player);
    socket.join(tableId);
    io.to(tableId).emit('tableState', sanitizeTable(t));
  });

  socket.on('leaveTable', (tableId) => {
    const t = tables[tableId];
    if (!t) return;
    t.players = t.players.filter(p => p.id !== socket.id);
    socket.leave(tableId);
    io.to(tableId).emit('tableState', sanitizeTable(t));
  });

  socket.on('startGame', (tableId) => {
    const t = tables[tableId];
    if (!t) return;
    if (t.players.length < 2) { socket.emit('toast', 'Need at least 2 players'); return; }
    startRound(t);
    io.to(tableId).emit('tableState', sanitizeTable(t));
  });

  socket.on('placeBet', ({tableId, amount}) => {
    const t = tables[tableId];
    if (!t) return;
    const pIndex = t.players.findIndex(p => p.id === socket.id);
    if (pIndex === -1) return;
    const player = t.players[pIndex];
    amount = Math.max(0, Math.floor(amount));
    if (amount > player.credits) amount = player.credits;
    player.credits -= amount;
    player.bet += amount;
    t.pot += amount;
    if (amount > t.currentBet) t.currentBet = amount;
    t.turnIndex = nextActive(t, t.turnIndex);
    io.to(tableId).emit('betAnimation', { playerId: player.id, name: player.name, amount });
    io.to(tableId).emit('tableState', sanitizeTable(t));
  });

  socket.on('fold', (tableId) => {
    const t = tables[tableId];
    if (!t) return;
    const player = t.players.find(p => p.id === socket.id);
    if (!player) return;
    player.folded = true;
    t.turnIndex = nextActive(t, t.turnIndex);
    io.to(tableId).emit('tableState', sanitizeTable(t));
  });

  socket.on('requestDeal', (tableId) => {
    const t = tables[tableId];
    if (!t) return;
    dealNextPhase(t);
    io.to(tableId).emit('tableState', sanitizeTable(t));
  });

  socket.on('chat', ({tableId, text}) => {
    const t = tables[tableId];
    if (!t || !text) return;
    const name = socket.data.name || 'Anon';
    const msg = { name, text: (''+text).slice(0,200) };
    t.chat.push(msg);
    if (t.chat.length > 50) t.chat.shift();
    io.to(tableId).emit('chatUpdate', t.chat);
  });

  socket.on('disconnect', () => {
    for (let id in tables){
      const t = tables[id];
      const p = t.players.find(p=>p.id===socket.id);
      if (p) p.connected = false;
      io.to(id).emit('tableState', sanitizeTable(t));
    }
  });
});

function sanitizeTable(t){
  return {
    id: t.id,
    players: t.players.map(p => ({id: p.id, name: p.name, credits: p.credits, seat: p.seat, folded: p.folded, bet: p.bet, connected: p.connected, hand: (p.showHand? p.hand : []) })),
    community: t.community,
    pot: t.pot,
    round: t.round,
    currentBet: t.currentBet,
    dealerIndex: t.dealerIndex,
    turnIndex: t.turnIndex,
    minBet: t.minBet,
    chat: t.chat
  };
}

function startRound(t){
  t.deck = makeDeck();
  shuffle(t.deck);
  t.community = [];
  t.pot = 0;
  t.currentBet = 0;
  t.round = 'preflop';
  t.players.forEach(p => { p.hand = []; p.folded = false; p.bet = 0; p.connected = true; p.showHand = false; });
  for (let i=0;i<2;i++){
    for (let j=0;j<t.players.length;j++){
      const p = t.players[(t.dealerIndex+1+j) % t.players.length];
      p.hand.push(t.deck.pop());
    }
  }
  t.turnIndex = (t.dealerIndex+1) % t.players.length;
}

function dealNextPhase(t){
  if (t.round === 'preflop'){
    t.deck.pop();
    t.community.push(t.deck.pop(), t.deck.pop(), t.deck.pop());
    t.round = 'flop';
  } else if (t.round === 'flop'){
    t.deck.pop();
    t.community.push(t.deck.pop());
    t.round = 'turn';
  } else if (t.round === 'turn'){
    t.deck.pop();
    t.community.push(t.deck.pop());
    t.round = 'river';
  } else if (t.round === 'river'){
    t.round = 'showdown';
    const winners = evaluateWinners(t);
    const share = Math.floor(t.pot / winners.length);
    winners.forEach(w => { w.credits += share; });
    t.players.forEach(p => p.showHand = true);
    t.pot = 0;
    t.dealerIndex = (t.dealerIndex + 1) % Math.max(1,t.players.length);
    io.to(t.id).emit('winners', winners.map(w=>({id:w.id, name:w.name})));
  }
}

function nextActive(t, idx){
  if (!t.players.length) return 0;
  let i = idx;
  for (let k=0;k< t.players.length*2;k++){
    i = (i+1) % t.players.length;
    const p = t.players[i];
    if (!p.folded && p.connected) return i;
  }
  return idx;
}

function evaluateWinners(t){
  function rankHand(cards){
    const ranksOrder = '23456789TJQKA';
    const counts = {};
    const ranks = cards.map(c => c[0]);
    cards.forEach(c => { counts[c[0]] = (counts[c[0]]||0)+1; });
    const countsArr = Object.values(counts).sort((a,b)=>b-a);
    let score = 0;
    if (countsArr[0] === 4) score = 700;
    else if (countsArr[0] === 3 && countsArr[1] === 2) score = 600;
    else if (countsArr[0] === 3) score = 400;
    else if (countsArr[0] === 2 && countsArr[1] === 2) score = 300;
    else if (countsArr[0] === 2) score = 200;
    else score = 100;
    const sortedRanks = ranks.slice().sort((a,b)=> ranksOrder.indexOf(b) - ranksOrder.indexOf(a));
    score += ranksOrder.indexOf(sortedRanks[0]) / 100;
    return score;
  }
  let best = -1;
  let winners = [];
  t.players.forEach(p => {
    if (p.folded) return;
    const all = p.hand.concat(t.community);
    const score = rankHand(all);
    if (score > best){ best = score; winners = [p]; }
    else if (score === best) winners.push(p);
  });
  return winners;
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Dragon\'s Pot server listening on', PORT));
