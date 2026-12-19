// effects.js — psychedelic post-processing stack + background + particles.
import * as THREE from 'three';

const QUAD_VERT = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export function makeGlowTexture(size = 128) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------- starfield
export class Starfield {
  constructor(scene, glowTex) {
    const N = 1600;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const r = 320 + Math.random() * 520;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = r * Math.sin(ph) * Math.sin(th);
      pos[i * 3 + 2] = r * Math.cos(ph) - 150;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.mat = new THREE.PointsMaterial({
      size: 5, map: glowTex, transparent: true, opacity: 0.75,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
      color: 0x9db4ff, sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.renderOrder = 0;
    scene.add(this.points);
  }
  update(dt, pulse) {
    this.points.rotation.z += dt * 0.006;
    this.points.rotation.x = Math.sin(this.points.rotation.z * 0.7) * 0.05;
    this.mat.size = 5 + pulse * 3;
  }
}

// ------------------------------------------------------------------- nebula
export class Nebula {
  constructor(scene) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPulse: { value: 0 } },
      vertexShader: QUAD_VERT.replace('uv', 'uv'),
      fragmentShader: `
        precision mediump float;
        varying vec2 vUv;
        uniform float uTime; uniform float uPulse;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float noise(vec2 p){
          vec2 i = floor(p), f = fract(p);
          f = f*f*(3.0-2.0*f);
          return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                     mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
        }
        float fbm(vec2 p){
          float v = 0.0, a = 0.5;
          for(int i=0;i<4;i++){ v += a*noise(p); p *= 2.1; a *= 0.5; }
          return v;
        }
        void main(){
          vec2 p = vUv * 4.0;
          float t = uTime * 0.03;
          float n = fbm(p + vec2(t, -t*0.7)) * fbm(p*1.7 - vec2(t*0.5, t));
          vec3 col = mix(vec3(0.045,0.0,0.10), vec3(0.0,0.05,0.14), n);
          col += vec3(0.16,0.0,0.14) * pow(n, 3.0) * (1.0 + uPulse * 0.8);
          float vig = smoothstep(1.25, 0.2, length(vUv - 0.5) * 1.6);
          gl_FragColor = vec4(col * vig * (0.55 + uPulse * 0.3), 1.0);
        }`,
      depthWrite: false, depthTest: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1000), this.mat);
    mesh.position.z = -420;
    mesh.renderOrder = -10;
    scene.add(mesh);
  }
  update(time, pulse) {
    this.mat.uniforms.uTime.value = time;
    this.mat.uniforms.uPulse.value = pulse;
  }
}

