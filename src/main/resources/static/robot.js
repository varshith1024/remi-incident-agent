// Remi, the 3D robot. Built only from simple shapes, so there is no model file to download.
// app.js controls it with setState(), setMemory(), setOrbs() and lookAt().

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const VISOR = { width: 1.86, height: 1.2, radius: 0.5 };

// One entry per mood. Angles are in radians.
// Arms: out = away from the body, fwd = towards the camera, bend = elbow, side = elbow sideways.
const REST = { out: 0.3, fwd: 0.12, bend: 0.45, side: 0 };

const MOODS = {
  idle:      { left: REST, right: REST, head: [0, 0, 0], face: {} },
  hello:     { left: REST, right: { out: 2.25, fwd: 0.3, bend: 0.2, side: 0.5 }, head: [0, 0, -0.1],
               face: { smile: 1, blush: 1, mouth: 1 } },
  listen:    { left: { out: 0.35, fwd: 0.5, bend: 1.2, side: -0.35 }, right: { out: 0.35, fwd: 0.5, bend: 1.2, side: -0.35 },
               head: [0.08, -0.5, 0.1], face: { size: 1.12, lookX: -0.6 } },
  recall:    { left: { out: 0.75, fwd: 0.5, bend: 0.9, side: 0.1 }, right: { out: 0.75, fwd: 0.5, bend: 0.9, side: 0.1 },
               head: [-0.12, 0, 0], face: { spin: 1 } },
  think:     { left: { out: 0.15, fwd: 0.75, bend: 1.5, side: -0.75 }, right: { out: 0.1, fwd: 1.05, bend: 1.95, side: -0.4 },
               head: [-0.1, 0.22, 0.13], face: { lookX: 0.5, lookY: -0.75, open: 0.86 } },
  present:   { left: { out: 0.55, fwd: 0.1, bend: 0.5, side: -0.9 }, right: { out: 1.2, fwd: 0.45, bend: 0.25, side: 0.3 },
               head: [0, 0.34, -0.07], face: { smile: 0.75, mouth: 1, lookX: 0.4, blush: 0.6 } },
  celebrate: { left: { out: 2.55, fwd: 0.1, bend: 0.1, side: 0.2 }, right: { out: 2.55, fwd: 0.1, bend: 0.1, side: 0.2 },
               head: [-0.14, 0, 0], face: { smile: 1, blush: 1, mouth: 1 } },
  sad:       { left: { out: 0.1, fwd: 0.05, bend: 0.1, side: 0 }, right: { out: 0.1, fwd: 0.05, bend: 0.1, side: 0 },
               head: [0.3, 0, 0.07], face: { sad: 1, open: 0.8, lookY: 0.5 } },
};

const FACE = { open: 1, size: 1, smile: 0, sad: 0, spin: 0, blush: 0, mouth: 0, lookX: 0, lookY: 0 };

// A value that moves to its target like a soft spring. This is what makes every movement smooth.
class Spring {
  constructor(value = 0, stiffness = 70, damping = 12) {
    Object.assign(this, { value, target: value, speed: 0, stiffness, damping });
  }
  step(dt) {
    const h = dt / 2; // two half steps: stays stable on slow laptops
    for (let i = 0; i < 2; i++) {
      this.speed += ((this.target - this.value) * this.stiffness - this.speed * this.damping) * h;
      this.value += this.speed * h;
    }
    return this.value;
  }
}

