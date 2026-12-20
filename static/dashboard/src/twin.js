// 3D digital twin of the core. Units are chip blocks on a die; every bug is a cube standing
// on the unit that runs its instruction. Click a unit to filter, click a cube to inspect it.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// id: [centre x, centre z, width, depth]
const LAYOUT = {
  fetch: [-4.8, 0, 1.7, 1.6], decode: [-2.5, 0, 1.7, 1.6],
  alu: [0.3, -2.5, 2.3, 1.5], muldiv: [0.3, 0, 2.3, 1.5], branch: [0.3, 2.5, 2.3, 1.5],
  lsu: [3.5, -1.3, 2.1, 1.6], csr: [3.5, 1.5, 2.1, 1.6], regfile: [6.1, 0, 1.7, 3.2],
};
const LINKS = [['fetch', 'decode'], ['decode', 'alu'], ['decode', 'muldiv'], ['decode', 'branch'], ['decode', 'lsu'], ['decode', 'csr'],
  ['alu', 'regfile'], ['muldiv', 'regfile'], ['lsu', 'regfile'], ['branch', 'regfile'], ['csr', 'regfile']];
const STATE = { regressed: 0xc9372c, open: 0xf5a623, fixed: 0x22a06b };
const TINT = { none: 0xdce6f4, regressed: 0xf7d9d5, open: 0xfcebcb, fixed: 0xd3efe2 };
const BASE_H = 0.35;
const CUBE = 0.56;
const GAP = 0.07;
const MAX_CUBES = 12;
const HOME = { pos: new THREE.Vector3(6.2, 7.4, 9.4), target: new THREE.Vector3(0.6, 0, 0) };
const reduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeBack = (t) => { const c = 1.9; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };

