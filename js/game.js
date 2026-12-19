// game.js — core gameplay simulation for Tempest 2000 — Neon Web.
import * as THREE from 'three';
import { Web, WEB_TYPES, PALETTES } from './web.js';

const TAU = Math.PI * 2;
const V0 = new THREE.Vector3();

const ENEMY_DEFS = {
  crawler:  { hp: 1, points: 50,  hueOff: 0.50, size: 5.5, climb: 0.50 },
  flipper:  { hp: 1, points: 80,  hueOff: 0.14, size: 5.5, climb: 0.46 },
  bolt:     { hp: 2, points: 120, hueOff: 0.33, size: 6.5, climb: 0.42 },
  fuseball: { hp: 1, points: 100, hueOff: 0.62, size: 5.0, climb: 0.44 },
  spiker:   { hp: 1, points: 150, hueOff: 0.95, size: 6.0, climb: 0.40 },
  burrower: { hp: 1, points: 200, hueOff: 0.42, size: 6.0, climb: 0 },
};

function wireGeom(type) {
  switch (type) {
    case 'crawler': return new THREE.EdgesGeometry(new THREE.TetrahedronGeometry(1));
    case 'flipper': return new THREE.EdgesGeometry(new THREE.OctahedronGeometry(1));
    case 'bolt': return new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1));
    case 'fuseball': return new THREE.EdgesGeometry(new THREE.BoxGeometry(1.3, 1.3, 1.3));
    case 'spiker': {
      const g = new THREE.EdgesGeometry(new THREE.ConeGeometry(0.8, 1.8, 4, 1));
      return g;
    }
    case 'burrower': return new THREE.EdgesGeometry(new THREE.ConeGeometry(1, 1.4, 3, 1));
    default: return new THREE.EdgesGeometry(new THREE.TetrahedronGeometry(1));
  }
}

export class Game {
  constructor(refs) {
    this.scene = refs.scene;
    this.camera = refs.camera;
    this.audio = refs.audio;
    this.particles = refs.particles;
    this.shockwaves = refs.shockwaves;
    this.glowTex = refs.glowTex;
    this.ev = refs.events || {};

    this.state = 'boot'; // boot | attract | play | dying | transition | over
    this.web = null;
    this.wave = 1;
    this.score = 0;
    this.lives = 3;
    this.nextExtra = 50000;
    this.combo = 0;
    this.comboTimer = 0;
    this.kills = 0;
    this.zapCharge = 0;
    this.zapMax = 30;

    this.player = {
      theta: 0, laneF: 0, fireCd: 0, invuln: 0,
      laserT: 0, shieldT: 0, droidT: 0, droidCd: 0, droidAngle: 0,
      mesh: null, droidMesh: null,
    };

    this.enemies = [];
    this.bullets = [];
    this.eBullets = [];
    this.spikes = [];
    this.powerups = [];
    this.droidBullets = [];
    this.spawnQueue = [];
    this.spawnTimer = 0;
    this.burrowerTimer = 0;
    this.powerupKills = 0;
    this.stateT = 0;
    this.rollTarget = 0;
    this.flipTimer = 0;
    this.melt = 0;
    this.shakeReq = 0;
    this.flashReq = 0;
    this.hueReq = 0;
    this.pendingWebBuild = null;

    this._buildShip();
  }