export function createRobot(container, { calm = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.environment = studioLight(renderer);
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);

  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(3, 5, 6);
  const rim = new THREE.DirectionalLight(0xd08bff, 3);
  rim.position.set(-5, 3, -4);
  scene.add(key, rim);

  const parts = buildRobot();
  const orbs = buildOrbs();
  const shadow = buildShadow();
  scene.add(parts.root, orbs.group, shadow);

  // ---------- springs ----------
  const spring = (v, k, d) => new Spring(v, k, d);
  const joints = {
    left:  mapValues(REST, (v) => spring(v)),
    right: mapValues(REST, (v) => spring(v)),
    head:  [spring(0, 60, 11), spring(0, 60, 11), spring(0, 60, 11)],
    look:  [spring(0, 45, 12), spring(0, 45, 12)],
    face:  mapValues(FACE, (v) => spring(v, 120, 18)),
    antenna: spring(0, 130, 5),
    memory: spring(1, 40, 12),
    orbit: spring(1, 30, 10),
    turn: spring(0, 40, 11),
  };

  let mood = 'idle';
  let moodStart = 0;
  let returnTo = null;
  let time = 0;
  let nextBlink = 2;
  let running = true;
  let orbAngle = 0;

  function setState(name, { forMs = 0, then = 'idle' } = {}) {
    if (!MOODS[name]) return;
    mood = name;
    moodStart = time;
    returnTo = forMs ? { at: time + forMs / 1000, name: then } : null;

    const pose = MOODS[name];
    for (const side of ['left', 'right']) {
      for (const k in REST) joints[side][k].target = pose[side][k];
    }
    joints.head.forEach((s, i) => { s.target = pose.head[i]; });
    for (const k in FACE) joints.face[k].target = pose.face[k] ?? FACE[k];
    joints.orbit.target = name === 'recall' ? 0.62 : 1;
    joints.antenna.speed += 5;
  }

  // ---------- one animation frame ----------
  function update(dt) {
    time += dt;
    const t = time - moodStart;
    if (returnTo && time >= returnTo.at) setState(returnTo.name);

    const life = calm ? 0 : 1; // "reduce motion" turns off the idle movement
    const breathe = Math.sin(time * 1.9) * life;

    // Body: floating, small hop when celebrating
    const hop = mood === 'celebrate' && life ? Math.abs(Math.sin(t * 6)) * Math.max(0, 1 - t / 2.4) : 0;
    parts.root.position.y = breathe * 0.035 + hop * 0.6;
    const squash = 1 + breathe * 0.008 - (hop > 0 && hop < 0.15 ? 0.05 : 0);
    parts.root.scale.set(2 - squash, squash, 2 - squash);
    parts.root.rotation.y = joints.turn.step(dt) + joints.look[0].value * 0.12;
    joints.turn.target = mood === 'present' ? 0.16 : mood === 'listen' ? -0.2 : 0;

    // Head follows the mood, and the mouse a little
    joints.look.forEach((s) => s.step(dt));
    const follow = ['idle', 'hello', 'present'].includes(mood) ? 1 : 0.25;
    const sway = mood === 'think' ? Math.sin(t * 1.5) * 0.06 * life : breathe * 0.012;
    parts.head.rotation.set(
      joints.head[0].step(dt) + joints.look[1].value * 0.2 * follow,
      joints.head[1].step(dt) + joints.look[0].value * 0.4 * follow,
      joints.head[2].step(dt) + sway);
    parts.head.position.y = parts.headY + breathe * 0.018;

    // Arms
    for (const side of ['left', 'right']) {
      const s = side === 'right' ? 1 : -1;
      const j = mapValues(joints[side], (x) => x.step(dt));
      const wave = mood === 'hello' && side === 'right' ? Math.sin(t * 9) * 0.32 * life : 0;
      const tap = mood === 'think' && side === 'right' ? Math.sin(t * 5) * 0.05 * life : 0;
      const hover = mood === 'recall' ? Math.sin(t * 3 + s) * 0.08 * life : 0;
      const arm = parts.arms[side];
      arm.shoulder.rotation.set(-j.fwd, 0, s * (j.out + hover + breathe * 0.02));
      arm.elbow.rotation.set(-j.bend - tap, 0, s * (j.side + wave));
    }

    // Antenna wobbles like a real spring
    joints.antenna.target = -joints.look[0].value * 0.15;
    parts.antenna.rotation.z = joints.antenna.step(dt) * 0.35;

    // Memory core and orbs
    const mem = joints.memory.step(dt);
    const beat = mood === 'recall' ? 0.6 + Math.sin(t * 8) * 0.4 : 0.85 + breathe * 0.15;
    parts.core.material.opacity = 0.12 + 0.88 * clamp01(mem) * beat;
    parts.bulb.material.emissiveIntensity = 0.25 + clamp01(mem) * (mood === 'recall' || mood === 'think' ? 2.4 + Math.sin(t * 10) : 1.6);

    orbAngle += dt * (mood === 'recall' ? 2.6 : 0.35) * (calm ? 0.3 : 1);
    orbs.update(orbAngle, joints.orbit.step(dt), clamp01(mem), dt);

    // Face
    if (time > nextBlink) {
      if (time > nextBlink + 0.13) nextBlink = time + 2 + Math.random() * 3.5;
    }
    const blinking = time > nextBlink;
    const face = mapValues(joints.face, (x) => x.step(dt));
    if (blinking && face.smile < 0.3) face.open *= 0.08; // smiling eyes don't blink
    face.lookX += joints.look[0].value * 0.7 * follow;
    face.lookY += joints.look[1].value * 0.7 * follow;
    parts.face.draw(face, time, clamp01(mem));

    shadow.material.opacity = 0.5 - hop * 0.3;
    shadow.scale.setScalar(1 - hop * 0.25);
    renderer.render(scene, camera);
  }

  // ---------- size, loop, public functions ----------
  function resize() {
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    // Move back when the space is narrow, so the hands never get cut
    const distance = Math.max(12.6, 10.2 / camera.aspect);
    camera.position.set(0, 0.55, distance);
    camera.lookAt(0, 0.02, 0);
    camera.updateProjectionMatrix();
  }
  // Resize at most once per frame, so animations around the robot stay smooth
  let resizePending = false;
  new ResizeObserver(() => {
    if (resizePending) return;
    resizePending = true;
    requestAnimationFrame(() => { resizePending = false; resize(); });
  }).observe(container);
  resize();

  let last = performance.now();
  function loop(now) {
    if (!running) return;
    // Small fixed steps keep the springs stable even if a frame is slow
    let dt = Math.min(Math.max(now - last, 0) / 1000, 0.1);
    last = now;
    while (dt > 0.034) { stepOnly(0.016); dt -= 0.016; }
    update(dt);
    frame = requestAnimationFrame(loop);
  }
  function stepOnly(dt) {
    for (const side of ['left', 'right']) for (const k in REST) joints[side][k].step(dt);
    joints.head.forEach((s) => s.step(dt));
    joints.look.forEach((s) => s.step(dt));
    for (const k in FACE) joints.face[k].step(dt);
    time += dt;
  }
  let frame = requestAnimationFrame(loop);

  // Only one loop may ever run. Cancel the frozen one before starting again,
  // or every tab switch would add another loop and slow the page down.
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    cancelAnimationFrame(frame);
    if (running) { last = performance.now(); frame = requestAnimationFrame(loop); }
  });

  return {
    setState,
    setMemory(on) { joints.memory.target = on ? 1 : 0; joints.antenna.speed += on ? 7 : -7; },
    setOrbs(count) { orbs.setCount(count); },
    lookAt(x, y) { joints.look[0].target = x; joints.look[1].target = y; },
  };
}

