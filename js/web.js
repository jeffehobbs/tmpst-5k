// web.js — the procedural "web" (tube playfield) of Tempest 2000.
// A wireframe cone-tube built from lane spokes and ring arcs, rendered with a
// hue-cycling additive shader. Level types change geometry & motion rules.
import * as THREE from 'three';

export const WEB_TYPES = ['grid', 'plax', 'gloop', 'flip', 'grav'];

export const PALETTES = [
  { name: 'HYPERDRIVE', hue: 0.52, spread: 0.30, cycle: 0.045 },
  { name: 'ACID BLOOM', hue: 0.30, spread: 0.34, cycle: 0.060 },
  { name: 'MAGMA RAVE', hue: 0.03, spread: 0.16, cycle: 0.080 },
  { name: 'ULTRAVIOLET', hue: 0.74, spread: 0.26, cycle: 0.050 },
  { name: 'TOXIC SUN', hue: 0.14, spread: 0.38, cycle: 0.070 },
  { name: 'DEEP SPACE', hue: 0.62, spread: 0.20, cycle: 0.035 },
];

const HSL_VERT = `
attribute float aHue;
attribute float aGlow;
uniform float uSize;
varying float vHue;
varying float vGlow;
void main() {
  vHue = aHue;
  vGlow = aGlow;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = uSize * aGlow * (240.0 / max(1.0, -mv.z));
  gl_Position = projectionMatrix * mv;
}`;

const HSL_FRAG = `
precision mediump float;
uniform float uHueShift;
uniform float uPulse;
uniform float uBright;
uniform float uRound;
varying float vHue;
varying float vGlow;
vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}
void main() {
  float alpha = 1.0;
  if (uRound > 0.5) {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    alpha = smoothstep(0.5, 0.05, d);
  }
  vec3 col = hsv2rgb(vec3(fract(vHue + uHueShift), 0.9, 1.0));
  float a = vGlow * uBright * (0.72 + 0.55 * uPulse) * alpha;
  gl_FragColor = vec4(col * a, a);
}`;

function makeHSLMaterial(round) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uHueShift: { value: 0 },
      uPulse: { value: 0 },
      uBright: { value: 1 },
      uSize: { value: round ? 5.0 : 0 },
      uRound: { value: round ? 1 : 0 },
    },
    vertexShader: HSL_VERT,
    fragmentShader: HSL_FRAG,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
}

export class Web {
  constructor(scene, cfg = {}) {
    this.scene = scene;
    this.lanes = cfg.lanes ?? 24;
    this.rings = cfg.rings ?? 5;
    this.type = cfg.type ?? 'grid';
    this.palette = PALETTES[cfg.paletteIndex ?? 0];
    this.radius = cfg.radius ?? 100;
    this.innerR = this.radius * 0.17;
    this.depth = cfg.depth ?? 0.55;
    this.time = 0;
    // small random offset for variety, but keep the palette's named identity
    this.hueShift = Math.random() * 0.12;

    // Holes for 'plax' webs: set of "lane,ring" keys that are void.
    this.holes = new Set();
    if (this.type === 'plax') this._punchHoles();

    this._buildEdges();
    this._buildGeometry();

    this.group = new THREE.Group();
    this.group.renderOrder = 2;
    this.lineMat = makeHSLMaterial(false);
    this.pointMat = makeHSLMaterial(true);
    this.lineMat.uniforms.uBright.value = 1.6;
    this.lines = new THREE.LineSegments(this.lineGeo, this.lineMat);
    this.nodes = new THREE.Points(this.nodeGeo, this.pointMat);
    this.lines.renderOrder = 2;
    this.nodes.renderOrder = 3;
    this.group.add(this.lines, this.nodes);
    scene.add(this.group);
  }

  _punchHoles() {
    const holeCount = 2 + Math.floor(Math.random() * 3);
    for (let h = 0; h < holeCount; h++) {
      const hl = Math.floor(Math.random() * this.lanes);
      const hr = 1 + Math.floor(Math.random() * Math.max(1, this.rings - 2));
      for (let dl = -1; dl <= 1; dl++) {
        for (let dr = 0; dr <= 1; dr++) {
          this.holes.add(`${(hl + dl + this.lanes) % this.lanes},${hr + dr}`);
        }
      }
    }
  }

  _isHole(lane, ring) {
    return this.holes.has(`${((lane % this.lanes) + this.lanes) % this.lanes},${ring}`);
  }

  ringRadius(ringF) {
    const t = ringF / (this.rings - 1);
    return this.innerR + (this.radius - this.innerR) * t;
  }

  ringZ(ringF) {
    return (this.ringRadius(ringF) - this.radius) * this.depth;
  }

  // Angular twist for gloop webs — lanes snake around the tube.
  _twist(ringF) {
    if (this.type !== 'gloop') return 0;
    const t = ringF / (this.rings - 1);
    return Math.sin(ringF * 1.9 + this.time * 0.7) * 0.55 * t
         + Math.sin(ringF * 0.8 - this.time * 0.4) * 0.35 * t;
  }

  // Breathing for grav webs.
  _breathe(ringF) {
    if (this.type !== 'grav') return 1;
    return 1 + 0.045 * Math.sin(this.time * 2.4 + ringF * 1.4);
  }

  // Canonical position of a (lane, ringF) point — used by geometry AND gameplay
  // so bullets/enemies ride exactly the rendered wires.
  nodePos(laneF, ringF, out = new THREE.Vector3()) {
    const r = this.ringRadius(ringF) * this._breathe(ringF);
    const a = (laneF / this.lanes) * Math.PI * 2 + this._twist(ringF);
    out.set(Math.cos(a) * r, Math.sin(a) * r, this.ringZ(ringF));
    return out;
  }