  // ------------------------------------------------------------------ setup
  _buildShip() {
    const g = new THREE.Group();
    const pts = [];
    const seg = (x1, y1, x2, y2) => pts.push(x1, y1, 0, x2, y2, 0);
    // claw: three prongs + body, forward = +Y (points at web center)
    seg(0, -4, 0, 9);
    seg(-4.5, -3, -2.2, 7.5); seg(-2.2, 7.5, -0.8, 9.5);
    seg(4.5, -3, 2.2, 7.5); seg(2.2, 7.5, 0.8, 9.5);
    seg(-4.5, -3, 0, -5.5); seg(0, -5.5, 4.5, -3);
    seg(-2.6, 1.5, 2.6, 1.5);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.shipMat = new THREE.LineBasicMaterial({
      color: 0xdffcff, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
    });
    const lines = new THREE.LineSegments(geo, this.shipMat);
    lines.renderOrder = 8;
    g.add(lines);
    g.scale.setScalar(1.2);
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.glowTex, color: 0x66f9ff, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, opacity: 0.9,
    }));
    spr.scale.setScalar(16);
    spr.renderOrder = 7;
    g.add(spr);
    this.shipSprite = spr;
    g.visible = false;
    this.scene.add(g);
    this.player.mesh = g;

    // AI droid: small orbiting companion
    const dg = new THREE.Group();
    const dgeo = new THREE.EdgesGeometry(new THREE.OctahedronGeometry(3.4));
    const dmat = new THREE.LineBasicMaterial({
      color: 0xb6ff3b, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
    });
    const dl = new THREE.LineSegments(dgeo, dmat);
    dl.renderOrder = 8;
    dg.add(dl);
    const dspr = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.glowTex, color: 0xb6ff3b, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, opacity: 0.7,
    }));
    dspr.scale.setScalar(12);
    dg.add(dspr);
    dg.visible = false;
    this.scene.add(dg);
    this.player.droidMesh = dg;
  }

  _webConfig(wave) {
    const i = wave - 1;
    return {
      lanes: [16, 20, 24, 28, 32, 24][i % 6],
      rings: 4 + (i % 3),
      type: WEB_TYPES[i % WEB_TYPES.length],
      paletteIndex: i % PALETTES.length,
    };
  }

  _makeWeb(wave) {
    if (this.web) this.web.dispose();
    const cfg = this._webConfig(wave);
    this.web = new Web(this.scene, cfg);
    this.webName = `${cfg.type.toUpperCase()} // ${PALETTES[cfg.paletteIndex].name}`;
    this.flipTimer = 0;
    this.rollTarget = 0;
  }

  // ------------------------------------------------------------- lifecycle
  startAttract() {
    this.state = 'attract';
    this.wave = 3;
    this._makeWeb(3);
    this.player.mesh.visible = false;
    this.player.droidMesh.visible = false;
    this.spawnTimer = 0.3;
  }

  startGame() {
    this.score = 0; this.lives = 3; this.nextExtra = 50000;
    this.combo = 0; this.kills = 0; this.zapCharge = 0;
    this.wave = 1;
    this._clearEntities();
    this._makeWeb(1);
    this.player.mesh.visible = true;
    this.player.theta = 0;
    this.player.invuln = 2;
    this.player.laserT = this.player.shieldT = this.player.droidT = 0;
    this.state = 'play';
    this._buildSpawnQueue();
    if (this.ev.onHud) this.ev.onHud();
    if (this.ev.onWave) this.ev.onWave(this.wave, this.webName);
    this.audio.setWave(1);
  }

  _clearEntities() {
    for (const e of this.enemies) this._destroyEnemyMesh(e);
    this.enemies.length = 0;
    for (const b of this.bullets) this.scene.remove(b.mesh);
    this.bullets.length = 0;
    for (const b of this.eBullets) this.scene.remove(b.mesh);
    this.eBullets.length = 0;
    for (const s of this.spikes) this.scene.remove(s.mesh);
    this.spikes.length = 0;
    for (const p of this.powerups) this.scene.remove(p.mesh);
    this.powerups.length = 0;
    for (const b of this.droidBullets) this.scene.remove(b.mesh);
    this.droidBullets.length = 0;
    this.spawnQueue.length = 0;
  }

  _buildSpawnQueue() {
    const w = this.wave;
    const budget = Math.min(42, 7 + w * 3);
    const table = ['crawler'];
    if (w >= 2) table.push('flipper');
    if (w >= 3) table.push('bolt', 'fuseball');
    if (w >= 5) table.push('spiker');
    if (w >= 7) table.push('flipper', 'bolt');
    for (let i = 0; i < budget; i++) {
      this.spawnQueue.push({
        type: table[Math.floor(Math.random() * table.length)],
        delay: Math.max(0.32, 1.5 - w * 0.09) * (0.6 + Math.random() * 0.8),
      });
    }
  }

  // ---------------------------------------------------------------- update
  update(dt, time, input) {
    this.melt = Math.max(0, this.melt - dt * 0.8);
    this.shakeReq = Math.max(0, this.shakeReq - dt * 3);
    this.flashReq = Math.max(0, this.flashReq - dt * 4);
    this.hueReq *= Math.pow(0.2, dt);

    const pulse = this.audio.getPulse();
    if (this.web) this.web.update(time, dt, pulse);

    if (this.state === 'attract') this._updateAttract(dt, time);
    else if (this.state === 'play') this._updatePlay(dt, time, input);
    else if (this.state === 'dying') this._updateDying(dt, time);
    else if (this.state === 'transition') this._updateTransition(dt, time);

    this.particles.update(dt);
    this.shockwaves.update(dt);
    this._updateEnemyMeshes(dt, time);
  }

  _updateAttract(dt, time) {
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.enemies.length < 9) {
      this.spawnTimer = 0.55 + Math.random() * 0.5;
      const types = ['crawler', 'flipper', 'fuseball', 'bolt'];
      this._spawnEnemy(types[Math.floor(Math.random() * types.length)], true);
    }
    this._updateEnemies(dt, time, false);
    // camera drifts
    this.camera.position.x = Math.sin(time * 0.11) * 26;
    this.camera.position.y = -58 + Math.cos(time * 0.09) * 14;
    this.camera.lookAt(0, 6, -14);
  }

  _updatePlay(dt, time, input) {
    const p = this.player;
    const w = this.web;

    // --- player movement
    p.theta += input.rot * 3.5 * dt;
    p.laneF = w.angleToLaneF(p.theta);
    p.fireCd -= dt;
    p.invuln = Math.max(0, p.invuln - dt);
    p.laserT = Math.max(0, p.laserT - dt);
    p.shieldT = Math.max(0, p.shieldT - dt);
    p.droidT = Math.max(0, p.droidT - dt);

    w.nodePos(p.laneF, w.rings - 1, V0);
    p.mesh.position.copy(V0);
    p.mesh.rotation.z = p.theta + Math.PI / 2;
    const blink = p.invuln > 0 && Math.floor(time * 14) % 2 === 0;
    p.mesh.visible = !blink;
    const shipHue = p.shieldT > 0 ? (time * 0.9) % 1 : 0.52;
    this.shipMat.color.setHSL(shipHue, 1, p.laserT > 0 ? 0.85 : 0.78);
    this.shipSprite.material.color.setHSL(shipHue, 1, 0.6);
    this.shipSprite.scale.setScalar(15 + Math.sin(time * 9) * 2 + (p.laserT > 0 ? 6 : 0));

    // --- fire
    if (input.fire && p.fireCd <= 0) {
      p.fireCd = p.laserT > 0 ? 0.09 : 0.13;
      this._fireBullet();
      this.audio.laser();
    }

    // --- superzapper
    if (input.zap && this.zapCharge >= this.zapMax) this._superzapper();

    // --- droid
    p.droidMesh.visible = p.droidT > 0;
    if (p.droidT > 0) {
      p.droidAngle += dt * 1.4;
      const da = p.theta + Math.PI * 0.75 + Math.sin(p.droidAngle) * 0.35;
      w.nodePos(w.angleToLaneF(da), w.rings - 1, V0);
      p.droidMesh.position.set(V0.x * 1.16, V0.y * 1.16, V0.z + 8);
      p.droidMesh.rotation.y += dt * 3;
      p.droidCd -= dt;
      if (p.droidCd <= 0 && this.enemies.length) {
        p.droidCd = 0.65;
        this._fireDroid();
      }
    }

    // --- spawning
    this.spawnTimer -= dt;
    if (this.spawnQueue.length && this.spawnTimer <= 0 && this.enemies.length < 26) {
      const item = this.spawnQueue.shift();
      this.spawnTimer = item.delay;
      this._spawnEnemy(item.type, false);
    }
    this.burrowerTimer -= dt;
    if (this.wave >= 3 && this.burrowerTimer <= 0 && this.wave >= 3) {
      this.burrowerTimer = Math.max(3.5, 8 - this.wave * 0.3);
      const rimBurrowers = this.enemies.filter((e) => e.state === 'rim').length;
      if (rimBurrowers < 3) this._spawnEnemy('burrower', false);
    }

    // --- flip webs roll the camera
    if (w.type === 'flip') {
      this.flipTimer += dt;
      if (this.flipTimer > 7) {
        this.flipTimer = 0;
        this.rollTarget = this.rollTarget === 0 ? Math.PI : 0;
        this.shakeReq = Math.max(this.shakeReq, 0.5);
        if (this.ev.onFlip) this.ev.onFlip();
      }
    }

    // --- combo decay
    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) { this.combo = 0; if (this.ev.onHud) this.ev.onHud(); }
    }

    this._updateEnemies(dt, time, true);
    this._updateBullets(dt);
    this._updateEBullets(dt, time);
    this._updateSpikes(dt, time);
    this._updatePowerups(dt, time);
    this._updateDroidBullets(dt);
    this._checkWaveClear(dt);
  }

  _updateDying(dt, time) {
    this.stateT -= dt;
    this._updateEnemies(dt, time, false);
    this._updateEBullets(dt, time);
    if (this.stateT <= 0) {
      if (this.lives > 0) {
        this.state = 'play';
        this.player.invuln = 2.5;
        // mercy: clear rim threats
        for (const e of [...this.enemies]) {
          if (e.state === 'rim') this._killEnemy(e, false);
        }
        this.eBullets.forEach((b) => this.scene.remove(b.mesh));
        this.eBullets.length = 0;
        if (this.ev.onHud) this.ev.onHud();
      } else {
        this.state = 'over';
        if (this.ev.onGameOver) this.ev.onGameOver(this.score);
      }
    }
  }

  _updateTransition(dt, time) {
    this.stateT -= dt;
    this.melt = Math.min(1, this.melt + dt * 1.4);
    if (this.stateT <= 0.8 && this.pendingWebBuild) {
      this._makeWeb(this.wave);
      this.pendingWebBuild = null;
      this.audio.warp();
    }
    if (this.stateT <= 0) {
      this.melt = 0;
      this.state = 'play';
      this.player.invuln = 1.5;
      this._buildSpawnQueue();
      this.spawnTimer = 1;
      if (this.ev.onWave) this.ev.onWave(this.wave, this.webName);
      if (this.ev.onHud) this.ev.onHud();
      this.audio.setWave(this.wave);
    }
  }

  // ---------------------------------------------------------------- enemies
  _spawnEnemy(type, ambient) {
    const def = ENEMY_DEFS[type];
    const w = this.web;
    const lane = Math.floor(Math.random() * w.lanes);
    const grp = new THREE.Group();
    const hue = (w.palette.hue + def.hueOff) % 1;
    const mat = new THREE.LineBasicMaterial({
      color: new THREE.Color().setHSL(hue, 1, 0.7), transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
    });
    const wire = new THREE.LineSegments(wireGeom(type), mat);
    wire.renderOrder = 5;
    grp.add(wire);
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.glowTex, color: new THREE.Color().setHSL(hue, 1, 0.6),
      transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, depthTest: false, opacity: 0.42,
    }));
    spr.scale.setScalar(def.size * 1.4);
    spr.renderOrder = 4;
    grp.add(spr);
    grp.scale.setScalar(0.1);
    this.scene.add(grp);

    const e = {
      type, def, lane, ringF: type === 'burrower' ? w.rings - 1 : -0.4,
      state: type === 'burrower' ? 'rim' : 'climb',
      hp: def.hp + (this.wave >= 8 && def.hp > 1 ? 1 : 0),
      hue, mesh: grp, wire, spr, ambient: !!ambient,
      speed: def.climb * (1 + this.wave * 0.045) * (0.85 + Math.random() * 0.3),
      spin: (Math.random() - 0.5) * 4,
      shootCd: 1 + Math.random() * 1.5,
      bornAt: performance.now() / 1000,
      zig: Math.random() * TAU,
    };
    if (type === 'burrower') {
      // spawn away from player
      let tries = 0;
      do { e.lane = Math.floor(Math.random() * w.lanes); tries++; }
      while (w.laneDist(e.lane, this.player.laneF) < w.lanes * 0.3 && tries < 20);
    }
    this.enemies.push(e);
    return e;
  }

  _destroyEnemyMesh(e) {
    this.scene.remove(e.mesh);
    e.wire.geometry.dispose();
    e.wire.material.dispose();
    e.spr.material.dispose();
  }

  _updateEnemies(dt, time, live) {
    const w = this.web;
    const p = this.player;
    for (const e of [...this.enemies]) {
      // materialize
      const targetScale = e.def.size;
      if (e.mesh.scale.x < targetScale) {
        e.mesh.scale.setScalar(Math.min(targetScale, e.mesh.scale.x + dt * targetScale * 4));
      }
      e.wire.rotation.x += e.spin * dt;
      e.wire.rotation.y += e.spin * 1.3 * dt;

      if (e.state === 'climb') {
        let sp = e.speed;
        if (e.type === 'fuseball') sp *= 1 + (e.ringF / (w.rings - 1)) * 1.8;
        if (w.type === 'grav') sp *= 1 + (e.ringF / (w.rings - 1)) * 1.2;
        e.ringF += sp * dt;
        if (e.type === 'flipper') {
          e.zig += dt * 5;
          e.lane += Math.sin(e.zig) * dt * 3.2;
          e.lane = ((e.lane % w.lanes) + w.lanes) % w.lanes;
        }
        if (e.type === 'bolt' && e.ringF >= w.rings * 0.45) {
          e.state = 'shoot';
          e.ringF = w.rings * 0.45;
        }
        if (e.ringF >= w.rings - 1) {
          e.ringF = w.rings - 1;
          if (e.ambient) {
            w.nodePos(e.lane, e.ringF, V0);
            this.particles.burst(V0, e.hue, 14, 40, 0.6);
            this._destroyEnemyMesh(e);
            this.enemies.splice(this.enemies.indexOf(e), 1);
            continue;
          }
          e.state = 'rim';
        }
      } else if (e.state === 'shoot') {
        e.shootCd -= dt;
        if (e.shootCd <= 0 && live) {
          e.shootCd = Math.max(0.9, 2.1 - this.wave * 0.08) + Math.random() * 0.8;
          this._fireEnemyBullet(e);
        }
      } else if (e.state === 'rim') {
        if (e.ambient || !live) {
          e.lane += dt * 1.5;
        } else {
          // hunt the player along the rim
          const d = ((p.laneF - e.lane) % w.lanes + w.lanes * 1.5) % w.lanes - w.lanes * 0.5;
          const dir = Math.sign(d);
          e.lane += dir * (2.1 + this.wave * 0.06) * dt;
          e.lane = ((e.lane % w.lanes) + w.lanes) % w.lanes;
          if (live && w.laneDist(e.lane, p.laneF) < 0.55) this._hitPlayer();
        }
      }

      w.nodePos(e.lane, e.ringF, V0);
      e.mesh.position.copy(V0);
      const pulseS = 1 + Math.sin(time * 6 + e.zig) * 0.12;
      e.spr.scale.setScalar(e.def.size * 1.4 * pulseS * (e.mesh.scale.x / e.def.size));

      // body collision with player at the rim
      if (live && e.state !== 'rim' && e.ringF > w.rings - 1.5 &&
          w.laneDist(e.lane, p.laneF) < 0.6) {
        this._hitPlayer();
      }
    }
  }

  _fireEnemyBullet(e) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, -4, 0, 0, 4, 0], 3));
    const mat = new THREE.LineBasicMaterial({
      color: new THREE.Color().setHSL((e.hue + 0.1) % 1, 1, 0.75),
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false,
    });
    const mesh = new THREE.LineSegments(geo, mat);
    mesh.renderOrder = 6;
    this.scene.add(mesh);
    this.eBullets.push({ lane: e.lane, ringF: e.ringF, mesh, speed: this.web.rings / 0.9 });
    this.audio.enemyShoot();
  }

  _updateEBullets(dt, time) {
    const w = this.web;
    for (const b of [...this.eBullets]) {
      b.ringF += b.speed * dt;
      const a = w.laneAngle(b.lane) - Math.PI / 2;
      w.nodePos(b.lane, b.ringF, V0);
      b.mesh.position.copy(V0);
      b.mesh.rotation.z = a;
      if (b.ringF >= w.rings - 1.1) {
        if (w.laneDist(b.lane, this.player.laneF) < 0.6) this._hitPlayer();
        this.scene.remove(b.mesh);
        b.mesh.geometry.dispose(); b.mesh.material.dispose();
        this.eBullets.splice(this.eBullets.indexOf(b), 1);
      }
    }
  }

  // ----------------------------------------------------------------- shooting
  _fireBullet() {
    const p = this.player;
    const w = this.web;
    const laser = p.laserT > 0;
    const geo = new THREE.BufferGeometry();
    const len = laser ? 9 : 6;
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, -len, 0, 0, len, 0], 3));
    const mat = new THREE.LineBasicMaterial({
      color: laser ? 0xffffff : 0xaef9ff,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false,
    });
    const mesh = new THREE.LineSegments(geo, mat);
    mesh.renderOrder = 6;
    this.scene.add(mesh);
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.glowTex, color: laser ? 0xffffff : 0x55eeff,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
      opacity: 0.9,
    }));
    spr.scale.setScalar(laser ? 13 : 8);
    mesh.add(spr);
    this.bullets.push({
      lane: p.laneF, ringF: w.rings - 1, mesh,
      speed: w.rings / 0.42, pierce: laser, dmg: laser ? 2 : 1,
      hitIds: new Set(),
    });
  }

  _updateBullets(dt) {
    const w = this.web;
    for (const b of [...this.bullets]) {
      b.ringF -= b.speed * dt;
      const a = w.laneAngle(b.lane) - Math.PI / 2;
      w.nodePos(b.lane, b.ringF, V0);
      b.mesh.position.copy(V0);
      b.mesh.rotation.z = a;
      if (b.ringF < -0.7) {
        this.scene.remove(b.mesh);
        this.bullets.splice(this.bullets.indexOf(b), 1);
        continue;
      }
      // collisions
      for (const e of this.enemies) {
        if (b.hitIds.has(e)) continue;
        if (w.laneDist(b.lane, e.lane) < 0.55 && Math.abs(b.ringF - e.ringF) < 0.5) {
          b.hitIds.add(e);
          e.hp -= b.dmg;
          w.nodePos(e.lane, e.ringF, V0);
          this.particles.burst(V0, e.hue, 8, 34, 0.4);
          if (e.hp <= 0) this._killEnemy(e, true);
          if (!b.pierce) {
            this.scene.remove(b.mesh);
            this.bullets.splice(this.bullets.indexOf(b), 1);
            break;
          }
        }
      }
    }
  }

  _killEnemy(e, scored) {
    const w = this.web;
    const idx = this.enemies.indexOf(e);
    if (idx === -1) return;
    this.enemies.splice(idx, 1);
    w.nodePos(e.lane, e.ringF, V0);
    const pos = V0.clone();
    this.particles.burst(pos, e.hue, 26, 60, 0.9);
    this.shockwaves.spawn(pos, e.hue, 26, 0.5);
    this.audio.explode(e.def.size / 6);
    this.shakeReq = Math.min(1, this.shakeReq + 0.12);

    if (e.type === 'spiker' && e.state !== 'rim') this._dropSpike(e.lane);

    if (scored) {
      this.combo++;
      this.comboTimer = 4;
      const mult = Math.min(8, 1 + Math.floor(this.combo / 8));
      this.score += e.def.points * mult;
      this.kills++;
      this.zapCharge = Math.min(this.zapMax, this.zapCharge + 2);
      this.powerupKills++;
      if (this.powerupKills >= 14) {
        this.powerupKills = 0;
        this._dropPowerup();
      }
      if (this.score >= this.nextExtra) {
        this.nextExtra += this.wave >= 4 ? 150000 : 100000;
        this.lives++;
        this.audio.extraLife();
        if (this.ev.onExtraLife) this.ev.onExtraLife();
      }
      if (this.ev.onHud) this.ev.onHud();
    }
    this._destroyEnemyMesh(e);
  }

  _superzapper() {
    this.zapCharge = 0;
    this.audio.zap();
    this.flashReq = 1;
    this.shakeReq = 1;
    this.melt = Math.max(this.melt, 0.5);
    this.shockwaves.spawn(new THREE.Vector3(0, 0, 0), 0.3, 240, 1.1);
    this.shockwaves.spawn(new THREE.Vector3(0, 0, 0), 0.55, 180, 0.9);
    for (const e of [...this.enemies]) this._killEnemy(e, true);
    for (const s of [...this.spikes]) {
      this.scene.remove(s.mesh);
      this.spikes.splice(this.spikes.indexOf(s), 1);
    }
    for (const b of [...this.eBullets]) {
      this.scene.remove(b.mesh);
      this.eBullets.splice(this.eBullets.indexOf(b), 1);
    }
    if (this.ev.onHud) this.ev.onHud();
  }

  // ------------------------------------------------------------------ spikes
  _dropSpike(lane) {
    const w = this.web;
    const grp = new THREE.Group();
    const pts = [];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU;
      pts.push(0, 0, 0, Math.cos(a) * 5, Math.sin(a) * 5, 6 + Math.random() * 4);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xff3322, blending: THREE.AdditiveBlending, transparent: true,
      depthWrite: false, depthTest: false,
    });
    const lines = new THREE.LineSegments(geo, mat);
    lines.renderOrder = 5;
    grp.add(lines);
    w.nodePos(lane, w.rings - 1, V0);
    grp.position.copy(V0);
    this.scene.add(grp);
    this.spikes.push({ lane, mesh: grp, t: 7, wire: lines });
  }

  _updateSpikes(dt, time) {
    const w = this.web;
    for (const s of [...this.spikes]) {
      s.t -= dt;
      s.wire.rotation.z += dt * 2;
      s.wire.scale.setScalar(1 + Math.sin(time * 10) * 0.15);
      if (s.t <= 0) {
        this.scene.remove(s.mesh);
        this.spikes.splice(this.spikes.indexOf(s), 1);
        continue;
      }
      if (w.laneDist(s.lane, this.player.laneF) < 0.5 && this.player.invuln <= 0 && this.player.shieldT <= 0) {
        this._hitPlayer();
      }
    }
  }

  // ---------------------------------------------------------------- powerups
  _dropPowerup() {
    const w = this.web;
    const types = ['laser', 'shield', 'droid'];
    const type = types[Math.floor(Math.random() * types.length)];
    const lane = Math.floor(Math.random() * w.lanes);
    const grp = new THREE.Group();
    const geo = new THREE.EdgesGeometry(new THREE.OctahedronGeometry(6));
    const mat = new THREE.LineBasicMaterial({
      color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true,
      depthWrite: false, depthTest: false,
    });
    const wire = new THREE.LineSegments(geo, mat);
    wire.renderOrder = 6;
    grp.add(wire);
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.glowTex, color: type === 'laser' ? 0x66f9ff : type === 'shield' ? 0xff2bd6 : 0xb6ff3b,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, opacity: 0.9,
    }));
    spr.scale.setScalar(26);
    grp.add(spr);
    grp.scale.setScalar(0.1);
    w.nodePos(lane, -0.4, V0);
    grp.position.copy(V0);
    this.scene.add(grp);
    this.powerups.push({ type, lane, ringF: -0.4, mesh: grp, wire, spr });
    if (this.ev.onPowerupSpawn) this.ev.onPowerupSpawn(type);
  }

  _updatePowerups(dt, time) {
    const w = this.web;
    const p = this.player;
    for (const pu of [...this.powerups]) {
      pu.ringF += (w.rings + 0.6) / 3.6 * dt;
      pu.wire.rotation.y += dt * 3;
      pu.wire.rotation.x += dt * 1.7;
      pu.mesh.scale.setScalar(Math.min(1, pu.mesh.scale.x + dt * 3));
      w.nodePos(pu.lane, pu.ringF, V0);
      pu.mesh.position.copy(V0);
      pu.spr.scale.setScalar(26 + Math.sin(time * 8) * 6);
      if (pu.ringF >= w.rings - 1.15) {
        if (w.laneDist(pu.lane, p.laneF) < 1.0) {
          this._applyPowerup(pu.type);
        }
        this.scene.remove(pu.mesh);
        pu.wire.geometry.dispose(); pu.wire.material.dispose(); pu.spr.material.dispose();
        this.powerups.splice(this.powerups.indexOf(pu), 1);
      }
    }
  }

  _applyPowerup(type) {
    const p = this.player;
    this.audio.powerup();
    this.flashReq = Math.max(this.flashReq, 0.35);
    if (type === 'laser') p.laserT = 8;
    else if (type === 'shield') p.shieldT = 6;
    else if (type === 'droid') { p.droidT = 12; p.droidCd = 0.3; }
    if (this.ev.onPowerup) this.ev.onPowerup(type);
    if (this.ev.onHud) this.ev.onHud();
  }

  _fireDroid() {
    const p = this.player;
    // nearest enemy
    let best = null, bestD = Infinity;
    const pv = p.mesh.position;
    for (const e of this.enemies) {
      const d = pv.distanceToSquared(e.mesh.position);
      if (d < bestD) { bestD = d; best = e; }
    }
    if (!best) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, -2.5, 0, 0, 2.5, 0], 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xb6ff3b, blending: THREE.AdditiveBlending, transparent: true,
      depthWrite: false, depthTest: false,
    });
    const mesh = new THREE.LineSegments(geo, mat);
    mesh.position.copy(p.droidMesh.position);
    mesh.renderOrder = 6;
    this.scene.add(mesh);
    const dir = best.mesh.position.clone().sub(mesh.position).normalize().multiplyScalar(260);
    this.droidBullets.push({ mesh, vel: dir, life: 1.4 });
    this.audio.laser();
  }

  _updateDroidBullets(dt) {
    for (const b of [...this.droidBullets]) {
      b.life -= dt;
      b.mesh.position.addScaledVector(b.vel, dt);
      b.mesh.lookAt(
        b.mesh.position.x + b.vel.x, b.mesh.position.y + b.vel.y, b.mesh.position.z + b.vel.z
      );
      b.mesh.rotateX(Math.PI / 2);
      let dead = b.life <= 0;
      if (!dead) {
        for (const e of this.enemies) {
          if (b.mesh.position.distanceToSquared(e.mesh.position) < 64) {
            e.hp -= 1;
            this.particles.burst(e.mesh.position, e.hue, 6, 30, 0.35);
            if (e.hp <= 0) this._killEnemy(e, true);
            dead = true;
            break;
          }
        }
      }
      if (dead) {
        this.scene.remove(b.mesh);
        b.mesh.geometry.dispose(); b.mesh.material.dispose();
        this.droidBullets.splice(this.droidBullets.indexOf(b), 1);
      }
    }
  }

  // ------------------------------------------------------------- player hit
  _hitPlayer() {
    const p = this.player;
    if (this.state !== 'play') return;
    if (p.invuln > 0) return;
    if (p.shieldT > 0) {
      p.shieldT = 0;
      this.flashReq = 0.5;
      this.shakeReq = 0.6;
      this.audio.explode(0.8);
      p.invuln = 1.2;
      if (this.ev.onHud) this.ev.onHud();
      return;
    }
    this.lives--;
    this.combo = 0;
    this.audio.playerDeath();
    this.flashReq = 0.8;
    this.shakeReq = 1;
    this.melt = Math.max(this.melt, 0.7);
    p.mesh.visible = false;
    this.particles.burst(p.mesh.position, 0.55, 60, 90, 1.3);
    this.shockwaves.spawn(p.mesh.position, 0.55, 70, 0.8);
    this.state = 'dying';
    this.stateT = 1.5;
    if (this.ev.onHud) this.ev.onHud();
  }

  // ------------------------------------------------------------- wave clear
  _checkWaveClear(dt) {
    if (this.state !== 'play') return;
    if (this.spawnQueue.length === 0 && this.enemies.length === 0 && this.powerups.length === 0) {
      this.state = 'transition';
      this.stateT = 1.7;
      this.pendingWebBuild = true;
      this.wave++;
      this.score += 1000 * this.wave;
      this.melt = 0.4;
      if (this.ev.onHud) this.ev.onHud();
    }
  }

  _updateEnemyMeshes(dt, time) {
    // shared per-frame visual polish could go here; kept minimal
  }

  get mult() {
    return Math.min(8, 1 + Math.floor(this.combo / 8));
  }
}