/* ------------------------------------------------------------------ */
/* Building the robot                                                  */
/* ------------------------------------------------------------------ */

function buildRobot() {
  const shell = new THREE.MeshPhysicalMaterial({
    color: 0x8427b8, metalness: 0.55, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.25,
  });
  const dark = new THREE.MeshPhysicalMaterial({
    color: 0x1a0d2b, metalness: 0.7, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.3,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x07030d, metalness: 0, roughness: 0.3, clearcoat: 0.35, clearcoatRoughness: 0.25, envMapIntensity: 0.22,
  });
  const mesh = (geometry, material, parent, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  const root = new THREE.Group();

  // Body
  const torso = new THREE.Group();
  torso.position.y = -0.95;
  root.add(torso);
  mesh(new RoundedBoxGeometry(1.5, 1.3, 1.15, 10, 0.5), shell, torso);
  const waist = mesh(new THREE.CylinderGeometry(0.46, 0.5, 0.2, 48), dark, torso, 0, -0.68, 0);
  waist.scale.z = 0.85;
  mesh(new THREE.CylinderGeometry(0.3, 0.4, 0.3, 48), dark, torso, 0, 0.72, 0);

  // Memory core on the chest
  const ring = mesh(new THREE.TorusGeometry(0.25, 0.05, 20, 64), dark, torso, 0, 0.06, 0.585);
  ring.scale.z = 0.8;
  const core = mesh(new THREE.CircleGeometry(0.25, 48),
    new THREE.MeshBasicMaterial({ map: coreTexture(), transparent: true, toneMapped: false }), torso, 0, 0.06, 0.59);

  // Legs and boots
  for (const s of [-1, 1]) {
    mesh(new THREE.CapsuleGeometry(0.15, 0.3, 8, 24), dark, root, s * 0.36, -1.78, 0);
    mesh(new RoundedBoxGeometry(0.6, 0.46, 0.84, 8, 0.2), shell, root, s * 0.39, -2.12, 0.1);
    mesh(new RoundedBoxGeometry(0.63, 0.13, 0.88, 6, 0.06), dark, root, s * 0.39, -2.33, 0.1);
  }

  // Head
  const headY = 0.72;
  const head = new THREE.Group();
  head.position.y = headY;
  root.add(head);
  mesh(new RoundedBoxGeometry(2.4, 1.8, 1.7, 12, 0.74), shell, head);

  const visorShape = roundedRect(VISOR.width, VISOR.height, VISOR.radius);
  mesh(new THREE.ExtrudeGeometry(visorShape, {
    depth: 0.22, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 10, curveSegments: 40,
  }), glass, head, 0, -0.02, 0.58);

  const face = createFace();
  const faceGeometry = new THREE.PlaneGeometry(VISOR.width, VISOR.height);
  mesh(faceGeometry, new THREE.MeshBasicMaterial({ map: face.texture, transparent: true, toneMapped: false }),
    head, 0, -0.02, 0.885);

  // Ears
  for (const s of [-1, 1]) {
    const ear = new THREE.Group();
    ear.position.set(s * 1.2, -0.02, 0);
    ear.rotation.z = -s * Math.PI / 2;
    head.add(ear);
    mesh(new THREE.CylinderGeometry(0.36, 0.4, 0.16, 48), dark, ear);
    const cap = mesh(new THREE.SphereGeometry(0.29, 40, 24, 0, Math.PI * 2, 0, Math.PI / 2), shell, ear, 0, 0.07, 0);
    cap.scale.y = 0.5;
  }

  // Antenna
  const antenna = new THREE.Group();
  antenna.position.set(0, 0.86, 0);
  head.add(antenna);
  mesh(new THREE.CylinderGeometry(0.12, 0.17, 0.1, 32), dark, antenna, 0, 0.04, 0);
  mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.34, 16), dark, antenna, 0, 0.24, 0);
  const bulb = mesh(new THREE.SphereGeometry(0.12, 32, 24), new THREE.MeshStandardMaterial({
    color: 0xe9d5ff, emissive: 0xb56bff, emissiveIntensity: 1.6, roughness: 0.3,
  }), antenna, 0, 0.48, 0);

  // Arms: shoulder -> elbow -> hand, so each joint can turn by itself
  const arms = {};
  for (const [name, s] of [['left', -1], ['right', 1]]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(s * 0.8, 0.3, 0);
    torso.add(shoulder);
    mesh(new THREE.SphereGeometry(0.22, 32, 24), dark, shoulder);
    mesh(new THREE.CapsuleGeometry(0.135, 0.3, 8, 24), dark, shoulder, 0, -0.28, 0);

    const elbow = new THREE.Group();
    elbow.position.y = -0.52;
    shoulder.add(elbow);
    mesh(new THREE.CapsuleGeometry(0.2, 0.24, 10, 32), shell, elbow, 0, -0.22, 0);
    mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.08, 32), dark, elbow, 0, -0.47, 0);
    mesh(new THREE.SphereGeometry(0.17, 32, 24), dark, elbow, 0, -0.58, 0);
    for (const f of [-1, 0, 1]) {
      const finger = mesh(new THREE.CapsuleGeometry(0.055, 0.1, 6, 16), dark, elbow, f * 0.1, -0.74, 0.02);
      finger.rotation.z = f * 0.22;
    }
    const thumb = mesh(new THREE.CapsuleGeometry(0.055, 0.09, 6, 16), dark, elbow, -s * 0.17, -0.6, 0.06);
    thumb.rotation.z = -s * 0.9;
    arms[name] = { shoulder, elbow };
  }

  return { root, head, headY, antenna, bulb, core, arms, face };
}