  angleToLaneF(theta) {
    return (((theta / (Math.PI * 2)) * this.lanes) % this.lanes + this.lanes) % this.lanes;
  }

  laneAngle(laneF) {
    return (laneF / this.lanes) * Math.PI * 2 + this._twist(0);
  }

  // Shortest signed-ish distance between two lane positions, in lane units.
  laneDist(a, b) {
    let d = Math.abs(a - b) % this.lanes;
    return Math.min(d, this.lanes - d);
  }

  _buildEdges() {
    const { lanes, rings } = this;
    this.edges = []; // each: [laneA, ringFA, laneB, ringFB, glow]
    const SUB = 2;  // arc subdivisions per lane gap
    for (let j = 0; j < rings; j++) {
      const isRim = j === rings - 1;
      for (let i = 0; i < lanes; i++) {
        if (this._isHole(i, j)) continue;
        for (let s = 0; s < SUB; s++) {
          const l0 = i + s / SUB, l1 = i + (s + 1) / SUB;
          if (s === SUB - 1 && this._isHole((i + 1) % lanes, j)) continue;
          this.edges.push([l0, j, l1, j, isRim ? 2.3 : 1.15]);
        }
      }
    }
    const SPOKE_SUB = 3;
    for (let i = 0; i < lanes; i++) {
      for (let j = 0; j < rings - 1; j++) {
        if (this._isHole(i, j) || this._isHole(i, j + 1)) continue;
        for (let s = 0; s < SPOKE_SUB; s++) {
          const r0 = j + s / SPOKE_SUB, r1 = j + (s + 1) / SPOKE_SUB;
          this.edges.push([i, r0, i, r1, 0.7]);
        }
      }
    }
    // Center gate ring (the spawn portal).
    for (let i = 0; i < lanes; i++) {
      this.edges.push([i, -0.55, i + 1, -0.55, 1.9]);
    }
  }

  _buildGeometry() {
    const n = this.edges.length;
    this.linePos = new Float32Array(n * 6);
    const hue = new Float32Array(n * 2);
    const glow = new Float32Array(n * 2);
    this.edgeMeta = [];
    for (let e = 0; e < n; e++) {
      const [la, ra, lb, rb, g] = this.edges[e];
      const h = this.palette.hue
        + (ra / this.rings) * 0.06
        + ((la / this.lanes) * this.palette.spread)
        + (Math.random() - 0.5) * 0.03;
      hue[e * 2] = h; hue[e * 2 + 1] = h + 0.015;
      glow[e * 2] = g; glow[e * 2 + 1] = g;
      this.edgeMeta.push([la, ra, lb, rb]);
    }
    this.lineGeo = new THREE.BufferGeometry();
    this.lineGeo.setAttribute('position', new THREE.BufferAttribute(this.linePos, 3).setUsage(THREE.DynamicDrawUsage));
    this.lineGeo.setAttribute('aHue', new THREE.BufferAttribute(hue, 1));
    this.lineGeo.setAttribute('aGlow', new THREE.BufferAttribute(glow, 1));

    // Node dots at every integer (lane, ring) intersection that exists.
    const nodePts = [];
    for (let j = 0; j < this.rings; j++) {
      for (let i = 0; i < this.lanes; i++) {
        if (this._isHole(i, j)) continue;
        nodePts.push([i, j, j === this.rings - 1 ? 2.0 : 1.25]);
      }
    }
    this.nodePts = nodePts;
    const np = new Float32Array(nodePts.length * 3);
    const nh = new Float32Array(nodePts.length);
    const ng = new Float32Array(nodePts.length);
    nodePts.forEach(([l, r, g], k) => {
      nh[k] = this.palette.hue + (r / this.rings) * 0.08;
      ng[k] = g;
    });
    this.nodeGeo = new THREE.BufferGeometry();
    this.nodeGeo.setAttribute('position', new THREE.BufferAttribute(np, 3).setUsage(THREE.DynamicDrawUsage));
    this.nodeGeo.setAttribute('aHue', new THREE.BufferAttribute(nh, 1));
    this.nodeGeo.setAttribute('aGlow', new THREE.BufferAttribute(ng, 1));
  }

  update(time, dt, pulse = 0) {
    this.time = time;
    this.hueShift += this.palette.cycle * dt * (1 + pulse * 1.6);
    if (this.type === 'flip') this.hueShift += dt * 0.12;

    const pos = this.linePos;
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let e = 0; e < this.edgeMeta.length; e++) {
      const [la, ra, lb, rb] = this.edgeMeta[e];
      this.nodePos(la, ra, a);
      this.nodePos(lb, rb, b);
      const o = e * 6;
      pos[o] = a.x; pos[o + 1] = a.y; pos[o + 2] = a.z;
      pos[o + 3] = b.x; pos[o + 4] = b.y; pos[o + 5] = b.z;
    }
    this.lineGeo.attributes.position.needsUpdate = true;

    const np = this.nodeGeo.attributes.position.array;
    const v = new THREE.Vector3();
    this.nodePts.forEach(([l, r], k) => {
      this.nodePos(l, r, v);
      np[k * 3] = v.x; np[k * 3 + 1] = v.y; np[k * 3 + 2] = v.z;
    });
    this.nodeGeo.attributes.position.needsUpdate = true;

    this.lineMat.uniforms.uHueShift.value = this.hueShift;
    this.pointMat.uniforms.uHueShift.value = this.hueShift;
    this.lineMat.uniforms.uPulse.value = pulse;
    this.pointMat.uniforms.uPulse.value = pulse;
  }

  dispose() {
    this.scene.remove(this.group);
    this.lineGeo.dispose();
    this.nodeGeo.dispose();
    this.lineMat.dispose();
    this.pointMat.dispose();
  }
}