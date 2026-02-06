import React, { useState, useEffect, useRef } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, doc, setDoc, getDoc, onSnapshot } from 'firebase/firestore';

// --- Firebase Configuration ---
const firebaseConfig = JSON.parse(__firebase_config);
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = typeof __app_id !== 'undefined' ? __app_id : 'serpent-flight-game';

// Character Definitions
const CHARACTERS = {
  snake: { name: 'Serpent', cost: 0, color: '#65a30d', desc: 'Balanced' },
  eagle: { name: 'Sun Eagle', cost: 200, color: '#f59e0b', desc: '1.3x Score Bonus' },
  shark: { name: 'Sky Shark', cost: 500, color: '#0ea5e9', desc: 'Rampage Ability (Ctrl)' },
  pipa: { name: 'Pipa Puppy', cost: 1000, color: '#d4a373', desc: 'Super Bark (Ctrl)' },
  scorpion: { name: 'Scorpion King', cost: 5000, color: '#374151', desc: '2x Dmg & Fast Shot' }
};

const App = () => {
  const canvasRef = useRef(null);
  const [user, setUser] = useState(null);
  const [gameActive, setGameActive] = useState(false);
  const [showShop, setShowShop] = useState(false);
  const [showScoreScreen, setShowScoreScreen] = useState(false); // New Score Screen State
  
  // Game Stats
  const [score, setScore] = useState(0);
  const [ammo, setAmmo] = useState(20);
  const [damage, setDamage] = useState(1);
  
  // Persistent Data
  const [highScore, setHighScore] = useState(0);
  const [totalPoints, setTotalPoints] = useState(0);
  const [coins, setCoins] = useState(0);
  const [ownedCharacters, setOwnedCharacters] = useState(['snake']);
  const [selectedCharacter, setSelectedCharacter] = useState('snake');
  
  // Run Stats for Score Screen
  const [lastRunStats, setLastRunStats] = useState({ score: 0, coins: 0, multiplier: 1 });

  const [loading, setLoading] = useState(true);
  const [copyFeedback, setCopyFeedback] = useState("");

  const stateRef = useRef({
    score: 0,
    ammo: 20,
    damage: 1,
    highScore: 0,
    totalPoints: 0,
    coins: 0,
    selectedCharacter: 'snake',
    currentScrollSpeed: 6.0, 
    frameCount: 0,
    snake: { x: 120, y: 300, vy: 0, radius: 15, history: [] },
    obstacles: [],
    bullets: [],
    enemyBullets: [],
    powerups: [],
    enemies: [],
    floatingTexts: [],
    boss: null,
    bossActive: false,
    nextBossScore: 20,
    lastSpecialTime: 0, 
    sharkModeEndTime: 0 
  });

  useEffect(() => {
    const initAuth = async () => {
      if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
        await signInWithCustomToken(auth, __initial_auth_token);
      } else {
        await signInAnonymously(auth);
      }
    };
    initAuth();
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) return;
    const userDocRef = doc(db, 'artifacts', appId, 'users', user.uid, 'saveData', 'progress');
    const unsubscribe = onSnapshot(userDocRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setHighScore(data.highScore || 0);
        setTotalPoints(data.totalPoints || 0);
        setCoins(data.coins || 0);
        setOwnedCharacters(data.ownedCharacters || ['snake']);
        setSelectedCharacter(data.selectedCharacter || 'snake');
        
        stateRef.current.highScore = data.highScore || 0;
        stateRef.current.totalPoints = data.totalPoints || 0;
        stateRef.current.coins = data.coins || 0;
        stateRef.current.selectedCharacter = data.selectedCharacter || 'snake';
      }
    }, (err) => console.error("Firestore Error:", err));
    return () => unsubscribe();
  }, [user]);

  const handleGameOver = async (finalScore) => {
    if (!user) return;
    
    // Calculate Multiplier
    let multiplier = 1;
    if (stateRef.current.selectedCharacter === 'eagle') {
        multiplier = 1.3;
    }
    const earnedCoins = Math.floor(finalScore * multiplier);

    const newTotal = stateRef.current.totalPoints + earnedCoins;
    const newHigh = Math.max(stateRef.current.highScore, earnedCoins);
    const newCoins = stateRef.current.coins + earnedCoins;

    // Update Local State for UI
    setLastRunStats({ score: finalScore, coins: earnedCoins, multiplier: multiplier });
    setCoins(newCoins);
    stateRef.current.coins = newCoins;

    // Show Score Screen & Stop Game
    setGameActive(false);
    setShowScoreScreen(true);

    // Save to DB
    try {
      await setDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'saveData', 'progress'), {
        highScore: newHigh,
        totalPoints: newTotal,
        coins: newCoins,
        lastSession: new Date().toISOString()
      }, { merge: true });
    } catch (e) {
      console.error("Save failed:", e);
    }
  };

  const buyCharacter = async (charId) => {
    const char = CHARACTERS[charId];
    if (coins >= char.cost && !ownedCharacters.includes(charId)) {
      const newCoins = coins - char.cost;
      const newOwned = [...ownedCharacters, charId];
      
      setCoins(newCoins);
      setOwnedCharacters(newOwned);
      setSelectedCharacter(charId);

      try {
        await setDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'saveData', 'progress'), {
          coins: newCoins,
          ownedCharacters: newOwned,
          selectedCharacter: charId
        }, { merge: true });
      } catch (e) {
        console.error("Buy failed:", e);
      }
    }
  };

  const selectCharacter = async (charId) => {
    if (ownedCharacters.includes(charId)) {
      setSelectedCharacter(charId);
      try {
        await setDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'saveData', 'progress'), {
          selectedCharacter: charId
        }, { merge: true });
      } catch (e) {
        console.error("Select failed:", e);
      }
    }
  };

  const handleShare = () => {
    const shareUrl = window.location.href;
    const textArea = document.createElement("textarea");
    textArea.value = shareUrl;
    document.body.appendChild(textArea);
    textArea.select();
    try {
      document.execCommand('copy');
      setCopyFeedback("Link copied!");
      setTimeout(() => setCopyFeedback(""), 3000);
    } catch (err) {
      setCopyFeedback("Failed.");
    }
    document.body.removeChild(textArea);
  };

  const spawnFloatingText = (x, y, text, color) => {
    stateRef.current.floatingTexts.push({ x, y, text, color, alpha: 1.0, vy: -1.5 });
  };

  const startGame = () => {
    const s = stateRef.current;
    s.score = 0; s.ammo = 20; s.damage = 1; s.frameCount = 0;
    s.obstacles = []; s.bullets = []; s.enemyBullets = []; s.powerups = []; s.enemies = [];
    s.boss = null; s.bossActive = false; s.nextBossScore = 20;
    s.snake.y = window.innerHeight / 2; s.snake.vy = 0; s.snake.history = [];
    s.lastSpecialTime = 0; 
    s.sharkModeEndTime = 0;
    setScore(0); setAmmo(20); setDamage(1);
    setShowScoreScreen(false); // Hide score screen if active
    setGameActive(true);
    setShowShop(false);
  };

  const handleShoot = () => {
    const s = stateRef.current;
    if (s.ammo > 0) {
      if (s.selectedCharacter === 'scorpion') {
        const scorpionDmg = s.damage * 2;
        s.bullets.push({ x: s.snake.x + 40, y: s.snake.y, vx: 24, damage: scorpionDmg });
      } else {
        s.bullets.push({ x: s.snake.x + 40, y: s.snake.y, vx: 12, damage: s.damage });
      }
      s.ammo--;
      setAmmo(s.ammo);
    }
  };

  const handleSpecial = () => {
    const s = stateRef.current;
    const now = Date.now();
    
    if (s.selectedCharacter === 'pipa' && now - s.lastSpecialTime > 5000) {
        s.lastSpecialTime = now;
        s.bullets.push({ 
            x: s.snake.x + 40, 
            y: s.snake.y, 
            vx: 15, 
            damage: s.damage * 5, 
            isSpecial: true,
            color: '#ec4899'
        });
        spawnFloatingText(s.snake.x, s.snake.y - 40, "SUPER BARK!", "#ec4899");
    }
    
    else if (s.selectedCharacter === 'shark' && now - s.lastSpecialTime > 10000) {
        s.lastSpecialTime = now;
        s.sharkModeEndTime = now + 5000; 
        spawnFloatingText(s.snake.x, s.snake.y - 40, "FEEDING FRENZY!", "#0ea5e9");
    }
  };

  useEffect(() => {
    if (!gameActive) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    let frameId;

    const gameLoop = () => {
      const s = stateRef.current;
      const h = canvas.height;
      const w = canvas.width;
      s.frameCount++;

      s.currentScrollSpeed = 6.0 + (s.score / 200);

      // Player Physics
      s.snake.vy += 0.4;
      s.snake.y += s.snake.vy;
      s.snake.history.unshift({ x: s.snake.x, y: s.snake.y });
      if (s.snake.history.length > 35) s.snake.history.pop();

      if (s.snake.y < 0 || s.snake.y > h) {
        handleGameOver(Math.floor(s.score));
        return;
      }

      // Boss Spawning
      if (s.score >= s.nextBossScore && !s.bossActive) {
        s.bossActive = true;
        s.boss = {
          x: w + 100,
          y: h / 2,
          hp: 20 + Math.floor(s.score / 2),
          maxHp: 20 + Math.floor(s.score / 2),
        };
      }

      // Obstacle Spawning
      if (s.frameCount % 70 === 0 && !s.bossActive) {
        const gap = 240 - Math.min(80, s.score / 15);
        const randH = Math.random() * (h - gap - 200) + 100;
        const hp = 2 + Math.floor(s.score / 15);
        s.obstacles.push({ x: w, y: 0, w: 70, h: randH, hp, maxHp: hp, top: true });
        s.obstacles.push({ x: w, y: randH + gap, w: 70, h: h - (randH + gap), hp, maxHp: hp, top: false });
      }

      // Enemy Spawning
      if (s.frameCount % 120 === 0 && !s.bossActive) {
        s.enemies.push({
          type: 'minion',
          x: w,
          y: Math.random() * (h - 100) + 50,
          radius: 18,
          hp: 2, 
          vx: s.currentScrollSpeed + 2
        });
      }
      if (s.frameCount % 220 === 0 && !s.bossActive) {
        const targetY = Math.max(50, Math.min(h - 50, s.snake.y));
        s.enemies.push({
          type: 'kamikaze', 
          x: w,
          y: targetY, 
          radius: 10, 
          hp: 1, 
          vx: s.currentScrollSpeed + 12 
        });
      }

      // Boss Logic
      if (s.boss) {
        if (s.boss.x > w - 180) {
          s.boss.x -= 1.5;
        } else {
          s.boss.y = (h / 2) + Math.sin(s.frameCount * 0.04) * 180;
          if (s.frameCount % 60 === 0) {
            s.enemyBullets.push({ x: s.boss.x, y: s.boss.y, vx: -7, radius: 10 });
          }
        }
      }

      // Enemy Projectiles
      s.enemyBullets.forEach(eb => {
        eb.x += eb.vx;
        const dist = Math.sqrt((s.snake.x - eb.x)**2 + (s.snake.y - eb.y)**2);
        if (dist < 35) {
          handleGameOver(Math.floor(s.score));
        }
      });
      s.enemyBullets = s.enemyBullets.filter(eb => eb.x > -50);

      // Powerups
      if (s.frameCount % 200 === 0) {
        s.powerups.push({
          x: w, y: Math.random() * (h - 150) + 75, 
          type: Math.random() > 0.4 ? 'ammo' : 'damage',
          radius: 22
        });
      }

      // Player Bullets
      s.bullets.forEach((b) => {
        b.x += b.vx;
        s.obstacles.forEach(o => {
          if (o.hp > 0 && b.x > o.x && b.x < o.x + o.w && b.y > o.y && b.y < o.y + o.h) {
            o.hp -= b.damage;
            b.dead = true;
            if (o.hp <= 0) {
              s.score += (o.maxHp * 2);
              spawnFloatingText(o.x, o.top ? o.h : o.y, `+${o.maxHp * 2}`, "#fbbf24");
              setScore(Math.floor(s.score));
            }
          }
        });
        s.enemies.forEach(en => {
          if (en.hp > 0 && Math.sqrt((b.x - en.x)**2 + (b.y - en.y)**2) < en.radius + 10) {
            en.hp -= b.damage;
            b.dead = true;
            if (en.hp <= 0) {
              const points = en.type === 'kamikaze' ? 15 : 5;
              s.score += points;
              spawnFloatingText(en.x, en.y, `+${points}`, en.type === 'kamikaze' ? "#ef4444" : "#a78bfa");
              setScore(Math.floor(s.score));
            }
          }
        });
        if (s.boss && b.x > s.boss.x - 50 && b.x < s.boss.x + 50 && b.y > s.boss.y - 60 && b.y < s.boss.y + 60) {
          s.boss.hp -= b.damage;
          b.dead = true;
          if (s.boss.hp <= 0) {
            const reward = s.boss.maxHp * 5;
            s.score += reward;
            spawnFloatingText(s.boss.x, s.boss.y, `DESTROYED +${reward}`, "#ef4444");
            s.boss = null;
            s.bossActive = false;
            s.nextBossScore = s.score + 500; 
            setScore(Math.floor(s.score));
          }
        }
      });
      s.bullets = s.bullets.filter(b => !b.dead && b.x < w + 50);

      // Scroll Obstacles
      const isSharkInvincible = s.selectedCharacter === 'shark' && Date.now() < s.sharkModeEndTime;

      s.obstacles.forEach(o => {
        o.x -= s.currentScrollSpeed;
        if (o.hp > 0 && s.snake.x + 20 > o.x && s.snake.x - 20 < o.x + o.w && s.snake.y + 20 > o.y && s.snake.y - 20 < o.y + o.h) {
          if (isSharkInvincible) {
             o.hp = 0;
             s.score += 5;
             spawnFloatingText(o.x, o.top ? o.h : o.y, "CRASH!", "#0ea5e9");
             setScore(Math.floor(s.score));
          } else {
             handleGameOver(Math.floor(s.score));
          }
        }
      });
      s.obstacles = s.obstacles.filter(o => o.x > -100);

      // Update Enemies
      s.enemies.forEach(en => {
        en.x -= en.vx;
        if (en.hp > 0 && Math.sqrt((s.snake.x - en.x)**2 + (s.snake.y - en.y)**2) < s.snake.radius + en.radius) {
          if (isSharkInvincible) {
             en.hp = 0;
             s.score += 5;
             spawnFloatingText(en.x, en.y, "CHOMP!", "#0ea5e9");
             setScore(Math.floor(s.score));
          } else {
             handleGameOver(Math.floor(s.score));
          }
        }
      });
      s.enemies = s.enemies.filter(en => en.x > -50 && en.hp > 0);

      // Collect Powerups
      s.powerups.forEach((p, pi) => {
        p.x -= s.currentScrollSpeed;
        if (Math.sqrt((s.snake.x - p.x)**2 + (s.snake.y - p.y)**2) < 45) {
          if (p.type === 'ammo') { 
            s.ammo += 25; 
            spawnFloatingText(s.snake.x, s.snake.y, "+25 AMMO", "#c084fc");
            setAmmo(s.ammo); 
          } else { 
            s.damage += 1; 
            spawnFloatingText(s.snake.x, s.snake.y, "+1 DMG", "#fb923c");
            setDamage(s.damage); 
          }
          s.powerups.splice(pi, 1);
        }
      });

      // Rendering
      ctx.clearRect(0, 0, w, h);
      
      const char = s.selectedCharacter;

      // -- DRAW PLAYER --
      if (isSharkInvincible) {
          ctx.save();
          ctx.translate(s.snake.x, s.snake.y);
          ctx.globalAlpha = 0.4;
          ctx.fillStyle = "#0ea5e9";
          ctx.beginPath();
          ctx.arc(0, 0, 50 + Math.sin(s.frameCount * 0.5) * 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "white";
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.restore();
      }

      if (char === 'snake') {
        for (let i = s.snake.history.length - 1; i > 2; i--) {
          const pos = s.snake.history[i];
          const ratio = 1 - (i / (s.snake.history.length + 5)); 
          const size = 20 * ratio + 5; 
          ctx.fillStyle = "#65a30d"; ctx.beginPath(); ctx.arc(pos.x, pos.y, size, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#facc15"; ctx.beginPath(); ctx.ellipse(pos.x + 2, pos.y + 4, size * 0.7, size * 0.4, 0.2, 0, Math.PI * 2); ctx.fill();
          if (i % 2 === 0) { ctx.strokeStyle = "rgba(0,0,0,0.5)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(pos.x - size/2 + 2, pos.y + 4); ctx.lineTo(pos.x + size/2 + 2, pos.y + 6); ctx.stroke(); }
          ctx.strokeStyle = "#1a2e05"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(pos.x, pos.y, size, 0, Math.PI * 2); ctx.stroke();
        }
        const hX = s.snake.x; const hY = s.snake.y;
        ctx.save(); ctx.translate(hX, hY); ctx.rotate(-0.1);
        ctx.fillStyle = "#65a30d"; ctx.strokeStyle = "#1a2e05"; ctx.lineWidth = 3; 
        ctx.beginPath(); ctx.moveTo(-5, 5); ctx.quadraticCurveTo(15, 25, 40, 15); ctx.quadraticCurveTo(30, 0, 0, 5); ctx.fill(); ctx.stroke(); 
        ctx.fillStyle = "#450a0a"; ctx.beginPath(); ctx.moveTo(0, 5); ctx.quadraticCurveTo(15, 20, 35, 12); ctx.lineTo(35, 2); ctx.quadraticCurveTo(15, -5, 0, 5); ctx.fill(); 
        ctx.strokeStyle = "#dc2626"; ctx.lineWidth = 4; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(10, 10); ctx.quadraticCurveTo(30, 20, 50, 15); ctx.moveTo(50, 15); ctx.lineTo(60, 10); ctx.moveTo(50, 15); ctx.lineTo(60, 20); ctx.stroke();
        ctx.fillStyle = "#65a30d"; ctx.strokeStyle = "#1a2e05"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-10, 5); ctx.quadraticCurveTo(-10, -25, 20, -25); ctx.quadraticCurveTo(50, -15, 45, 5); ctx.lineTo(-10, 5); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "white"; ctx.beginPath(); ctx.moveTo(5, -10); ctx.quadraticCurveTo(15, -18, 25, -10); ctx.quadraticCurveTo(15, -2, 5, -10); ctx.fill(); 
        ctx.strokeStyle = "#1a2e05"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(2, -15); ctx.lineTo(28, -8); ctx.stroke(); 
        ctx.fillStyle = "black"; ctx.beginPath(); ctx.arc(15, -10, 3, 0, Math.PI*2); ctx.fill(); 
        ctx.fillStyle = "white"; ctx.strokeStyle = "#000"; ctx.lineWidth = 1; 
        ctx.beginPath(); ctx.moveTo(35, 5); ctx.lineTo(38, 18); ctx.lineTo(41, 5); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(20, 5); ctx.lineTo(23, 15); ctx.lineTo(26, 5); ctx.fill(); ctx.stroke();
        ctx.restore();

      } else if (char === 'eagle') {
        const hX = s.snake.x; const hY = s.snake.y;
        const wingY = Math.sin(s.frameCount * 0.3) * 10;
        ctx.fillStyle = "#92400e"; ctx.beginPath(); ctx.moveTo(hX - 10, hY); ctx.quadraticCurveTo(hX - 30, hY - 30 + wingY, hX - 60, hY - 10 + wingY); ctx.quadraticCurveTo(hX - 30, hY + 10, hX - 10, hY + 5); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(hX + 10, hY); ctx.quadraticCurveTo(hX + 30, hY - 30 + wingY, hX + 40, hY - 10 + wingY); ctx.fill();
        ctx.fillStyle = "#78350f"; ctx.beginPath(); ctx.ellipse(hX, hY, 25, 15, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "white"; ctx.beginPath(); ctx.arc(hX + 15, hY - 10, 15, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#fbbf24"; ctx.beginPath(); ctx.moveTo(hX + 25, hY - 15); ctx.lineTo(hX + 45, hY - 5); ctx.lineTo(hX + 25, hY - 5); ctx.fill();
        ctx.fillStyle = "black"; ctx.beginPath(); ctx.arc(hX + 20, hY - 12, 3, 0, Math.PI*2); ctx.fill();

      } else if (char === 'shark') {
        const hX = s.snake.x; const hY = s.snake.y;
        ctx.save(); ctx.translate(hX, hY);
        
        const timeSinceSpecial = Date.now() - s.lastSpecialTime;
        const timeRemaining = s.sharkModeEndTime - Date.now();
        
        if (timeRemaining > 0) {
            const pct = timeRemaining / 5000;
            ctx.fillStyle = "rgba(0,0,0,0.5)"; ctx.fillRect(-20, -45, 40, 5);
            ctx.fillStyle = "#0ea5e9"; ctx.fillRect(-20, -45, 40 * pct, 5);
        } else if (timeSinceSpecial < 10000) {
            const pct = timeSinceSpecial / 10000;
            ctx.fillStyle = "rgba(0,0,0,0.5)"; ctx.fillRect(-20, -45, 40, 5);
            ctx.fillStyle = "#ef4444"; ctx.fillRect(-20, -45, 40 * pct, 5);
        }

        ctx.fillStyle = "#64748b"; ctx.beginPath(); ctx.ellipse(0, 0, 40, 20, 0, 0, Math.PI * 2); ctx.fill();
        const tailWag = Math.sin(s.frameCount * 0.2) * 5; ctx.beginPath(); ctx.moveTo(-35, 0); ctx.lineTo(-55, -15 + tailWag); ctx.lineTo(-55, 15 + tailWag); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-10, -15); ctx.lineTo(10, -35); ctx.lineTo(20, -15); ctx.fill();
        ctx.fillStyle = "#475569"; ctx.beginPath(); ctx.moveTo(10, 10); ctx.lineTo(-5, 25); ctx.lineTo(15, 15); ctx.fill();
        ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-15, -5); ctx.lineTo(-15, 5); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-10, -6); ctx.lineTo(-10, 6); ctx.stroke();
        ctx.fillStyle = "white"; ctx.beginPath(); ctx.arc(20, -5, 4, 0, Math.PI*2); ctx.fill(); ctx.fillStyle = "black"; ctx.beginPath(); ctx.arc(22, -5, 2, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = "white"; ctx.beginPath(); ctx.moveTo(25, 5); ctx.lineTo(35, 10); ctx.lineTo(30, 5); ctx.fill();
        ctx.restore();

      } else if (char === 'pipa') {
        const hX = s.snake.x; const hY = s.snake.y;
        ctx.save(); ctx.translate(hX, hY);
        const furColor = "#d4a373"; const darkFur = "#a87b51";
        const pawOffset = Math.sin(s.frameCount * 0.2) * 3;
        
        const timeSinceSpecial = Date.now() - s.lastSpecialTime;
        if (timeSinceSpecial < 5000) {
            const pct = timeSinceSpecial / 5000;
            ctx.fillStyle = "rgba(0,0,0,0.5)"; ctx.fillRect(-20, -35, 40, 5);
            ctx.fillStyle = "#ec4899"; ctx.fillRect(-20, -35, 40 * pct, 5);
        }

        ctx.fillStyle = furColor; ctx.beginPath(); ctx.ellipse(-20, 15 + pawOffset, 8, 6, 0, 0, Math.PI*2); ctx.fill(); 
        ctx.beginPath(); ctx.ellipse(10, 15 - pawOffset, 8, 6, 0, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = furColor; ctx.beginPath(); ctx.ellipse(-5, 5, 25, 15, -0.1, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-25, 0); ctx.quadraticCurveTo(-35, -10 + Math.sin(s.frameCount*0.5)*5, -35, 5); ctx.strokeStyle = furColor; ctx.lineWidth = 4; ctx.lineCap = "round"; ctx.stroke();
        ctx.beginPath(); ctx.arc(15, -5, 18, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = darkFur; ctx.beginPath(); ctx.ellipse(15, -15, 8, 12, -0.3, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(5, -5, 8, 12, 0.3, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = "black"; ctx.beginPath(); ctx.arc(20, -8, 2.5, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(22, -8, 1, 0, Math.PI*2); ctx.fillStyle="white"; ctx.fill();
        ctx.fillStyle = "black"; ctx.beginPath(); ctx.ellipse(24, -2, 3, 2, 0, 0, Math.PI*2); ctx.fill();
        ctx.restore();
      } else if (char === 'scorpion') {
        const hX = s.snake.x; const hY = s.snake.y;
        ctx.save(); ctx.translate(hX, hY);
        const scorpColor = "#374151"; const scorpLight = "#4b5563";
        for(let i=0; i<6; i++) { ctx.fillStyle = scorpColor; ctx.beginPath(); ctx.arc(-25 - (i*5), -5 - (i*3), 8 - (i*0.5), 0, Math.PI*2); ctx.fill(); ctx.stroke(); }
        ctx.fillStyle = "#ef4444"; ctx.beginPath(); ctx.moveTo(-50, -25); ctx.lineTo(-60, -35); ctx.lineTo(-45, -30); ctx.fill();
        ctx.strokeStyle = scorpColor; ctx.lineWidth = 4; for(let i=0; i<3; i++) { ctx.beginPath(); ctx.moveTo(-5, 5); ctx.lineTo(-15 + (i*5), 15 + (i*2)); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-5, -5); ctx.lineTo(-15 + (i*5), -15 - (i*2)); ctx.stroke(); }
        ctx.fillStyle = scorpColor; ctx.beginPath(); ctx.ellipse(0, 0, 25, 15, 0, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = scorpLight; ctx.beginPath(); ctx.ellipse(10, 0, 15, 12, 0, 0, Math.PI*2); ctx.fill();
        const clawWag = Math.sin(s.frameCount * 0.1) * 0.2;
        ctx.save(); ctx.translate(15, -10); ctx.rotate(-0.5 + clawWag); ctx.fillStyle = scorpColor; ctx.beginPath(); ctx.arc(15, 0, 10, 0, Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.moveTo(15, 0); ctx.lineTo(25, -5); ctx.lineTo(20, 0); ctx.lineTo(25, 5); ctx.fill(); ctx.restore();
        ctx.save(); ctx.translate(15, 10); ctx.rotate(0.5 - clawWag); ctx.fillStyle = scorpColor; ctx.beginPath(); ctx.arc(15, 0, 10, 0, Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.moveTo(15, 0); ctx.lineTo(25, -5); ctx.lineTo(20, 0); ctx.lineTo(25, 5); ctx.fill(); ctx.restore();
        ctx.fillStyle = "white"; ctx.beginPath(); ctx.arc(15, -4, 3, 0, Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.arc(15, 4, 3, 0, Math.PI*2); ctx.fill(); ctx.fillStyle = "black"; ctx.beginPath(); ctx.arc(16, -4, 1, 0, Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.arc(16, 4, 1, 0, Math.PI*2); ctx.fill();
        ctx.restore();
      }

      if (s.boss) {
        const bx = s.boss.x; const by = s.boss.y;
        const drawWing = (scaleX) => {
            ctx.save(); ctx.translate(bx, by); ctx.scale(scaleX, 1);
            ctx.fillStyle = "#b91c1c"; ctx.beginPath();
            ctx.moveTo(30, -10); ctx.quadraticCurveTo(120, -80, 160, -20); ctx.quadraticCurveTo(100, 20, 30, 10); ctx.fill();
            ctx.fillStyle = "#f59e0b"; for(let i=0; i<6; i++) { ctx.beginPath(); ctx.ellipse(60 + (i*15), -25 + (i*5), 25, 8, 0.4, 0, Math.PI*2); ctx.fill(); }
            ctx.strokeStyle = "#7f1d1d"; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
        };
        const wingFlap = Math.sin(s.frameCount * 0.1) * 0.1;
        ctx.save(); ctx.translate(bx, by); ctx.rotate(wingFlap); ctx.translate(-bx, -by); drawWing(1); ctx.translate(bx, by); ctx.rotate(-wingFlap * 2); ctx.translate(-bx, -by); drawWing(-1); ctx.restore();
        ctx.save(); ctx.translate(bx, by); for (let i = 0; i < 24; i++) { ctx.save(); ctx.rotate((i / 24) * Math.PI * 2); ctx.fillStyle = "#16a34a"; ctx.beginPath(); ctx.ellipse(0, -75, 10, 40, 0, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = "#14532d"; ctx.lineWidth = 1; ctx.stroke(); ctx.fillStyle = "#15803d"; ctx.beginPath(); ctx.ellipse(0, -70, 5, 30, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); } ctx.restore();
        ctx.fillStyle = "#f59e0b"; ctx.beginPath(); ctx.arc(bx, by, 55, 0, Math.PI*2); ctx.fill(); ctx.strokeStyle = "#1e3a8a"; ctx.lineWidth = 4; ctx.stroke();
        ctx.fillStyle = "#f3f4f6"; ctx.beginPath(); ctx.moveTo(bx - 30, by - 20); ctx.quadraticCurveTo(bx, by - 50, bx + 30, by - 20); ctx.lineTo(bx + 30, by + 10); ctx.quadraticCurveTo(bx, by + 40, bx - 30, by + 10); ctx.lineTo(bx - 30, by - 20); ctx.fill();
        ctx.fillStyle = "#111827"; ctx.beginPath(); ctx.ellipse(bx - 12, by - 5, 8, 10, -0.2, 0, Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.ellipse(bx + 12, by - 5, 8, 10, 0.2, 0, Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.moveTo(bx, by + 5); ctx.lineTo(bx - 4, by + 12); ctx.lineTo(bx + 4, by + 12); ctx.fill();
        ctx.fillStyle = "#e5e7eb"; for(let t=0; t<5; t++) { ctx.fillRect(bx - 14 + (t*6), by + 20, 4, 8); }
        ctx.fillStyle = "#ef4444"; ctx.beginPath(); ctx.arc(bx - 45, by, 10, 0, Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.arc(bx + 45, by, 10, 0, Math.PI*2); ctx.fill(); ctx.strokeStyle = "#fbbf24"; ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = "#2563eb"; ctx.fillRect(bx - 15, by - 55, 30, 15); ctx.strokeStyle = "#fbbf24"; ctx.strokeRect(bx - 15, by - 55, 30, 15);
        ctx.fillStyle = "#111827"; ctx.fillRect(bx - 50, by - 100, 100, 10); ctx.fillStyle = "#dc2626"; ctx.fillRect(bx - 50, by - 100, 100 * (s.boss.hp / s.boss.maxHp), 10);
      }

      s.enemies.forEach(en => {
        if (en.type === 'kamikaze') {
            ctx.save(); ctx.translate(en.x, en.y); ctx.fillStyle = "#78350f"; ctx.fillRect(-20, -2, 40, 4); ctx.fillStyle = "#94a3b8"; ctx.beginPath(); ctx.moveTo(-20, -5); ctx.lineTo(-30, 0); ctx.lineTo(-20, 5); ctx.fill(); ctx.fillStyle = "#ef4444"; ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(20, -6); ctx.lineTo(25, -6); ctx.lineTo(15, 0); ctx.lineTo(25, 6); ctx.lineTo(20, 6); ctx.fill(); ctx.restore();
        } else {
            ctx.fillStyle = "#7c3aed"; ctx.shadowBlur = 10; ctx.shadowColor = "#a78bfa"; ctx.beginPath(); ctx.arc(en.x, en.y, en.radius, 0, Math.PI*2); ctx.fill(); ctx.shadowBlur = 0; ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(en.x - 6, en.y - 4, 5, 0, Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.arc(en.x + 6, en.y - 4, 5, 0, Math.PI*2); ctx.fill(); ctx.fillStyle = "#000"; ctx.beginPath(); ctx.arc(en.x - 6, en.y - 4, 2, 0, Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.arc(en.x + 6, en.y - 4, 2, 0, Math.PI*2); ctx.fill(); ctx.fillStyle = "#ddd6fe"; ctx.beginPath(); ctx.ellipse(en.x - 15, en.y - 5, 10, 5, -0.5, 0, Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.ellipse(en.x + 15, en.y - 5, 10, 5, 0.5, 0, Math.PI*2); ctx.fill(); ctx.fillStyle = "red"; ctx.fillRect(en.x - 10, en.y - 25, 20, 3); ctx.fillStyle = "lime"; ctx.fillRect(en.x - 10, en.y - 25, 20 * (en.hp/2), 3);
        }
      });

      s.obstacles.forEach(o => { if (o.hp <= 0) return; ctx.fillStyle = "#451a03"; ctx.fillRect(o.x, o.y, o.w, o.h); ctx.fillStyle = "white"; ctx.font = "bold 16px monospace"; ctx.fillText(`HP:${o.hp}`, o.x + 5, o.top ? o.h - 15 : o.y + 25); });
      s.bullets.forEach(b => { 
          if (b.isSpecial) {
              ctx.shadowBlur = 20; ctx.shadowColor = b.color; ctx.fillStyle = b.color; 
              ctx.beginPath(); ctx.ellipse(b.x, b.y, 15, 8, 0, 0, Math.PI*2); ctx.fill();
              ctx.shadowBlur = 0;
          } else {
              ctx.shadowBlur = 15; ctx.shadowColor = "#f97316"; ctx.fillStyle = "#ef4444"; ctx.beginPath(); ctx.arc(b.x, b.y, 7 + (b.damage * 0.8), 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0; 
          }
      });
      s.enemyBullets.forEach(eb => { ctx.shadowBlur = 15; ctx.shadowColor = "#3b82f6"; ctx.fillStyle = "#60a5fa"; ctx.beginPath(); ctx.arc(eb.x, eb.y, eb.radius, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0; });
      s.powerups.forEach(p => { const glow = p.type === 'ammo' ? '#c084fc' : '#fb923c'; ctx.shadowBlur = 20; ctx.shadowColor = glow; ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0; ctx.fillStyle = "white"; ctx.font = "bold 14px sans-serif"; ctx.textAlign = "center"; ctx.fillText(p.type === 'ammo' ? "+AMMO" : "+DMG", p.x, p.y + 5); });
      s.floatingTexts.forEach((ft, i) => { ft.y += ft.vy; ft.alpha -= 0.025; ctx.globalAlpha = ft.alpha; ctx.fillStyle = ft.color; ctx.font = "bold 22px sans-serif"; ctx.fillText(ft.text, ft.x, ft.y); ctx.globalAlpha = 1.0; if (ft.alpha <= 0) s.floatingTexts.splice(i, 1); });

      frameId = requestAnimationFrame(gameLoop);
    };

    gameLoop();
    return () => cancelAnimationFrame(frameId);
  }, [gameActive]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (gameActive) {
        if (e.code === 'Space') { e.preventDefault(); stateRef.current.snake.vy = -7.5; }
        if (e.shiftKey || e.code === 'KeyF') handleShoot();
        if (e.code === 'ControlLeft' || e.code === 'ControlRight') handleSpecial();
      } else {
        if (showScoreScreen && (e.code === 'Space' || e.code === 'Enter')) {
           setShowScoreScreen(false);
           return;
        }
        if ((e.code === 'Space' || e.code === 'Enter') && !showShop && !showScoreScreen) {
          startGame();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [gameActive, showShop, showScoreScreen]);

  return (
    <div className="w-full h-screen bg-stone-950 flex flex-col items-center justify-center overflow-hidden font-sans text-stone-100">
      <div className="absolute top-8 left-8 z-10 pointer-events-none drop-shadow-2xl">
        <div className="text-4xl font-black text-red-600 tracking-tighter uppercase italic">Souls: {score}</div>
        <div className="flex gap-6 text-sm font-black mt-2 tracking-widest">
          <div className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-purple-500 shadow-[0_0_8px_#a855f7]"></span> AMMO: {ammo}</div>
          <div className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-orange-500 shadow-[0_0_8px_#f97316]"></span> DAMAGE: {damage}</div>
        </div>
        {selectedCharacter === 'pipa' && <div className="mt-2 text-xs font-bold text-pink-400">SPECIAL: CTRL (5s CD)</div>}
        {selectedCharacter === 'shark' && <div className="mt-2 text-xs font-bold text-blue-400">RAMPAGE: CTRL (10s CD)</div>}
        {selectedCharacter === 'eagle' && <div className="mt-2 text-xs font-bold text-amber-400">PASSIVE: 1.3x SCORE</div>}
        {selectedCharacter === 'scorpion' && <div className="mt-2 text-xs font-bold text-gray-400">PASSIVE: 2x DMG & DOUBLE SHOT</div>}
      </div>

      <canvas 
        ref={canvasRef}
        width={window.innerWidth}
        height={window.innerHeight}
        className="cursor-crosshair bg-stone-900"
        onMouseDown={(e) => {
          if (!gameActive) return;
          if (e.button === 0) stateRef.current.snake.vy = -7.5;
        }}
      />

      {/* SCORE SCREEN MODAL */}
      {showScoreScreen && !gameActive && (
        <div className="absolute inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
          <div className="bg-black rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl relative animate-bounce-in border-4 border-stone-800">
            {/* Header */}
            <div className="bg-red-600 h-24 w-full flex items-center justify-center relative">
               <div className="absolute -bottom-8 w-20 h-20 bg-amber-400 rounded-full border-8 border-black flex items-center justify-center shadow-lg text-3xl font-black text-white">
                 G
               </div>
            </div>
            
            {/* Content */}
            <div className="pt-12 pb-8 px-6 text-center">
              <h2 className="text-3xl font-black text-stone-100 mb-2 uppercase tracking-tighter">Run Ended!</h2>
              
              <div className="flex items-center justify-center gap-2 mb-8">
                <div className="w-8 h-8 bg-amber-400 rounded-full flex items-center justify-center text-white font-bold text-sm">G</div>
                <span className="text-5xl font-black text-white drop-shadow-md">
                  + {lastRunStats.coins}
                </span>
                {lastRunStats.multiplier > 1 && (
                  <span className="bg-orange-600 text-white text-xs font-bold px-2 py-1 rounded-full border border-orange-400 ml-2">
                    x{lastRunStats.multiplier}
                  </span>
                )}
              </div>

              <button 
                onClick={() => setShowScoreScreen(false)}
                className="w-full bg-red-600 hover:bg-red-500 text-white font-black text-xl py-4 rounded-full shadow-[0_4px_0_rgb(153,27,27)] active:shadow-none active:translate-y-[4px] transition-all uppercase tracking-widest"
              >
                Collect
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MAIN MENU */}
      {!gameActive && !loading && !showScoreScreen && (
        <div className="absolute inset-0 bg-black/95 backdrop-blur-md flex items-center justify-center z-20 p-4">
          <div className="bg-stone-900 border-x-8 border-red-900 p-12 rounded-[3rem] shadow-2xl max-w-md w-full text-center max-h-[90vh] overflow-y-auto">
            {!showShop ? (
              <>
                <h1 className="text-6xl font-black text-red-700 mb-2 tracking-tighter uppercase italic">Serpent Flight</h1>
                <p className="text-stone-500 font-bold uppercase tracking-[0.2em] text-[10px] mb-8">The Venomous Spirit Awakens</p>
                
                <div className="grid grid-cols-3 gap-4 mb-6">
                  <div className="bg-stone-800/50 p-4 rounded-xl border border-red-900/20">
                    <div className="text-[10px] uppercase text-stone-500 font-black mb-1">High Record</div>
                    <div className="text-2xl text-red-600 font-black">{highScore}</div>
                  </div>
                  <div className="bg-stone-800/50 p-4 rounded-xl border border-red-900/20">
                    <div className="text-[10px] uppercase text-stone-500 font-black mb-1">Total Souls</div>
                    <div className="text-2xl text-orange-600 font-black">{coins}</div>
                  </div>
                  <div className="bg-stone-800/50 p-4 rounded-xl border border-red-900/20">
                    <div className="text-[10px] uppercase text-stone-500 font-black mb-1">Active Spirit</div>
                    <div className="text-lg text-green-500 font-black capitalize">{CHARACTERS[selectedCharacter].name}</div>
                  </div>
                </div>

                <div className="flex gap-4 mb-6">
                  <button 
                    onClick={startGame}
                    className="flex-1 bg-red-700 hover:bg-red-600 text-white font-black py-4 rounded-2xl transition-all shadow-[0_6px_0_rgb(127,29,29)] active:shadow-none active:translate-y-[6px] text-lg tracking-widest uppercase"
                  >
                    Start Game
                  </button>
                  <button 
                    onClick={() => setShowShop(true)}
                    className="flex-1 bg-stone-700 hover:bg-stone-600 text-white font-black py-4 rounded-2xl transition-all shadow-[0_6px_0_rgb(60,60,60)] active:shadow-none active:translate-y-[6px] text-lg tracking-widest uppercase"
                  >
                    Temple Shop
                  </button>
                </div>

                <div className="flex flex-col items-center gap-2">
                  <p className="text-[10px] text-stone-600 font-black uppercase tracking-widest">Press Space to Start</p>
                  <button onClick={handleShare} className="text-stone-400 hover:text-white text-xs font-black uppercase tracking-widest border border-stone-700 px-4 py-2 rounded-lg hover:bg-stone-800 transition-colors">Share The Legend</button>
                  {copyFeedback && <span className="text-green-500 text-[10px] font-bold uppercase animate-bounce">{copyFeedback}</span>}
                </div>
              </>
            ) : (
              <>
                <h2 className="text-4xl font-black text-amber-500 mb-6 tracking-tighter uppercase">Temple Shop</h2>
                <div className="text-right mb-4 text-orange-400 font-bold">Souls Available: {coins}</div>
                <div className="flex flex-col gap-4 mb-8">
                  {Object.entries(CHARACTERS).map(([id, char]) => {
                    const isOwned = ownedCharacters.includes(id);
                    const isSelected = selectedCharacter === id;
                    return (
                      <div key={id} className="flex items-center justify-between bg-stone-800 p-4 rounded-xl border border-stone-700">
                        <div className="text-left">
                          <div className="font-black text-xl" style={{color: char.color}}>{char.name}</div>
                          <div className="text-xs text-stone-500 font-bold">{char.desc}</div>
                          <div className="text-[10px] text-stone-600 font-bold mt-1">{isOwned ? "OWNED" : `COST: ${char.cost}`}</div>
                        </div>
                        {isOwned ? (
                          <button 
                            onClick={() => selectCharacter(id)}
                            disabled={isSelected}
                            className={`px-6 py-2 rounded-lg font-black uppercase text-xs ${isSelected ? 'bg-green-600 text-white opacity-50 cursor-default' : 'bg-stone-600 hover:bg-stone-500 text-white'}`}
                          >
                            {isSelected ? "Equipped" : "Select"}
                          </button>
                        ) : (
                          <button 
                            onClick={() => buyCharacter(id)}
                            disabled={coins < char.cost}
                            className={`px-6 py-2 rounded-lg font-black uppercase text-xs ${coins >= char.cost ? 'bg-amber-600 hover:bg-amber-500 text-white' : 'bg-stone-700 text-stone-500 cursor-not-allowed'}`}
                          >
                            Buy
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                <button 
                  onClick={() => setShowShop(false)}
                  className="w-full bg-stone-700 hover:bg-stone-600 text-white font-black py-3 rounded-xl transition-all uppercase tracking-widest text-sm"
                >
                  Return to Altar
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {loading && <div className="text-red-700 animate-pulse font-black text-2xl tracking-[0.5em] uppercase">Summoning...</div>}
    </div>
  );
};

export default App;