// The face is a small drawing that is repainted every frame and shown on the visor
function createFace() {
  const canvas = document.createElement('canvas');
  canvas.width = 744;
  canvas.height = 480;
  const c = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  function draw(f, time, memory) {
    const { width: W, height: H } = canvas;
    c.clearRect(0, 0, W, H);
    const color = memory > 0.5 ? '#f1e4ff' : '#a893c4';

    for (const s of [-1, 1]) {
      const x = W / 2 + s * 138 + f.lookX * 34;
      const y = H / 2 - 12 + f.lookY * 30;
      const w = 92 * f.size;
      const h = Math.max(10, 150 * f.size * f.open);

      // Normal eye
      c.save();
      c.globalAlpha = clamp01(1 - f.spin * 1.4);
      c.shadowColor = memory > 0.5 ? '#a44dff' : 'transparent';
      c.shadowBlur = 34;
      c.fillStyle = color;
      c.beginPath();
      c.roundRect(x - w / 2, y - h / 2, w, h, Math.min(w, h) / 2);
      c.fill();
      c.restore();

      // Smiling: a cheek pushes up from below. Sad: an eyelid comes down at an angle.
      c.save();
      c.globalCompositeOperation = 'destination-out';
      if (f.smile > 0.02) {
        c.beginPath();
        c.ellipse(x, y + h / 2 + 62 - f.smile * 78, w * 0.8, 78, 0, 0, Math.PI * 2);
        c.fill();
      }
      if (f.sad > 0.02) {
        c.translate(x, y - h / 2);
        c.rotate(s * 0.42);
        c.fillRect(-w * 1.2, -90, w * 2.4, 90 + f.sad * 34);
      }
      c.restore();

      // Searching memory: the eyes become turning rings
      if (f.spin > 0.02) {
        c.save();
        c.globalAlpha = clamp01(f.spin);
        c.strokeStyle = color;
        c.shadowColor = '#a44dff';
        c.shadowBlur = 30;
        c.lineWidth = 22;
        c.lineCap = 'round';
        for (const part of [0, Math.PI]) {
          c.beginPath();
          c.arc(x, y, 54, time * 5 * s + part, time * 5 * s + part + 2);
          c.stroke();
        }
        c.restore();
      }

      if (f.blush > 0.02) {
        c.save();
        c.globalAlpha = clamp01(f.blush) * 0.55;
        c.fillStyle = '#ff6fb5';
        c.beginPath();
        c.ellipse(W / 2 + s * 238, H / 2 + 92, 42, 22, 0, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
    }

    // Mouth
    c.save();
    c.strokeStyle = color;
    c.lineWidth = 13;
    c.lineCap = 'round';
    c.globalAlpha = 0.9 * clamp01(1 - f.spin);
    const mx = W / 2 + f.lookX * 30;
    const my = H / 2 + 104 + f.lookY * 16;
    const half = 24 + f.mouth * 14;
    const curve = 12 + f.mouth * 26 - f.sad * 34;
    c.beginPath();
    c.moveTo(mx - half, my);
    c.quadraticCurveTo(mx, my + curve, mx + half, my);
    c.stroke();
    c.restore();

    texture.needsUpdate = true;
  }
  return { texture, draw };
}

// Memory orbs: one glowing ball for every past incident fact the agent used
function buildOrbs() {
  const group = new THREE.Group();
  group.position.y = 0.1;
  group.rotation.set(0.2, 0, -0.12);
  const texture = glowTexture();
  const list = Array.from({ length: 9 }, (_, i) => {
    const orb = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.085, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0xf3e6ff, transparent: true, toneMapped: false }));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    glow.scale.setScalar(0.75);
    orb.add(ball, glow);
    group.add(orb);
    return { orb, ball, glow, i, show: new Spring(0, 60, 10) };
  });

  let count = 0;
  let spread = 1; // keeps the circle shape while orbs fade out
  function setCount(n) {
    count = Math.min(n, list.length);
    if (count) spread = count;
    list.forEach((o) => { o.show.target = o.i < count ? 1 : 0; });
  }
  function update(angle, radius, memory, dt) {
    for (const o of list) {
      const size = Math.max(0, o.show.step(dt)) * memory;
      const a = angle + (o.i / spread) * Math.PI * 2;
      o.orb.position.set(Math.cos(a) * 2.25 * radius, Math.sin(a * 2 + o.i) * 0.16, Math.sin(a) * 1.7 * radius);
      o.orb.scale.setScalar(Math.max(size, 0.0001));
      o.orb.visible = size > 0.01;
    }
  }
  return { group, setCount, update };
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