// ---------------------------------------------------------------- particles
export class Particles {
  constructor(scene, glowTex, max = 900) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.baseCol = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.cursor = 0;
    for (let k = 0; k < max; k++) this.pos[k * 3 + 2] = -99999;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.PointsMaterial({
      size: 7, map: glowTex, vertexColors: true, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.renderOrder = 6;
    this.points.frustumCulled = false;
    scene.add(this.points);
    this._c = new THREE.Color();
  }

  burst(p, hue, count, speed, life = 0.9) {
    for (let i = 0; i < count; i++) {
      const k = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      const s = speed * (0.35 + Math.random() * 0.85);
      this.pos[k * 3] = p.x; this.pos[k * 3 + 1] = p.y; this.pos[k * 3 + 2] = p.z;
      this.vel[k * 3] = s * Math.sin(ph) * Math.cos(th);
      this.vel[k * 3 + 1] = s * Math.sin(ph) * Math.sin(th);
      this.vel[k * 3 + 2] = s * Math.cos(ph) * 0.6;
      this._c.setHSL(((hue % 1) + 1) % 1, 1, 0.6 + Math.random() * 0.3);
      const o = k * 3;
      this.baseCol[o] = this._c.r; this.baseCol[o + 1] = this._c.g; this.baseCol[o + 2] = this._c.b;
      this.life[k] = this.maxLife[k] = life * (0.5 + Math.random() * 0.8);
    }
  }

  update(dt) {
    const drag = Math.pow(0.94, dt * 60);
    for (let k = 0; k < this.max; k++) {
      if (this.life[k] <= 0) continue;
      this.life[k] -= dt;
      const o = k * 3;
      if (this.life[k] <= 0) {
        this.pos[o + 2] = -99999;
        this.col[o] = this.col[o + 1] = this.col[o + 2] = 0;
        continue;
      }
      this.pos[o] += this.vel[o] * dt;
      this.pos[o + 1] += this.vel[o + 1] * dt;
      this.pos[o + 2] += this.vel[o + 2] * dt;
      this.vel[o] *= drag; this.vel[o + 1] *= drag; this.vel[o + 2] *= drag;
      const f = this.life[k] / this.maxLife[k];
      const bright = f < 0.4 ? f / 0.4 : 1;
      this.col[o] = this.baseCol[o] * bright;
      this.col[o + 1] = this.baseCol[o + 1] * bright;
      this.col[o + 2] = this.baseCol[o + 2] * bright;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

// --------------------------------------------------------------- shockwaves
export class Shockwaves {
  constructor(scene, count = 8) {
    this.items = [];
    const geo = new THREE.RingGeometry(0.86, 1, 48);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 7;
      scene.add(mesh);
      this.items.push({ mesh, t: 0, dur: 1, maxR: 50, active: false });
    }
  }
  spawn(p, hue, maxR = 60, dur = 0.7) {
    const it = this.items.find((i) => !i.active) || this.items[0];
    it.active = true; it.t = 0; it.dur = dur; it.maxR = maxR;
    it.mesh.visible = true;
    it.mesh.position.copy(p);
    it.mesh.material.color.setHSL(((hue % 1) + 1) % 1, 1, 0.65);
    it.mesh.scale.setScalar(0.1);
  }
  update(dt) {
    for (const it of this.items) {
      if (!it.active) continue;
      it.t += dt;
      const f = it.t / it.dur;
      if (f >= 1) { it.active = false; it.mesh.visible = false; continue; }
      const e = 1 - Math.pow(1 - f, 3);
      it.mesh.scale.setScalar(0.1 + e * it.maxR);
      it.mesh.material.opacity = (1 - f) * 0.9;
      it.mesh.rotation.z += dt * 0.6;
    }
  }
}

// ------------------------------------------------------------------ PostFX
export class PostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    const rtOpts = {
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat, type: THREE.HalfFloatType,
      depthBuffer: false,
    };
    this.rtScene = new THREE.WebGLRenderTarget(2, 2, { ...rtOpts, depthBuffer: true });
    this.rtBloomA = new THREE.WebGLRenderTarget(2, 2, rtOpts);
    this.rtBloomB = new THREE.WebGLRenderTarget(2, 2, rtOpts);
    this.rtFbA = new THREE.WebGLRenderTarget(2, 2, rtOpts);
    this.rtFbB = new THREE.WebGLRenderTarget(2, 2, rtOpts);

    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quadScene.add(this.quad);

    this.blurMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2() } },
      vertexShader: QUAD_VERT,
      fragmentShader: `
        precision mediump float;
        varying vec2 vUv;
        uniform sampler2D tDiffuse;
        uniform vec2 uDir;
        void main() {
          vec4 sum = texture2D(tDiffuse, vUv) * 0.227027;
          vec2 o1 = uDir * 1.3846, o2 = uDir * 3.2308;
          sum += (texture2D(tDiffuse, vUv + o1) + texture2D(tDiffuse, vUv - o1)) * 0.3162162;
          sum += (texture2D(tDiffuse, vUv + o2) + texture2D(tDiffuse, vUv - o2)) * 0.0702703;
          gl_FragColor = sum;
        }`,
      depthWrite: false, depthTest: false,
    });

    this.fbMat = new THREE.ShaderMaterial({
      uniforms: {
        tSrc: { value: null }, tPrev: { value: null },
        uDecay: { value: 0.86 }, uZoom: { value: 1.004 }, uRot: { value: 0.0016 },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: `
        precision mediump float;
        varying vec2 vUv;
        uniform sampler2D tSrc; uniform sampler2D tPrev;
        uniform float uDecay; uniform float uZoom; uniform float uRot;
        void main() {
          vec2 c = vUv - 0.5;
          float cs = cos(uRot), sn = sin(uRot);
          vec2 uvR = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) * uZoom + 0.5;
          vec4 prev = texture2D(tPrev, uvR);
          vec4 src = max(texture2D(tSrc, vUv) - 0.10, vec4(0.0));
          gl_FragColor = min(src + prev * uDecay, vec4(1.8));
        }`,
      depthWrite: false, depthTest: false,
    });

    this.compMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null }, tFb: { value: null }, tBloom: { value: null },
        uTime: { value: 0 }, uAberr: { value: 0.0035 }, uHue: { value: 0 },
        uFlash: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
        uTrail: { value: 0.55 }, uScan: { value: 0.10 },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: `
        precision mediump float;
        varying vec2 vUv;
        uniform sampler2D tScene; uniform sampler2D tFb; uniform sampler2D tBloom;
        uniform float uTime; uniform float uAberr; uniform float uHue;
        uniform float uFlash; uniform vec2 uRes; uniform float uTrail; uniform float uScan;
        vec3 hueShift(vec3 color, float a) {
          const vec3 k = vec3(0.57735);
          float c = cos(a), s = sin(a);
          return color * c + cross(k, color) * s + k * dot(k, color) * (1.0 - c);
        }
        void main() {
          vec2 uv = vUv;
          // subtle barrel distortion
          vec2 cc = uv - 0.5;
          float r2 = dot(cc, cc);
          uv = 0.5 + cc * (1.0 + 0.10 * r2);
          // chromatic aberration, stronger at edges
          vec2 dir = cc * (uAberr * (0.6 + r2 * 3.0));
          vec3 col;
          col.r = texture2D(tScene, uv + dir).r;
          col.g = texture2D(tScene, uv).g;
          col.b = texture2D(tScene, uv - dir).b;
          vec3 fb = texture2D(tFb, uv).rgb;
          vec3 bl = texture2D(tBloom, uv).rgb;
          col += bl * 0.7;
          col += fb * uTrail;
          col = hueShift(col, uHue);
          // soft-clip accumulated light
          col = vec3(1.0) - exp(-col * 1.35);
          // scanlines + aperture grille feel
          float sl = 1.0 - uScan * (0.5 + 0.5 * sin(uv.y * uRes.y * 3.14159));
          col *= sl;
          // vignette
          col *= smoothstep(1.35, 0.35, length(cc) * 1.7);
          col += uFlash;
          gl_FragColor = vec4(col, 1.0);
        }`,
      depthWrite: false, depthTest: false,
    });
  }

  resize(w, h, pr) {
    const W = Math.max(2, Math.floor(w * pr)), H = Math.max(2, Math.floor(h * pr));
    this.rtScene.setSize(W, H);
    this.rtBloomA.setSize(W >> 2, H >> 2);
    this.rtBloomB.setSize(W >> 2, H >> 2);
    this.rtFbA.setSize(W >> 1, H >> 1);
    this.rtFbB.setSize(W >> 1, H >> 1);
    this.compMat.uniforms.uRes.value.set(W, H);
  }

  _blit(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  render(time, dt, opts = {}) {
    const {
      pulse = 0, melt = 0, flash = 0, hue = 0,
      aberr = 0.0035, trail = 0.55, bloomBoost = 0,
    } = opts;

    // 1. scene -> rtScene
    this.renderer.setRenderTarget(this.rtScene);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);

    // 2. bloom: two blur iterations at quarter res
    const bw = this.rtBloomA.width, bh = this.rtBloomA.height;
    this.blurMat.uniforms.tDiffuse.value = this.rtScene.texture;
    this.blurMat.uniforms.uDir.value.set(1.6 / bw, 0);
    this._blit(this.blurMat, this.rtBloomA);
    this.blurMat.uniforms.tDiffuse.value = this.rtBloomA.texture;
    this.blurMat.uniforms.uDir.value.set(0, 1.6 / bh);
    this._blit(this.blurMat, this.rtBloomB);
    this.blurMat.uniforms.tDiffuse.value = this.rtBloomB.texture;
    this.blurMat.uniforms.uDir.value.set(3.4 / bw, 0);
    this._blit(this.blurMat, this.rtBloomA);
    this.blurMat.uniforms.tDiffuse.value = this.rtBloomA.texture;
    this.blurMat.uniforms.uDir.value.set(0, 3.4 / bh);
    this._blit(this.blurMat, this.rtBloomB);

    // 3. feedback trail (half-res ping-pong), smeared harder while melting
    this.fbMat.uniforms.tSrc.value = this.rtScene.texture;
    this.fbMat.uniforms.tPrev.value = this.rtFbA.texture;
    this.fbMat.uniforms.uDecay.value = Math.min(0.93, 0.86 + melt * 0.06);
    this.fbMat.uniforms.uZoom.value = 1.004 + melt * 0.02;
    this.fbMat.uniforms.uRot.value = 0.0016 + melt * 0.02;
    this._blit(this.fbMat, this.rtFbB);
    const tmp = this.rtFbA; this.rtFbA = this.rtFbB; this.rtFbB = tmp;

    // 4. composite to screen
    const u = this.compMat.uniforms;
    u.tScene.value = this.rtScene.texture;
    u.tFb.value = this.rtFbA.texture;
    u.tBloom.value = this.rtBloomB.texture;
    u.uTime.value = time;
    u.uAberr.value = aberr + pulse * 0.002 + melt * 0.004;
    u.uHue.value = hue;
    u.uFlash.value = flash;
    u.uTrail.value = trail;
    this.quad.material = this.compMat;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCam);
  }
}