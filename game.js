// Simple platformer: Superhero Banker vs Scammers and Robbers
// Compact build with mocked SFX/animations to keep size small

(function() {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;

  // Mocked SFX system
  const SFX = {
    play: function(name) {
      // Intentionally no audio to keep it lightweight
    }
  };

  // Input
  const keys = Object.create(null);
  window.addEventListener('keydown', (e) => {
    keys[e.key] = true;
    if (e.code) keys[e.code] = true; // support layout-agnostic codes
  });
  window.addEventListener('keyup', (e) => {
    keys[e.key] = false;
    if (e.code) keys[e.code] = false;
  });

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // Camera
  const camera = { x: 0, y: 0 };

  // Level geometry (simple tiles as rectangles)
  // Units are pixels
  const platforms = [
    // ground
    { x: 0, y: H - 40, w: W * 5, h: 40 },
    // ledges
    { x: 200, y: H - 140, w: 180, h: 20 },
    { x: 480, y: H - 210, w: 160, h: 20 },
    { x: 780, y: H - 120, w: 220, h: 20 },
    { x: 1100, y: H - 180, w: 180, h: 20 },
    { x: 1380, y: H - 240, w: 160, h: 20 },
    { x: 1660, y: H - 150, w: 200, h: 20 },
    { x: 1980, y: H - 210, w: 160, h: 20 },
    { x: 2240, y: H - 120, w: 240, h: 20 }
  ];

  // Colors
  const COLORS = {
    bgSky: '#1a2a44',
    bgGround: '#0b1220',
    platform: '#29486b',
    player: '#27ae60',
    playerCape: '#2ecc71',
    scammer: '#eab308',
    robber: '#ef4444',
    text: '#e6edf3',
    shadow: 'rgba(0,0,0,0.25)',
  };

  // Rect Collisions
  function aabb(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function resolvePlatformCollision(entity, platforms) {
    for (let p of platforms) {
      if (!aabb(entity, p)) continue;
      const overlapX1 = entity.x + entity.w - p.x;
      const overlapX2 = p.x + p.w - entity.x;
      const overlapY1 = entity.y + entity.h - p.y;
      const overlapY2 = p.y + p.h - entity.y;
      const minX = Math.min(overlapX1, overlapX2);
      const minY = Math.min(overlapY1, overlapY2);
      if (minX < minY) {
        // resolve horizontally
        if (overlapX1 < overlapX2) entity.x -= overlapX1; else entity.x += overlapX2;
        entity.vx = 0;
      } else {
        // resolve vertically
        if (overlapY1 < overlapY2) {
          // move up (land on top)
          entity.y -= overlapY1;
          entity.vy = 0;
          entity.onGround = true;
        } else {
          // push down (hit ceiling)
          entity.y += overlapY2;
          entity.vy = Math.min(0, entity.vy);
        }
      }
    }
  }

  // Helpers for enemy pathing
  function getStandingPlatform(entity) {
    // Finds the platform the entity is standing on (if any)
    for (let p of platforms) {
      const onTop = entity.y + entity.h <= p.y + 1 && entity.y + entity.h >= p.y - 2;
      const overlapX = entity.x + entity.w > p.x + 1 && entity.x < p.x + p.w - 1;
      if (onTop && overlapX) return p;
    }
    return null;
  }

  function hasCeilingAbove(x, yTop, width, clearance) {
    const probe = { x: x, y: yTop - clearance, w: width, h: clearance };
    for (let p of platforms) {
      if (aabb(probe, p)) return true;
    }
    return false;
  }

  function findHeadroomX(entity, preferredDir, searchRange) {
    // Scan left/right to find a spot where there is enough vertical clearance to jump
    const step = 8;
    const clearance = 56; // needs to fit jump start
    let bestX = null;
    // Prioritize preferredDir by scanning offsets: 0, +step, -step, +2step, -2step, ...
    for (let k = 0; k * step <= searchRange; k++) {
      const dx = k * step;
      const offsets = preferredDir >= 0 ? [dx, -dx] : [-dx, dx];
      for (let off of offsets) {
        const x = entity.x + off;
        // Ensure we remain on same platform if possible
        const stand = getStandingPlatform(entity);
        if (stand && (x < stand.x + 2 || x + entity.w > stand.x + stand.w - 2)) continue;
        if (!hasCeilingAbove(x, entity.y, entity.w, clearance)) {
          bestX = x;
          return bestX;
        }
      }
    }
    return bestX;
  }

  function platformEdgeForEntity(p, entityWidth, side) {
    // side: -1 => left edge, +1 => right edge
    if (!p) return null;
    if (side < 0) return p.x + 6;
    return p.x + p.w - entityWidth - 6;
  }

  // Entities
  class Entity {
    constructor(x, y, w, h) {
      this.x = x; this.y = y; this.w = w; this.h = h;
      this.vx = 0; this.vy = 0;
      this.onGround = false;
      this.flip = false;
      this.alive = true;
      this.type = 'entity';
    }
    rect() { return { x: this.x, y: this.y, w: this.w, h: this.h }; }
  }

  class Player extends Entity {
    constructor(x, y) {
      super(x, y, 28, 40);
      this.speed = 200;
      this.jumpVel = -560;
      this.gravity = 1200;
      this.friction = 0.85;
      this.attackCooldown = 0;
      this.attackWindow = 0;
      this.health = 3;
      this.score = 0;
      this.type = 'player';
    }
    update(dt) {
      // Input
      const left = keys['ArrowLeft'] || keys['a'] || keys['A'] || keys['KeyA'];
      const right = keys['ArrowRight'] || keys['d'] || keys['D'] || keys['KeyD'];
      const jump = keys[' '] || keys['Space'] || keys['w'] || keys['W'] || keys['ArrowUp'] || keys['KeyW'];
      const attack = keys['k'] || keys['K'] || keys['j'] || keys['J'] || keys['KeyJ'] || keys['KeyK'];

      if (left && !right) { this.vx = -this.speed; this.flip = true; }
      else if (right && !left) { this.vx = this.speed; this.flip = false; }
      else this.vx *= this.friction;

      if (jump && this.onGround) {
        this.vy = this.jumpVel;
        this.onGround = false;
        SFX.play('jump');
      }

      if (this.attackCooldown > 0) this.attackCooldown -= dt;
      if (this.attackWindow > 0) this.attackWindow -= dt;
      if (attack && this.attackCooldown <= 0) {
        this.attackCooldown = 0.35;
        this.attackWindow = 0.25;
        SFX.play('attack');
      }

      // Physics
      this.vy += this.gravity * dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.onGround = false;
      resolvePlatformCollision(this, platforms);
    }
    getAttackHitbox() {
      if (this.attackWindow <= 0) return null;
      const range = 34;
      if (!this.flip) return { x: this.x + this.w, y: this.y + 8, w: range, h: this.h - 16 };
      return { x: this.x - range, y: this.y + 8, w: range, h: this.h - 16 };
    }
    draw(gx) {
      // Shadow
      ctx.fillStyle = COLORS.shadow;
      ctx.beginPath();
      ctx.ellipse(this.x - gx + this.w/2, this.y + this.h - 4, this.w/2, 6, 0, 0, Math.PI*2);
      ctx.fill();

      // Body
      ctx.fillStyle = COLORS.player;
      ctx.fillRect(this.x - gx, this.y, this.w, this.h);
      // Cape
      ctx.fillStyle = COLORS.playerCape;
      if (this.flip) ctx.fillRect(this.x - gx + this.w - 6, this.y + 6, 6, this.h - 14);
      else ctx.fillRect(this.x - gx, this.y + 6, 6, this.h - 14);
      // Tie (bank vibe)
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(this.x - gx + this.w/2 - 2, this.y + 10, 4, 10);

      // Attack swing visual
      if (this.attackWindow > 0) {
        const hb = this.getAttackHitbox();
        if (hb) {
          ctx.fillStyle = 'rgba(255,255,255,0.15)';
          ctx.fillRect(hb.x - gx, hb.y, hb.w, hb.h);
          ctx.strokeStyle = 'rgba(255,255,255,0.4)';
          ctx.strokeRect(hb.x - gx, hb.y, hb.w, hb.h);
        }
      }
    }
  }

  class Enemy extends Entity {
    constructor(x, y, kind) {
      super(x, y, 26, 36);
      this.kind = kind; // 'scammer' or 'robber'
      this.baseSpeed = kind === 'robber' ? 110 : 80;
      this.chaseSpeed = this.baseSpeed + 40;
      this.speed = this.baseSpeed;
      this.gravity = 1200;
      this.jumpVel = -520;
      this.dir = Math.random() < 0.5 ? -1 : 1;
      this.type = 'enemy';
      this.hitCooldown = 0;
      this.attackCooldown = 0;
      this.attackWindow = 0;
      this.state = 'patrol'; // patrol | chase
      this.visionRange = 360;
      this.verticalTolerance = 9999; // allow chasing across vertical difference
      this.wanderTimer = 0.5 + Math.random() * 1.5;
      // desync attack timings per enemy
      this.attackDesync = 0.2 + Math.random() * 0.6;
      this.dropBias = 0; // timer to avoid oscillating at edges
      this.seekTimer = 0; // time to spend pacing before jump up
      this.seekFlipTimer = 0; // flip direction periodically while seeking
      this.pauseTimer = 0; // enemy pauses occasionally (distance-scaled)
      this.pauseCooldown = 0; // time until next pause evaluation
      this.desiredSpacing = 44; // keep queue spacing between enemies
      this.seekTargetX = null; // target x to reach before jumping
      this.stuckTimer = 0; // accumulate time with no horizontal progress
      this.lastX = x;
    }
    update(dt) {
      if (!this.alive) return;
      if (this.hitCooldown > 0) this.hitCooldown -= dt;
      if (this.attackCooldown > 0) this.attackCooldown -= dt;
      if (this.attackWindow > 0) this.attackWindow -= dt;
      if (this.dropBias > 0) this.dropBias -= dt;
      if (this.pauseCooldown > 0) this.pauseCooldown -= dt;
      if (this.pauseTimer > 0) this.pauseTimer -= dt;

      // Decide state based on player proximity
      if (state.player) {
        const dx = (state.player.x + state.player.w/2) - (this.x + this.w/2);
        const dy = (state.player.y + state.player.h/2) - (this.y + this.h/2);
        const absDx = Math.abs(dx);
        const absDy = Math.abs(dy);
        if (absDx < this.visionRange) {
          this.state = 'chase';
          this.dir = dx < 0 ? -1 : 1;
          this.speed = this.chaseSpeed;
        } else {
          this.state = 'patrol';
          this.speed = this.baseSpeed;
        }
        // Climb/jump logic with headroom seeking and pathing
        const wantClimb = dy < -32; // player is above
        const wantDrop = dy > 32; // enemy is above player
        // Check headroom directly above enemy to avoid ceiling bumps
        let ceilingAbove = false;
        if (wantClimb) {
          const headProbe = { x: this.x + 2, y: this.y - 8, w: this.w - 4, h: 8 };
          for (let p of platforms) {
            if (aabb(headProbe, p)) { ceilingAbove = true; break; }
          }
        }
        if (this.onGround && wantDrop) {
          // Move toward nearest edge on player's side and drop down
          const myPlat = getStandingPlatform(this);
          if (myPlat) {
            const edgeX = platformEdgeForEntity(myPlat, this.w, dx < 0 ? -1 : 1);
            this.seekTargetX = edgeX;
            this.seekTimer = Math.max(this.seekTimer, 0.8);
            this.dir = (edgeX < this.x) ? -1 : 1;
            // allow drop when reaching edge (handled by edge support check already)
            this.wantDrop = true;
          }
        } else if (this.onGround && wantClimb && absDx < 400) {
          const myPlat = getStandingPlatform(this);
          const playerPlat = getStandingPlatform(state.player);
          // Primary strategy: move to the edge of current platform on player's side
          if (myPlat) {
            const targetEdge = platformEdgeForEntity(myPlat, this.w, dx < 0 ? -1 : 1);
            // If we don't already have a specific headroom target, prefer the edge
            if (this.seekTargetX === null || Math.random() < 0.3) {
              this.seekTargetX = targetEdge;
              this.seekTimer = Math.max(this.seekTimer, 1.0);
            }
          }

          if (ceilingAbove) {
            // Compute a specific target X with sufficient headroom
            const preferred = this.dir;
            const target = findHeadroomX(this, preferred, 220);
            if (target !== null) {
              this.seekTargetX = clamp(target, this.x - 220, this.x + 220);
              this.seekTimer = Math.max(this.seekTimer, 1.0);
            } else {
              // If no headroom spot found on this platform, head towards nearest edge towards player
              if (myPlat) {
                this.seekTargetX = platformEdgeForEntity(myPlat, this.w, dx < 0 ? -1 : 1);
                this.seekTimer = Math.max(this.seekTimer, 1.2);
              }
            }
          }
          if (this.seekTimer > 0) {
            this.seekTimer -= dt;
            this.seekFlipTimer -= dt;
            // Move towards seekTargetX if defined, else do periodic scan flips
            if (this.seekTargetX !== null) {
              this.dir = (this.seekTargetX < this.x) ? -1 : 1;
              // Re-check if headroom is clear at current position; then jump
              if (!hasCeilingAbove(this.x, this.y, this.w, 56)) {
                this.vy = this.jumpVel;
                this.onGround = false;
                this.seekTimer = 0;
                this.seekTargetX = null;
              }
            } else if (this.seekFlipTimer <= 0) {
              // periodic flip while seeking to scan for openings
              this.dir *= Math.random() < 0.5 ? -1 : 1;
              this.seekFlipTimer = 0.4 + Math.random() * 0.6;
            }
          }
          // If no ceiling above and we either finished seeking or randomly attempt — jump
          if (!ceilingAbove && (this.seekTimer <= 0)) {
            this.vy = this.jumpVel;
            this.onGround = false;
          }
        }
        // Prefer dropping off ledges when player is below to reach them
        this.wantDrop = dy > 30;

        // Distance-based pauses: the farther the player, the longer the pause window
        if (this.pauseCooldown <= 0 && this.onGround) {
          const distRatio = clamp(absDx / this.visionRange, 0, 1);
          // With some probability, start a pause
          if (Math.random() < 0.25 + 0.35 * distRatio) {
            this.pauseTimer = 0.15 + distRatio * 0.6; // up to ~0.75s pause
          }
          this.pauseCooldown = 0.8 + Math.random() * 1.6; // wait before next pause check
        }
      }

      // Patrol wandering: periodically flip
      if (this.state === 'patrol') {
        this.wanderTimer -= dt;
        if (this.wanderTimer <= 0) {
          if (Math.random() < 0.5) this.dir *= -1;
          this.wanderTimer = 0.8 + Math.random() * 1.8;
        }
      }

      // Queueing: avoid bunching by reducing speed when too close to another enemy ahead
      let speedFactor = 1;
      for (let other of state.enemies) {
        if (other === this || !other.alive) continue;
        const sameLane = Math.abs((other.y + other.h/2) - (this.y + this.h/2)) < 26;
        if (!sameLane) continue;
        const dxAhead = (other.x - this.x) * this.dir; // distance to other in facing direction
        if (dxAhead > 0 && dxAhead < this.desiredSpacing) {
          // scale speed down smoothly to 0 as distance approaches 0
          const ratio = clamp(dxAhead / this.desiredSpacing, 0, 1);
          speedFactor = Math.min(speedFactor, ratio);
        }
      }

      // Apply pause
      if (this.pauseTimer > 0) speedFactor = 0;

      this.vx = this.speed * this.dir * speedFactor;

      // Stuck detection: if barely moved horizontally for a while, switch target/flip
      if (Math.abs(this.x - this.lastX) < 0.5) {
        this.stuckTimer += dt;
      } else {
        this.stuckTimer = 0;
      }
      this.lastX = this.x;
      if (this.stuckTimer > 0.8) {
        // clear seek target and flip to escape under-platform stalls
        this.seekTargetX = null;
        this.dir *= -1;
        this.stuckTimer = 0.2;
      }
      this.vy += this.gravity * dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.onGround = false;
      const prevX = this.x;
      resolvePlatformCollision(this, platforms);
      // If horizontal collision, turn around
      if (Math.abs(this.x - prevX) < 0.01 && this.onGround) this.dir *= -1;
      // Edge turn: if near edge and onGround, sometimes flip
      if (this.onGround) {
        const ahead = { x: this.x + (this.dir * 10), y: this.y + this.h + 1, w: 2, h: 2 };
        let supported = false;
        for (let p of platforms) {
          if (aabb(ahead, p)) { supported = true; break; }
        }
        // If no support ahead (edge), decide whether to drop or turn
        if (!supported) {
          if (this.state === 'chase' && this.wantDrop && this.dropBias <= 0) {
            // allow drop off to reach lower player; add small bias timer
            this.dropBias = 0.4;
          } else {
            this.dir *= -1;
          }
        }
      }

      // Trigger attack if player in close range; use per-enemy desync
      if (state.player && this.attackCooldown <= 0) {
        const dx = (state.player.x + state.player.w/2) - (this.x + this.w/2);
        const dy = Math.abs((state.player.y + state.player.h/2) - (this.y + this.h/2));
        if (Math.abs(dx) < 54 && dy < 32) {
          this.dir = dx < 0 ? -1 : 1;
          this.attackCooldown = 0.7 + this.attackDesync; // staggered
          this.attackWindow = 0.22 + (this.kind === 'robber' ? 0.05 : 0);
        }
      }
    }
    getAttackHitbox() {
      if (this.attackWindow <= 0) return null;
      const range = 34; // same as player
      if (this.dir > 0) return { x: this.x + this.w, y: this.y + 8, w: range, h: this.h - 16 };
      return { x: this.x - range, y: this.y + 8, w: range, h: this.h - 16 };
    }
    draw(gx) {
      if (!this.alive) return;
      ctx.fillStyle = this.kind === 'robber' ? COLORS.robber : COLORS.scammer;
      ctx.fillRect(this.x - gx, this.y, this.w, this.h);
      // icon
      ctx.fillStyle = '#111827';
      if (this.kind === 'scammer') {
        // phone icon
        ctx.fillRect(this.x - gx + 6, this.y + 10, 4, 10);
        ctx.fillRect(this.x - gx + 10, this.y + 16, 4, 4);
      } else {
        // bag icon
        ctx.fillRect(this.x - gx + 7, this.y + 14, 12, 10);
        ctx.fillRect(this.x - gx + 10, this.y + 10, 6, 4);
      }

      if (this.attackWindow > 0) {
        const hb = this.getAttackHitbox();
        if (hb) {
          ctx.fillStyle = 'rgba(255,255,255,0.12)';
          ctx.fillRect(hb.x - gx, hb.y, hb.w, hb.h);
          ctx.strokeStyle = 'rgba(255,255,255,0.35)';
          ctx.strokeRect(hb.x - gx, hb.y, hb.w, hb.h);
        }
      }
    }
  }

  // Game state
  const state = {
    player: null,
    enemies: [],
    running: false,
    gameOver: false,
    victory: false,
    time: 0
  };

  function spawnLevel() {
    state.player = new Player(40, H - 200);
    const groundY = H - 40 - 36; // ground top for enemy height 36
    state.enemies = [
      // ledges
      new Enemy(300, H - 180, 'scammer'),
      new Enemy(520, H - 250, 'robber'),
      new Enemy(820, H - 160, 'scammer'),
      new Enemy(1120, H - 220, 'robber'),
      new Enemy(1420, H - 260, 'robber'),
      new Enemy(1700, H - 170, 'scammer'),
      // ground patrols
      new Enemy(950, groundY, 'scammer'),
      new Enemy(1250, groundY, 'robber'),
      new Enemy(1850, groundY, 'robber'),
      new Enemy(2150, groundY, 'scammer'),
      new Enemy(2400, groundY, 'robber')
    ];
    state.running = true;
    state.gameOver = false;
    state.victory = false;
    state.time = 0;
  }

  function restart() {
    spawnLevel();
  }

  // HUD
  function drawHUD() {
    ctx.fillStyle = COLORS.text;
    ctx.font = '16px ui-sans-serif, system-ui, -apple-system, Segoe UI';
    if (!state.player) {
      ctx.fillText('Нажми Enter чтобы начать', 16, 24);
      return;
    }
    ctx.fillText('Здоровье: ' + '❤'.repeat(state.player.health), 16, 24);
    ctx.fillText('Счёт: ' + state.player.score, 16, 46);
    ctx.fillText('Осталось противников: ' + state.enemies.filter(e => e.alive).length, 16, 68);
    if (!state.running && (state.gameOver || state.victory)) {
      const msg = state.victory ? 'Победа! Нажми R чтобы переиграть' : 'Поражение! Нажми R чтобы переиграть';
      ctx.fillText(msg, 16, 92);
    }
  }

  function update(dt) {
    if (!state.running) return;
    state.time += dt;
    const p = state.player;
    p.update(dt);

    // Camera follows player with clamp
    const levelWidth = W * 5;
    camera.x = clamp(p.x + p.w / 2 - W / 2, 0, levelWidth - W);

    for (let e of state.enemies) e.update(dt);

    // Player attack vs enemies
    const hb = p.getAttackHitbox();
    if (hb) {
      for (let e of state.enemies) {
        if (e.alive && aabb(hb, e)) {
          e.alive = false;
          p.score += e.kind === 'robber' ? 200 : 100;
          SFX.play('enemyDown');
        }
      }
    }

    // Enemies vs player (contact and attack)
    for (let e of state.enemies) {
      if (!e.alive) continue;
      // melee attack hitbox
      const ehb = e.getAttackHitbox && e.getAttackHitbox();
      if (ehb && aabb(p, ehb)) {
        if (e.hitCooldown <= 0) {
          p.health -= 1;
          e.hitCooldown = 0.8;
          SFX.play('hit');
          p.vx = (p.x < e.x) ? -220 : 220;
          p.vy = -220;
          if (p.health <= 0) {
            state.running = false; state.gameOver = true; state.victory = false;
          }
        }
      } else if (aabb(p, e) && e.hitCooldown <= 0) {
        p.health -= 1;
        e.hitCooldown = 0.8;
        SFX.play('hit');
        // knockback
        p.vx = (p.x < e.x) ? -200 : 200;
        p.vy = -200;
        if (p.health <= 0) {
          state.running = false; state.gameOver = true; state.victory = false;
        }
      }
    }

    // Victory when all enemies down
    if (state.enemies.every(e => !e.alive)) {
      state.running = false; state.victory = true; state.gameOver = false;
    }
  }

  function drawBackground() {
    // sky gradient already via CSS; add parallax blocks
    ctx.save();
    ctx.fillStyle = '#0f1b2d';
    const parallax = camera.x * 0.3;
    for (let i = 0; i < 8; i++) {
      const x = ((i * 260 - parallax) % (W + 260)) - 60;
      ctx.fillRect(x, H - 260, 220, 200);
    }
    ctx.restore();
  }

  function drawLevel() {
    // Platforms
    ctx.fillStyle = COLORS.platform;
    for (let p of platforms) {
      ctx.fillRect(p.x - camera.x, p.y, p.w, p.h);
    }
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    drawBackground();
    drawLevel();
    // Entities
    if (state.player) {
      state.player.draw(camera.x);
      for (let e of state.enemies) e.draw(camera.x);
    }
    drawHUD();
  }

  let lastTime = 0;
  function loop(ts) {
    const t = ts / 1000;
    const dt = Math.min(0.033, t - lastTime);
    lastTime = t;

    if (state.running) update(dt);
    draw();

    requestAnimationFrame(loop);
  }

  // Public API to start game from overlay
  window.Game = {
    start: function() {
      spawnLevel();
      // hide overlay managed in HTML script
    }
  };

  // Global keys for start/restart
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !state.player) {
      spawnLevel();
      const overlay = document.getElementById('overlay');
      overlay && overlay.classList.add('hidden');
    }
    if (e.key === 'r' || e.key === 'R') {
      restart();
      const overlay = document.getElementById('overlay');
      overlay && overlay.classList.add('hidden');
    }
  });

  // Auto boot render + handle Enter if overlay hidden programmatically
  requestAnimationFrame(loop);
})();