// Soft coloured panels around the robot. Its glossy shell reflects them.
function studioLight(renderer) {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x1b0a2e);
  const panel = (color, power, w, h, x, y, z) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    p.position.set(x, y, z);
    p.lookAt(0, 0, 0);
    room.add(p);
  };
  panel(0xffffff, 9, 5, 3, 1, 7, 3);
  panel(0xf0dcff, 5, 2, 6, 6, 1.5, 4);
  panel(0xb35cff, 5, 3, 6, -7, 1, 1);
  panel(0xff7bd0, 3, 5, 2, 0, -5, -5);
  panel(0xa14af0, 2.2, 12, 3, 0, -6, 4);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const map = pmrem.fromScene(room, 0.03).texture;
  pmrem.dispose();
  return map;
}

function roundedRect(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0);
  s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
  s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  return s;
}

function paint(size, stops) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d');
  const g = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([at, color]) => g.addColorStop(at, color));
  c.fillStyle = g;
  c.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
const coreTexture = () => paint(256, [[0, '#ffffff'], [0.35, '#e2c2ff'], [0.75, '#9b45ff'], [1, '#5a14b8']]);
const glowTexture = () => paint(128, [[0, 'rgba(214,160,255,.9)'], [0.35, 'rgba(160,80,255,.35)'], [1, 'rgba(120,40,255,0)']]);

function buildShadow() {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(5, 2.2), new THREE.MeshBasicMaterial({
    map: paint(256, [[0, 'rgba(8,0,20,.95)'], [0.5, 'rgba(8,0,20,.4)'], [1, 'rgba(8,0,20,0)']]),
    transparent: true, depthWrite: false,
  }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = -2.45;
  return m;
}

function mapValues(object, fn) {
  return Object.fromEntries(Object.entries(object).map(([k, v]) => [k, fn(v)]));
}
function clamp01(v) { return Math.min(1, Math.max(0, v)); }