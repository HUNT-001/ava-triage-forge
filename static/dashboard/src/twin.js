// The 3D digital twin: a floorplan of the core's functional units. Each bug is a cube
// standing on the unit that runs its instruction, coloured by state, so the scene is a
// 3D bar chart of where the bugs sit. Drag to rotate, click a unit to filter the list.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

// id: [centre x, centre z, width, depth]
const LAYOUT = {
  fetch: [-4.8, 0, 1.7, 1.6], decode: [-2.5, 0, 1.7, 1.6],
  alu: [0.3, -2.5, 2.3, 1.5], muldiv: [0.3, 0, 2.3, 1.5], branch: [0.3, 2.5, 2.3, 1.5],
  lsu: [3.5, -1.3, 2.1, 1.6], csr: [3.5, 1.5, 2.1, 1.6], regfile: [6.1, 0, 1.7, 3.2],
};
const LINKS = [['fetch', 'decode'], ['decode', 'alu'], ['decode', 'muldiv'], ['decode', 'branch'], ['decode', 'lsu'], ['decode', 'csr'],
  ['alu', 'regfile'], ['muldiv', 'regfile'], ['lsu', 'regfile']];
const STATE = { regressed: 0xc9372c, open: 0xf5a623, fixed: 0x22a06b };
const TINT = { none: 0xdce6f4, regressed: 0xf7dcd9, open: 0xfcecd0, fixed: 0xd6f0e4 };
const BASE_H = 0.35;
const CUBE = 0.56;
const MAX_CUBES = 12;
const reduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function label(text, sub) {
  const c = document.createElement('canvas');
  c.width = 384; c.height = 112;
  const g = c.getContext('2d');
  g.textAlign = 'center';
  g.font = '700 38px -apple-system, Segoe UI, Roboto, Arial, sans-serif';
  g.lineWidth = 8; g.strokeStyle = 'rgba(233,239,248,.95)'; g.fillStyle = '#172b4d';
  g.strokeText(text, 192, 48); g.fillText(text, 192, 48);
  if (sub) {
    g.font = '600 28px -apple-system, Segoe UI, Roboto, Arial, sans-serif';
    g.fillStyle = sub.color;
    g.strokeText(sub.text, 192, 92); g.fillText(sub.text, 192, 92);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  s.scale.set(3.3, 0.96, 1);
  s.renderOrder = 10;
  return s;
}

export function createTwin({ onSelect, onHover }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const el = renderer.domElement;
  el.className = 'twin-canvas';

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(6.2, 7.4, 9.4);
  const controls = new OrbitControls(camera, el);
  controls.target.set(0.6, 0, 0);
  controls.enableZoom = false;
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.minPolarAngle = 0.5;
  controls.maxPolarAngle = 1.25;
  controls.autoRotate = !reduce();
  controls.autoRotateSpeed = 0.55;

  scene.add(new THREE.HemisphereLight(0xffffff, 0xbccbe3, 2.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.7);
  sun.position.set(-6, 12, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 8, bottom: -8, near: 1, far: 30 });
  sun.shadow.radius = 5;
  sun.shadow.intensity = 0.55;
  scene.add(sun);

  // The die: a light slab with a slightly darker edge, and a faint grid on top.
  const die = new THREE.Mesh(new THREE.BoxGeometry(14.6, 0.5, 8.6), new THREE.MeshStandardMaterial({ color: 0xe6edf8, roughness: 0.85 }));
  die.position.set(0.6, -0.27, 0);
  die.receiveShadow = true;
  scene.add(die);
  const dieFrame = new THREE.Mesh(new THREE.BoxGeometry(15.0, 0.3, 9.0), new THREE.MeshStandardMaterial({ color: 0x9fb2cf, roughness: 0.9 }));
  dieFrame.position.set(0.6, -0.6, 0);
  scene.add(dieFrame);
  const grid = new THREE.GridHelper(14.4, 24, 0xc7d3e6, 0xdbe4f1);
  grid.scale.z = 8.4 / 14.4;
  grid.position.set(0.6, 0.005, 0);
  scene.add(grid);

  // Data-flow links with a few moving dots.
  const dots = [];
  const curveFor = (a, b) => {
    const [ax, az, aw] = LAYOUT[a]; const [bx, bz, bw] = LAYOUT[b];
    const p0 = new THREE.Vector3(ax + aw / 2, 0.14, az);
    const p1 = new THREE.Vector3(bx - bw / 2, 0.14, bz);
    const mid = new THREE.Vector3((p0.x + p1.x) / 2, 0.14, (p0.z + p1.z) / 2);
    return new THREE.QuadraticBezierCurve3(p0, mid, p1);
  };
  for (const [a, b] of LINKS) {
    const curve = curveFor(a, b);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.035, 6), new THREE.MeshStandardMaterial({ color: 0x9db4d6, roughness: 0.6 }));
    scene.add(tube);
    for (let k = 0; k < 2; k += 1) {
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 12), new THREE.MeshBasicMaterial({ color: 0x1d7afc }));
      scene.add(d);
      dots.push({ mesh: d, curve, offset: k / 2 + Math.random() * 0.1 });
    }
  }

  // Units.
  const units = {};
  const hit = [];
  for (const [id, [x, z, w, d]] of Object.entries(LAYOUT)) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    const mat = new THREE.MeshStandardMaterial({ color: TINT.none, roughness: 0.7 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, BASE_H, d), mat);
    base.position.y = BASE_H / 2;
    base.castShadow = true; base.receiveShadow = true;
    base.userData.unit = id;
    group.add(base);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(base.geometry), new THREE.LineBasicMaterial({ color: 0x8ea4c4 }));
    edges.position.copy(base.position);
    group.add(edges);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.56, 48), new THREE.MeshBasicMaterial({ color: 0xc9372c, transparent: true, opacity: 0, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    ring.scale.set(Math.max(w, d) * 1.05, Math.max(w, d) * 1.05, 1);
    group.add(ring);
    const cubes = new THREE.Group();
    group.add(cubes);
    scene.add(group);
    units[id] = { group, mat, base, ring, cubes, tag: null, w, d, stat: null, label: id };
    hit.push(base);
  }

  let selected = null;
  let hover = null;
  const cubeGeo = new THREE.BoxGeometry(CUBE, CUBE * 0.86, CUBE);

  function setData(stats) {
    for (const s of stats) {
      const u = units[s.id];
      if (!u) continue;
      u.stat = s; u.label = s.label;
      u.mat.color.setHex(TINT[s.worst]);
      u.ring.material.opacity = 0;
      while (u.cubes.children.length) {
        const c = u.cubes.children.pop();
        c.material.dispose();
      }
      s.bugs.slice(0, MAX_CUBES).forEach((b, i) => {
        const col = Math.floor(i / 6); const row = i % 6;
        const m = new THREE.Mesh(cubeGeo, new THREE.MeshStandardMaterial({
          color: STATE[b.state], roughness: 0.45, emissive: STATE[b.state], emissiveIntensity: b.state === 'regressed' ? 0.28 : 0.1,
        }));
        const x = s.total > 6 ? (col === 0 ? -1 : 1) * (CUBE + 0.12) / 2 : 0;
        m.position.set(x, BASE_H + CUBE * 0.43 + row * (CUBE * 0.86 + 0.07), 0);
        m.castShadow = true;
        m.userData.unit = s.id;
        u.cubes.add(m);
      });
      if (u.tag) { u.group.remove(u.tag); u.tag.material.map.dispose(); u.tag.material.dispose(); }
      const sub = s.total ? { text: `${s.total} bug${s.total > 1 ? 's' : ''}`, color: s.worst === 'fixed' ? '#1b7f55' : s.worst === 'open' ? '#a86a00' : '#c9372c' } : null;
      u.tag = label(s.label, sub);
      const rows = Math.min(s.total, 6);
      u.tag.position.set(0, BASE_H + 0.55 + rows * (CUBE * 0.86 + 0.07), 0);
      u.group.add(u.tag);
    }
  }

  function setSelected(id) { selected = id; }

  const ray = new THREE.Raycaster();
  const pt = new THREE.Vector2();
  function pick(e) {
    const r = el.getBoundingClientRect();
    pt.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(pt, camera);
    const all = [...hit, ...Object.values(units).flatMap((u) => u.cubes.children)];
    const h = ray.intersectObjects(all, false)[0];
    return h ? h.object.userData.unit : null;
  }
  let down = null;
  el.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  el.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) { down = null; return; }
    down = null;
    const id = pick(e);
    onSelect(id === selected ? null : id);
  });
  el.addEventListener('pointermove', (e) => {
    const id = pick(e);
    hover = id;
    el.classList.toggle('pick', Boolean(id));
    onHover(id ? units[id].stat : null, e);
  });
  const clearHover = () => { hover = null; onHover(null); };
  el.addEventListener('pointerleave', clearHover);
  window.addEventListener('scroll', clearHover, true);
  el.addEventListener('pointerdown', () => { controls.autoRotate = false; });

  function resize() {
    const w = el.parentElement?.clientWidth || 800;
    const h = el.parentElement?.clientHeight || 440;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  const clock = new THREE.Clock();
  let alive = true;
  function frame() {
    if (!alive) return;
    requestAnimationFrame(frame);
    const t = clock.getElapsedTime();
    if (!reduce()) {
      for (const d of dots) d.mesh.position.copy(d.curve.getPoint((t * 0.22 + d.offset) % 1));
    }
    for (const [id, u] of Object.entries(units)) {
      const regressed = u.stat?.counts?.regressed > 0;
      const k = (t * 0.9) % 1;
      u.ring.material.opacity = regressed && !reduce() ? 0.55 * (1 - k) : regressed ? 0.35 : 0;
      u.ring.material.color.setHex(0xc9372c);
      const s = Math.max(u.w, u.d) * (1.05 + (regressed && !reduce() ? k * 0.35 : 0));
      u.ring.scale.set(s, s, 1);
      const lift = id === selected ? 0.18 : id === hover ? 0.1 : 0;
      u.group.position.y += (lift - u.group.position.y) * 0.2;
    }
    controls.update();
    renderer.render(scene, camera);
  }
  resize();
  frame();

  return {
    el, setData, setSelected, resize,
    destroy() { alive = false; window.removeEventListener('scroll', clearHover, true); renderer.dispose(); },
  };
}