function label(lines, color) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 144;
  const g = c.getContext('2d');
  g.textAlign = 'center';
  const stroke = 'rgba(226,234,246,.96)';
  g.lineWidth = 9; g.strokeStyle = stroke;
  g.font = '700 42px -apple-system, Segoe UI, Roboto, Arial, sans-serif';
  g.fillStyle = '#172b4d';
  g.strokeText(lines[0], 256, 56); g.fillText(lines[0], 256, 56);
  if (lines[1]) {
    g.font = '600 30px -apple-system, Segoe UI, Roboto, Arial, sans-serif';
    g.fillStyle = color || '#44546f';
    g.strokeText(lines[1], 256, 108); g.fillText(lines[1], 256, 108);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  s.scale.set(3.4, 0.96, 1);
  s.renderOrder = 10;
  return s;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.35, 'rgba(255,255,255,.45)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// Rows of tiny standard cells, so a unit reads as silicon and not a plain box.
function cellTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#f5f8fd'; g.fillRect(0, 0, 256, 256);
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let y = 0; y < 256; y += 8) {
    let x = 0;
    while (x < 256) {
      const w = 6 + Math.floor(rnd() * 22);
      g.fillStyle = rnd() < 0.5 ? '#e4ebf6' : '#d4deee';
      g.fillRect(x + 1, y + 1, w - 2, 6);
      x += w;
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function createTwin({ onSelectUnit, onSelectBug, onHover }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const el = renderer.domElement;
  el.className = 'twin-canvas';

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  camera.position.copy(HOME.pos);
  const controls = new OrbitControls(camera, el);
  controls.target.copy(HOME.target);
  controls.enableZoom = false;
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.minPolarAngle = 0.45;
  controls.maxPolarAngle = 1.3;
  controls.autoRotate = !reduce();
  controls.autoRotateSpeed = 0.45;

  scene.add(new THREE.HemisphereLight(0xffffff, 0xbccbe3, 1.5));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-6, 12, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 8, bottom: -8, near: 1, far: 30 });
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0004;
  sun.shadow.intensity = 0.6;
  scene.add(sun);

  // Package: substrate, die, bond pads.
  const substrate = new THREE.Mesh(new RoundedBoxGeometry(16.2, 0.34, 10.2, 3, 0.1), new THREE.MeshPhysicalMaterial({ color: 0x8fa5c6, roughness: 0.6, clearcoat: 0.3 }));
  substrate.position.set(0.6, -0.62, 0);
  substrate.receiveShadow = true;
  scene.add(substrate);
  const die = new THREE.Mesh(new RoundedBoxGeometry(14.6, 0.5, 8.6, 3, 0.08), new THREE.MeshPhysicalMaterial({ color: 0xe6edf8, roughness: 0.5, clearcoat: 0.4, clearcoatRoughness: 0.35 }));
  die.position.set(0.6, -0.27, 0);
  die.receiveShadow = true;
  scene.add(die);
  const grid = new THREE.GridHelper(14.4, 24, 0xc3d0e4, 0xd6e0ef);
  grid.scale.z = 8.4 / 14.4;
  grid.position.set(0.6, 0.004, 0);
  scene.add(grid);
  const padGeo = new RoundedBoxGeometry(0.24, 0.04, 0.15, 2, 0.015);
  const padMat = new THREE.MeshStandardMaterial({ color: 0xd8b25a, metalness: 0.85, roughness: 0.32 });
  const padSpots = [];
  for (let x = -6.4; x <= 7.6; x += 0.46) { padSpots.push([x, 4.62, 0]); padSpots.push([x, -4.62, 0]); }
  for (let z = -3.9; z <= 3.9; z += 0.46) { padSpots.push([-6.95, z, Math.PI / 2]); padSpots.push([8.15, z, Math.PI / 2]); }
  const pads = new THREE.InstancedMesh(padGeo, padMat, padSpots.length);
  const m4 = new THREE.Matrix4();
  padSpots.forEach(([x, z, r], i) => { m4.makeRotationY(r).setPosition(x, -0.43, z); pads.setMatrixAt(i, m4); });
  scene.add(pads);

  // Data-flow links with glow dots.
  const glowTex = glowTexture();
  const links = [];
  const curveFor = (a, b) => {
    const [ax, az, aw] = LAYOUT[a]; const [bx, bz, bw] = LAYOUT[b];
    const p0 = new THREE.Vector3(ax + aw / 2, 0.14, az);
    const p1 = new THREE.Vector3(bx - bw / 2, 0.14, bz);
    const mid = new THREE.Vector3((p0.x + p1.x) / 2, 0.14, (p0.z + p1.z) / 2);
    return new THREE.QuadraticBezierCurve3(p0, mid, p1);
  };
  for (const [a, b] of LINKS) {
    const curve = curveFor(a, b);
    const mat = new THREE.MeshStandardMaterial({ color: 0x9db4d6, roughness: 0.5, transparent: true, emissive: 0x1d7afc, emissiveIntensity: 0 });
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.04, 8), mat);
    scene.add(tube);
    const dots = [];
    for (let k = 0; k < 2; k += 1) {
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 14), new THREE.MeshBasicMaterial({ color: 0x1d7afc }));
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x4c9aff, transparent: true, opacity: 0.55, depthWrite: false }));
      glow.scale.setScalar(0.55);
      scene.add(d, glow);
      dots.push({ mesh: d, glow, offset: k / 2 + (links.length % 5) * 0.07 });
    }
    links.push({ a, b, curve, mat, dots });
  }

  // Trace pulse: a bright packet that rides the whole fetch -> unit -> register file path of the selected bug.
  const pulse = { path: null, color: 0xc9372c, parts: [] };
  for (let i = 0; i < 6; i += 1) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.13 - i * 0.012, 16, 16), new THREE.MeshBasicMaterial({ color: 0xc9372c, transparent: true, opacity: 1 - i * 0.15 }));
    const g = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xc9372c, transparent: true, opacity: 0.6 - i * 0.08, depthWrite: false }));
    g.scale.setScalar(0.9);
    m.visible = false; g.visible = false;
    scene.add(m, g);
    pulse.parts.push({ m, g });
  }

  // Units.
  const units = {};
  const hit = [];
  const cellTex = cellTexture();
  for (const [id, [x, z, w, d]] of Object.entries(LAYOUT)) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    const mat = new THREE.MeshPhysicalMaterial({ color: TINT.none, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.4 });
    const base = new THREE.Mesh(new RoundedBoxGeometry(w, BASE_H, d, 3, 0.06), mat);
    base.position.y = BASE_H / 2;
    base.castShadow = true; base.receiveShadow = true;
    base.userData.unit = id;
    group.add(base);
    const tex = cellTex.clone();
    tex.needsUpdate = true;
    tex.repeat.set((w - 0.3) * 1.2, (d - 0.3) * 1.2);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.3, d - 0.3), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, transparent: true, opacity: 0.9 }));
    plate.rotation.x = -Math.PI / 2;
    plate.position.y = BASE_H + 0.004;
    group.add(plate);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, BASE_H, d)), new THREE.LineBasicMaterial({ color: 0x8ea4c4, transparent: true, opacity: 0.7 }));
    edges.position.y = BASE_H / 2;
    group.add(edges);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.56, 64), new THREE.MeshBasicMaterial({ color: 0xc9372c, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    group.add(ring);
    const cubes = new THREE.Group();
    group.add(cubes);
    scene.add(group);
    units[id] = { group, mat, base, ring, cubes, tag: null, w, d, stat: null, lift: 0 };
    hit.push(base);
  }

  const cubeGeo = new RoundedBoxGeometry(CUBE, CUBE * 0.86, CUBE, 3, 0.07);
  const seen = new Set();
  let selectedUnit = null;
  let selectedBug = null;
  let hoverObj = null;
  let callout = null;
  let selRing = null;

  function setData(stats) {
    const now = performance.now() / 1000;
    for (const s of stats) {
      const u = units[s.id];
      if (!u) continue;
      u.stat = s;
      u.mat.color.setHex(TINT[s.worst]);
      while (u.cubes.children.length) {
        const c = u.cubes.children.pop();
        c.material.dispose();
      }
      s.bugs.slice(0, MAX_CUBES).forEach((b, i) => {
        const col = Math.floor(i / 6); const row = i % 6;
        const m = new THREE.Mesh(cubeGeo, new THREE.MeshPhysicalMaterial({
          color: STATE[b.state], roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.12,
          emissive: STATE[b.state], emissiveIntensity: b.state === 'regressed' ? 0.22 : 0.08, transparent: true,
        }));
        const x = s.total > 6 ? (col === 0 ? -1 : 1) * (CUBE + 0.12) / 2 : 0;
        const y = BASE_H + CUBE * 0.43 + row * (CUBE * 0.86 + GAP);
        const key = `${s.id}:${b.sig}:${b.state}`;
        m.userData = { unit: s.id, sig: b.sig, bug: b, home: new THREE.Vector3(x, y, 0), t0: seen.has(key) || reduce() ? -10 : now + i * 0.09, op: 1, sc: 1 };
        seen.add(key);
        m.position.set(x, y, 0);
        m.castShadow = true;
        u.cubes.add(m);
      });
      if (u.tag) { u.group.remove(u.tag); u.tag.material.map.dispose(); u.tag.material.dispose(); }
      const sub = s.total ? { text: `${s.total} bug${s.total > 1 ? 's' : ''}`, color: s.worst === 'fixed' ? '#1b7f55' : s.worst === 'open' ? '#a86a00' : '#c9372c' } : null;
      u.tag = label([s.label, sub?.text], sub?.color);
      u.tag.position.set(0, BASE_H + 0.6 + Math.min(s.total, 6) * (CUBE * 0.86 + GAP), 0);
      u.group.add(u.tag);
    }
    refreshSelection();
  }

  // Camera: eased fly-to, released as soon as the user grabs the scene.
  let goal = null;
  let viewShift = 0;
  let viewGoal = 0;
  function fly(pos, target) { goal = { pos, target }; controls.autoRotate = false; }
  function cubeOf(sig) {
    for (const u of Object.values(units)) for (const c of u.cubes.children) if (c.userData.sig === sig) return c;
    return null;
  }

  function pathFor(unitId) {
    const chain = [['fetch', 'decode'], ['decode', unitId], [unitId, 'regfile']].filter(([a, b]) => a !== b && links.some((l) => l.a === a && l.b === b));
    return chain.map(([a, b]) => links.find((l) => l.a === a && l.b === b));
  }

  function refreshSelection() {
    const cube = selectedBug ? cubeOf(selectedBug.sig) : null;
    if (callout) { callout.parent?.remove(callout); callout.material.map.dispose(); callout.material.dispose(); callout = null; }
    if (selRing) { selRing.parent?.remove(selRing); selRing.geometry.dispose(); selRing.material.dispose(); selRing = null; }
    pulse.path = null;
    for (const p of pulse.parts) { p.m.visible = false; p.g.visible = false; }
    if (!cube) return;
    const unit = units[cube.userData.unit];
    const col = STATE[cube.userData.bug.state];
    pulse.color = col;
    for (const p of pulse.parts) { p.m.material.color.setHex(col); p.g.material.color.setHex(col); }
    const chain = pathFor(cube.userData.unit);
    if (chain.length) {
      const cp = new THREE.CurvePath();
      chain.forEach((l) => cp.add(l.curve));
      pulse.path = { cp, chain, color: col };
    }
    callout = label(selectedBug.callout || [cube.userData.bug.key || 'Bug', ''], '#c9372c');
    callout.position.set(0, cube.position.y + 0.95, 0);
    callout.scale.set(3.6, 1.0, 1);
    unit.group.add(callout);
    selRing = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.46, 48), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    selRing.rotation.x = -Math.PI / 2;
    selRing.position.set(cube.position.x, BASE_H + 0.01, 0);
    unit.group.add(selRing);
  }

  function selectBug(sig, calloutLines) {
    if (!sig) {
      selectedBug = null; refreshSelection();
      if (!selectedUnit) { fly(HOME.pos.clone(), HOME.target.clone()); viewGoal = 0; }
      return;
    }
    const cube = cubeOf(sig);
    selectedBug = { sig, callout: calloutLines };
    refreshSelection();
    if (cube) {
      const u = units[cube.userData.unit].group.position;
      const t = new THREE.Vector3(u.x, 0.6, u.z);
      fly(t.clone().add(new THREE.Vector3(5.4, 5.4, 7.6)), t);
    }
  }

  function setSelectedUnit(id) {
    selectedUnit = id;
    if (id && !selectedBug) {
      const g = units[id].group.position;
      const t = new THREE.Vector3(g.x, 0.3, g.z);
      fly(t.clone().add(new THREE.Vector3(5.4, 6, 7.6)), t);
    } else if (!id && !selectedBug) fly(HOME.pos.clone(), HOME.target.clone());
  }
  function setInset(px) { viewGoal = px; }

  const ray = new THREE.Raycaster();
  const pt = new THREE.Vector2();
  function pick(e) {
    const r = el.getBoundingClientRect();
    pt.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(pt, camera);
    const all = [...hit, ...Object.values(units).flatMap((u) => u.cubes.children)];
    return ray.intersectObjects(all, false)[0]?.object || null;
  }
  let down = null;
  el.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; goal = null; controls.autoRotate = false; });
  el.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) { down = null; return; }
    down = null;
    const o = pick(e);
    if (o?.userData.sig) onSelectBug(o.userData.sig, o.userData.bug);
    else if (o?.userData.unit) onSelectUnit(o.userData.unit === selectedUnit ? null : o.userData.unit);
    else { onSelectBug(null); onSelectUnit(null); }
  });
  el.addEventListener('pointermove', (e) => {
    const o = pick(e);
    hoverObj = o;
    el.classList.toggle('pick', Boolean(o));
    onHover(o ? { stat: units[o.userData.unit].stat, bug: o.userData.bug || null } : null, e);
  });
  const clearHover = () => { hoverObj = null; onHover(null); };
  el.addEventListener('pointerleave', clearHover);
  window.addEventListener('scroll', clearHover, true);

  function resize() {
    const w = el.parentElement?.clientWidth || 800;
    const h = el.parentElement?.clientHeight || 440;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    el.dataset.w = w; el.dataset.h = h;
  }

  const clock = new THREE.Clock();
  const tmp = new THREE.Vector3();
  let alive = true;
  function frame() {
    if (!alive) return;
    requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    const now = performance.now() / 1000;
    const calm = reduce();

    if (goal) {
      const k = 1 - Math.exp(-dt * 3.2);
      camera.position.lerp(goal.pos, k);
      controls.target.lerp(goal.target, k);
      if (camera.position.distanceTo(goal.pos) < 0.02) goal = null;
    }
    if (Math.abs(viewGoal - viewShift) > 0.5 || viewShift !== viewGoal) {
      viewShift += (viewGoal - viewShift) * (1 - Math.exp(-dt * 5));
      if (Math.abs(viewGoal - viewShift) < 0.5) viewShift = viewGoal;
      const w = Number(el.dataset.w) || 800; const h = Number(el.dataset.h) || 440;
      if (viewShift) camera.setViewOffset(w, h, viewShift, 0, w, h); else camera.clearViewOffset();
    }

    // Ambient flow along every link; selected path glows.
    const onPath = new Set((pulse.path?.chain || []));
    for (const l of links) {
      const active = onPath.has(l);
      l.mat.opacity += ((pulse.path && !active ? 0.35 : 1) - l.mat.opacity) * Math.min(1, dt * 6);
      l.mat.emissiveIntensity += ((active ? 0.9 : 0) - l.mat.emissiveIntensity) * Math.min(1, dt * 6);
      if (active) l.mat.emissive.setHex(pulse.color);
      l.dots.forEach((d) => {
        const u = calm ? d.offset : (t * 0.2 + d.offset) % 1;
        const p = l.curve.getPoint(u);
        d.mesh.position.copy(p); d.glow.position.copy(p);
        d.mesh.visible = d.glow.visible = !(pulse.path && !active);
      });
    }
    if (pulse.path && !calm) {
      const u = (t * 0.16) % 1;
      pulse.parts.forEach((p, i) => {
        const uu = ((u - i * 0.018) % 1 + 1) % 1;
        pulse.path.cp.getPoint(uu, tmp);
        p.m.position.copy(tmp); p.g.position.copy(tmp);
        p.m.visible = p.g.visible = true;
      });
    } else if (pulse.path) {
      pulse.path.cp.getPoint(0.5, tmp);
      pulse.parts[0].m.position.copy(tmp); pulse.parts[0].g.position.copy(tmp);
      pulse.parts[0].m.visible = pulse.parts[0].g.visible = true;
    }

    for (const [id, u] of Object.entries(units)) {
      const regressed = u.stat?.counts?.regressed > 0;
      const k = (t * 0.8) % 1;
      u.ring.material.opacity = regressed && !calm ? 0.5 * (1 - k) : regressed ? 0.3 : 0;
      const sz = Math.max(u.w, u.d) * (1.05 + (regressed && !calm ? k * 0.35 : 0));
      u.ring.scale.set(sz, sz, 1);
      const dim = selectedBug && cubeOf(selectedBug.sig)?.userData.unit !== id;
      const target = id === selectedUnit ? 0.16 : (hoverObj?.userData.unit === id && !hoverObj.userData.sig) ? 0.08 : 0;
      u.lift += (target - u.lift) * (1 - Math.exp(-dt * 9));
      u.group.position.y = u.lift;
      for (const c of u.cubes.children) {
        const ud = c.userData;
        const age = Math.max(0, now - ud.t0);
        const drop = ud.t0 < 0 ? 1 : Math.min(1, age / 0.7);
        const e = easeBack(drop);
        const isSel = selectedBug?.sig === ud.sig;
        const wantOp = dim || (selectedBug && !isSel && cubeOf(selectedBug.sig)) ? 0.35 : 1;
        const wantSc = (isSel ? 1.18 : hoverObj === c ? 1.1 : 1) * (0.55 + 0.45 * easeOut(drop));
        ud.op += (wantOp - ud.op) * Math.min(1, dt * 8);
        ud.sc += (wantSc - ud.sc) * Math.min(1, dt * 12);
        c.material.opacity = ud.op * (drop > 0 ? 1 : 0);
        c.scale.setScalar(ud.sc);
        c.position.y = ud.home.y + (1 - e) * 1.6 + (isSel && !calm ? Math.sin(t * 3) * 0.04 : 0);
        c.visible = ud.t0 < 0 || now >= ud.t0;
      }
    }
    if (selRing) { const s = 1 + 0.12 * Math.sin(t * 3); selRing.scale.set(s, s, 1); }
    controls.update();
    renderer.render(scene, camera);
  }
  resize();
  frame();

  return {
    el, setData, selectBug, setSelectedUnit, setInset, resize,
    destroy() { alive = false; window.removeEventListener('scroll', clearHover, true); renderer.dispose(); },
  };
}
