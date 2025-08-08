# Dragon's Pot — Neon Texas Hold'em (2D, Multiplayer)

Smoky neon backroom Texas Hold'em with **virtual credits**, **multiplayer via Socket.IO**, and a **VIP Room** that unlocks after 3 consecutive wins (tracked via `localStorage`).

## Features
- 2D table with smoky overlay & neon trim
- Swipe-to-bet credit cards show player **name + amount**
- Ambient music & SFX (user gesture required to start audio on iOS)
- Table chat
- VIP Room skin unlocked after 3 wins (cinematic banner)
- Hidden reset (double-tap the "Dragon's Pot" logo in the lobby)

## Run on Replit (iPad-friendly)
1. Create a new **Node.js** Repl
2. Upload all files (or import from GitHub)
3. Click **Run**
4. Open the public URL in Safari (open in new tab)
5. Share that URL with friends to play together

## Local run (desktop)
```bash
npm install
npm start
# Open http://localhost:3000
```

## Notes
- Prototype evaluator/turn flow; easy to swap later for a full evaluator.
- Virtual credits only. **No real-money gambling**.
- CDN asset endpoints in `public/config.json` (swap to your own if desired).
