/**
 * main.js —— 游戏主入口
 * 渲染管线 / 世界装配 / 昼夜循环 / 输入与指针锁 / 挖掘放置 / HUD
 */
import * as THREE from 'three';
import { createAtlasCanvas, createAtlasTexture, createWaterTexture } from './textures.js';
import { B, BLOCKS, HOTBAR } from './blocks.js';
import { World, CHUNK, HEIGHT, WORLD_CX, WORLD_CZ, SIZE_X, SIZE_Z } from './world.js';
import { Player } from './player.js';
import { raycastVoxel } from './raycast.js';
import { Particles } from './particles.js';
import { MobileInput } from './mobile.js';

// ==================== 存档（localStorage） ====================
const LS_SEED = 'voxelcraft_seed_v1';
const LS_EDITS = 'voxelcraft_edits_v1';
const seed = parseInt(localStorage.getItem(LS_SEED) || '1337', 10);
/** 玩家改动记录："x,y,z" -> blockId（世界可复现，只需存增量） */
let edits = {};
try { edits = JSON.parse(localStorage.getItem(LS_EDITS) || '{}'); } catch { edits = {}; }
let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => localStorage.setItem(LS_EDITS, JSON.stringify(edits)), 400);
}
window.addEventListener('beforeunload', () => localStorage.setItem(LS_EDITS, JSON.stringify(edits)));

// ==================== 渲染器与场景 ====================
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 500);
scene.fog = new THREE.Fog(0x87ceeb, 50, 170);

// 光照：半球环境光 + 平行阳光（昼夜循环驱动）
const hemi = new THREE.HemisphereLight(0xc8e0ff, 0x6b5a45, 0.85);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff5e6, 1.2);
scene.add(sun);
scene.add(sun.target);

const ambient = new THREE.AmbientLight(0x404060, 0.3);
scene.add(ambient);

// 星空（夜间可见，不受雾影响）
const stars = (() => {
  const N = 700, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    // 上半球随机均匀分布
    const t = Math.random() * Math.PI * 2, u = Math.random() * 0.5 + 0.02;
    const r = 420, y = u * r, rr = Math.sqrt(r * r - y * y);
    pos[i * 3] = Math.cos(t) * rr; pos[i * 3 + 1] = y; pos[i * 3 + 2] = Math.sin(t) * rr;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ color: 0xcfd8ff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  scene.add(p);
  return p;
})();

// 云层：程序化Blob贴图的大平面，缓慢漂移
const cloudTex = (() => {
  const S = 256, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * S, y = Math.random() * S, r = 8 + Math.random() * 22;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
})();
const clouds = new THREE.Mesh(
  new THREE.PlaneGeometry(700, 700),
  new THREE.MeshBasicMaterial({ map: cloudTex, transparent: true, opacity: 0.5, depthWrite: false, fog: false })
);
clouds.rotation.x = -Math.PI / 2;
clouds.position.set(SIZE_X / 2, HEIGHT + 16, SIZE_Z / 2);
scene.add(clouds);

// ==================== 材质与世界 ====================
const atlasCanvas = createAtlasCanvas();
const atlasTex = createAtlasTexture(atlasCanvas);
const waterTex = createWaterTexture();

const matOpaque = new THREE.MeshLambertMaterial({ map: atlasTex, vertexColors: true, alphaTest: 0.5 });
const matWater = new THREE.MeshLambertMaterial({ map: waterTex, transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide });

const world = new World(seed);
world.initGraphics(scene, matOpaque, matWater);
world.onEdit = (x, y, z, id) => { edits[x + ',' + y + ',' + z] = id; scheduleSave(); };

const player = new Player(world);
const particles = new Particles(scene);

// 目标方块高亮：黑色线框 + 半透明白色罩面（深浅方块上都清晰可见）
const highlight = new THREE.Group();
const hlBox = new THREE.BoxGeometry(1.002, 1.002, 1.002);
highlight.add(new THREE.LineSegments(
  new THREE.EdgesGeometry(hlBox),
  new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.85 })
));
highlight.add(new THREE.Mesh(
  hlBox,
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14, depthWrite: false })
));
highlight.visible = false;
scene.add(highlight);

// ==================== HUD 元素 ====================
const el = (id) => document.getElementById(id);
const ui = {
  loading: el('loading'), loadFill: el('load-fill'), loadText: el('load-text'),
  menu: el('menu'), menuTip: el('menu-tip'), seedLabel: el('seed-label'),
  crosshair: el('crosshair'), hotbar: el('hotbar'), blockName: el('block-name'),
  hint: el('hint'), debug: el('debug'), water: el('water-overlay'),
};
ui.seedLabel.textContent = `种子：${seed} · 世界 ${SIZE_X}×${SIZE_Z} · 改动 ${Object.keys(edits).length} 处`;

// ---- 快捷栏构建 ----
let slot = 0;
const slotEls = [];
{
  HOTBAR.forEach((id, i) => {
    const d = document.createElement('div');
    d.className = 'slot';
    // 从图集抠出侧面贴图作为图标
    const t = BLOCKS[id].tiles[1];
    const cv = document.createElement('canvas');
    cv.width = cv.height = 32;
    cv.getContext('2d').drawImage(atlasCanvas, (t % 4) * 32, ((t / 4) | 0) * 32, 32, 32, 0, 0, 32, 32);
    const num = document.createElement('span');
    num.className = 'num'; num.textContent = i + 1;
    d.appendChild(cv); d.appendChild(num);
    d.addEventListener('click', () => selectSlot(i));
    ui.hotbar.appendChild(d);
    slotEls.push(d);
  });
}
let nameTimer = null;
function selectSlot(i) {
  slot = (i + HOTBAR.length) % HOTBAR.length;
  slotEls.forEach((s, k) => s.classList.toggle('active', k === slot));
  ui.blockName.textContent = BLOCKS[HOTBAR[slot]].name;
  ui.blockName.style.opacity = 1;
  clearTimeout(nameTimer);
  nameTimer = setTimeout(() => (ui.blockName.style.opacity = 0), 1200);
}
selectSlot(0);

// ==================== 输入状态 ====================
const keys = { f: false, b: false, l: false, r: false, jump: false, sprint: false };
let state = 'loading'; // loading -> menu -> playing ⇄ paused
let debugOn = false;

// ==================== 移动端输入 ====================
const mobile = new MobileInput((mkeys) => {
  Object.assign(keys, mkeys);
});

window.addEventListener('mobile-look', (e) => {
  if (state === 'playing') {
    player.look(e.detail.dx, e.detail.dy);
  }
});

window.addEventListener('mobile-toggle-fly', () => {
  if (state === 'playing') {
    player.fly = !player.fly;
    player.vel.y = 0;
    flashName(player.fly ? '飞行模式：开' : '飞行模式：关');
  }
});

window.addEventListener('mobile-action', (e) => {
  if (state !== 'playing') return;
  if (e.detail === 'break') doBreak();
  else if (e.detail === 'place') doPlace();
});

const KEYMAP = { KeyW: 'f', KeyS: 'b', KeyA: 'l', KeyD: 'r', Space: 'jump', ShiftLeft: 'sprint', ShiftRight: 'sprint' };
window.addEventListener('keydown', (e) => {
  if (e.code === 'F3') { e.preventDefault(); debugOn = !debugOn; ui.debug.style.display = debugOn ? 'block' : 'none'; return; }
  if (state !== 'playing') return;
  if (e.code in KEYMAP) { keys[KEYMAP[e.code]] = true; if (e.code === 'Space') e.preventDefault(); }
  else if (e.code === 'KeyF') { player.fly = !player.fly; player.vel.y = 0; flashName(player.fly ? '飞行模式：开' : '飞行模式：关'); }
  else if (/^Digit[1-9]$/.test(e.code)) selectSlot(parseInt(e.code.slice(5), 10) - 1);
});
window.addEventListener('keyup', (e) => { if (e.code in KEYMAP) keys[KEYMAP[e.code]] = false; });
window.addEventListener('wheel', (e) => { if (state === 'playing') selectSlot(slot + (e.deltaY > 0 ? 1 : -1)); }, { passive: true });
window.addEventListener('contextmenu', (e) => e.preventDefault());

function flashName(text) {
  ui.blockName.textContent = text;
  ui.blockName.style.opacity = 1;
  clearTimeout(nameTimer);
  nameTimer = setTimeout(() => (ui.blockName.style.opacity = 0), 1200);
}

// ---- 指针锁 ----
function lockPointer() { canvas.requestPointerLock(); }
ui.menu.addEventListener('click', () => { if (state === 'menu' || state === 'paused') lockPointer(); });
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (locked) {
    state = 'playing';
    ui.menu.style.display = 'none';
    ui.crosshair.style.display = 'block';
    ui.hotbar.style.display = 'flex';
    ui.hint.style.display = 'block';
  } else if (state === 'playing') {
    state = 'paused';
    Object.keys(keys).forEach((k) => (keys[k] = false));
    ui.menuTip.textContent = '已暂停 · 点击任意处继续';
    ui.menu.style.display = 'flex';
  }
});
document.addEventListener('mousemove', (e) => {
  if (state === 'playing') player.look(e.movementX, e.movementY);
});

// ---- 菜单按钮 ----
el('btn-reset').addEventListener('click', (e) => {
  e.stopPropagation();
  localStorage.removeItem(LS_EDITS);
  location.reload();
});
el('btn-new').addEventListener('click', (e) => {
  e.stopPropagation();
  localStorage.removeItem(LS_EDITS);
  localStorage.setItem(LS_SEED, String((Math.random() * 1e9) | 0));
  location.reload();
});

// ==================== 挖掘与放置 ====================
const rayDir = new THREE.Vector3();
let currentHit = null;

function doBreak() {
  if (!currentHit) return;
  const { x, y, z, id } = currentHit;
  if (id === B.BEDROCK) { flashName('基岩无法破坏'); return; }
  world.setBlock(x, y, z, B.AIR);
  particles.spawn(x + 0.5, y + 0.5, z + 0.5, BLOCKS[id].color);
}

function doPlace() {
  if (!currentHit) return;
  const tx = currentHit.x + currentHit.nx;
  const ty = currentHit.y + currentHit.ny;
  const tz = currentHit.z + currentHit.nz;
  if (ty < 0 || ty >= HEIGHT) return;
  const existing = world.getBlock(tx, ty, tz);
  if (existing !== B.AIR && existing !== B.WATER) return;
  // 不能放到玩家身体所占的格子里
  const p = player.pos, hw = player.halfW;
  const overlap =
    tx + 1 > p.x - hw && tx < p.x + hw &&
    ty + 1 > p.y && ty < p.y + player.height &&
    tz + 1 > p.z - hw && tz < p.z + hw;
  if (overlap) return;
  world.setBlock(tx, ty, tz, HOTBAR[slot]);
}

// 按住鼠标可连续挖掘/放置（创造模式节奏）
let repeatTimer = null;
window.addEventListener('mousedown', (e) => {
  if (state !== 'playing') return;
  const action = e.button === 0 ? doBreak : e.button === 2 ? doPlace : null;
  if (!action) return;
  action();
  clearInterval(repeatTimer);
  repeatTimer = setInterval(action, e.button === 0 ? 230 : 260);
});
window.addEventListener('mouseup', () => clearInterval(repeatTimer));

// ==================== 昼夜循环 ====================
const DAY_LEN = 300;           // 一昼夜 300 秒
let worldTime = DAY_LEN * 0.12; // 从清晨开始
const skyDay = new THREE.Color(0x87ceeb);
const skyNight = new THREE.Color(0x0b0e1a);
const skyDusk = new THREE.Color(0xff9a5c);
const skyCur = new THREE.Color();
const worldCenter = new THREE.Vector3(SIZE_X / 2, 0, SIZE_Z / 2);
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function updateDayNight(dt) {
  worldTime = (worldTime + dt) % DAY_LEN;
  const ang = (worldTime / DAY_LEN) * Math.PI * 2; // 太阳方位角
  const elev = Math.sin(ang);                       // -1(午夜) ~ 1(正午)
  const dayF = smooth(-0.08, 0.3, elev);            // 白天系数

  // 阳光绕世界中心旋转
  sun.position.set(worldCenter.x + Math.cos(ang) * 140, elev * 140, worldCenter.z + 40);
  sun.target.position.copy(worldCenter);
  hemi.intensity = 0.35 + 0.55 * dayF;

  if (dayF < 0.2) {
    const moonIntensity = (0.2 - dayF) * 2.5;
    sun.intensity = moonIntensity;
    sun.color.setHSL(0.65, 0.3, 0.7);
  } else {
    sun.intensity = 1.05 * dayF;
    sun.color.setHSL(0.12, 0.5, 0.5 + 0.5 * smooth(0, 0.4, elev));
  }

  // 天空 & 雾颜色：夜->昼插值，接近日出日落混入橙红
  skyCur.copy(skyNight).lerp(skyDay, dayF);
  const duskF = Math.max(0, 1 - Math.abs(elev) * 5) * (Math.cos(ang) > 0 ? 1 : 0.4);
  skyCur.lerp(skyDusk, duskF * 0.45);
  scene.background = skyCur;
  scene.fog.color.copy(skyCur);

  stars.material.opacity = Math.max(0, 0.9 - dayF * 2.2);
  stars.rotation.y += dt * 0.005;
  clouds.material.opacity = 0.12 + 0.38 * dayF;
}

// ==================== 世界生成（分帧执行，带进度条） ====================
const tick = () => new Promise((r) => setTimeout(r, 0));
async function buildWorld() {
  const chunks = WORLD_CX * WORLD_CZ;
  const total = chunks * 2 + 1;
  let done = 0;
  const progress = async (text) => {
    ui.loadFill.style.width = ((done / total) * 100).toFixed(1) + '%';
    ui.loadText.textContent = text;
    await tick();
  };

  for (let cz = 0; cz < WORLD_CZ; cz++)
    for (let cx = 0; cx < WORLD_CX; cx++) {
      world.generateChunk(cx, cz);
      if (++done % 8 === 0) await progress('正在生成地形…');
    }

  // 应用玩家历史改动
  for (const k in edits) {
    const [x, y, z] = k.split(',').map(Number);
    world.setRaw(x, y, z, edits[k]);
  }
  done++; await progress('正在恢复改动…');

  for (let cz = 0; cz < WORLD_CZ; cz++)
    for (let cx = 0; cx < WORLD_CX; cx++) {
      world.buildChunk(cx, cz);
      if (++done % 6 === 0) await progress('正在构建网格…');
    }
  await progress('完成！');
}

// ==================== 动态区块管理（无限世界） ====================
function updateChunks() {
  const toDelete = world.infinite.updatePlayerPos(player.pos.x, player.pos.z);

  for (const key of toDelete) {
    const group = world.meshes.get(key);
    if (group) {
      if (group.opaque) {
        scene.remove(group.opaque);
        group.opaque.geometry.dispose();
      }
      if (group.water) {
        scene.remove(group.water);
        group.water.geometry.dispose();
      }
      world.meshes.delete(key);
    }
    world.chunks.delete(key);
  }

  const visible = world.infinite.getVisibleChunks();
  for (const { cx, cz } of visible) {
    const key = world.key(cx, cz);
    if (!world.meshes.has(key)) {
      world.generateChunk(cx, cz);
      world.buildChunk(cx, cz);
    }
  }
}

// ==================== 调试信息 ====================
let fpsFrames = 0, fpsTime = 0, fps = 0;
const COMPASS = ['北', '西', '南', '东'];
let debugTimer = 0;
function updateDebug(dt) {
  fpsFrames++; fpsTime += dt;
  if (fpsTime >= 0.5) { fps = Math.round(fpsFrames / fpsTime); fpsFrames = 0; fpsTime = 0; }
  if (!debugOn) return;
  debugTimer += dt;
  if (debugTimer < 0.25) return;
  debugTimer = 0;
  const p = player.pos;
  const dirIdx = ((Math.round((-player.yaw * 180) / Math.PI / 90) % 4) + 4) % 4;
  ui.debug.textContent =
    `VoxelCraft 调试 (F3 关闭)\n` +
    `FPS: ${fps}\n` +
    `坐标: ${p.x.toFixed(1)} / ${p.y.toFixed(1)} / ${p.z.toFixed(1)}\n` +
    `区块: ${Math.floor(p.x / CHUNK)}, ${Math.floor(p.z / CHUNK)}\n` +
    `朝向: ${COMPASS[dirIdx]}${player.fly ? ' · 飞行中' : ''}${player.inWater ? ' · 水中' : ''}\n` +
    `目标: ${currentHit ? BLOCKS[currentHit.id].name + ` (${currentHit.x},${currentHit.y},${currentHit.z})` : '无'}\n` +
    `时间: ${((worldTime / DAY_LEN) * 24).toFixed(1)} 时 · 种子 ${seed}`;
}

// ==================== 主循环 ====================
const clock = new THREE.Clock();
let menuOrbit = 0;

function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), 0.05); // 钳制大步长，切后台回来不穿透

  if (state === 'playing') {
    player.update(dt, keys);
    player.applyCamera(camera);

    // 疾跑视野拉广
    const targetFov = player.sprinting && player.moving ? 76 : 70;
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 10);
      camera.updateProjectionMatrix();
    }

    // 动态区块管理
    updateChunks();

    // 准星射线 -> 高亮框
    player.lookDir(rayDir);
    currentHit = raycastVoxel(world, camera.position, rayDir, 8);
    if (currentHit) {
      highlight.visible = true;
      highlight.position.set(currentHit.x + 0.5, currentHit.y + 0.5, currentHit.z + 0.5);
    } else highlight.visible = false;

    ui.water.style.display = player.headInWater ? 'block' : 'none';
  } else if (state === 'menu') {
    // 主菜单：相机绕世界缓慢环绕展示
    menuOrbit += dt * 0.06;
    const r = 62;
    camera.position.set(
      worldCenter.x + Math.cos(menuOrbit) * r,
      HEIGHT - 14 + Math.sin(menuOrbit * 2.3) * 4,
      worldCenter.z + Math.sin(menuOrbit) * r
    );
    camera.lookAt(worldCenter.x, 24, worldCenter.z);
  }

  // 水面流动 & 云层漂移
  waterTex.offset.x += dt * 0.018;
  waterTex.offset.y += dt * 0.011;
  cloudTex.offset.x += dt * 0.0035;

  updateDayNight(dt);
  particles.update(dt);
  updateDebug(dt);
  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ==================== 启动 ====================
(async () => {
  await buildWorld();
  const s = world.findSpawn();
  player.pos.set(s.x, s.y, s.z);
  player.yaw = Math.PI * 0.25;
  ui.loading.style.display = 'none';

  // ?play=1：跳过指针锁直接进入游戏（无头环境测试/演示用）
  // &t=0.5：指定初始时刻（0~1 为一昼夜）
  const q = new URLSearchParams(location.search);
  if (q.has('t')) worldTime = parseFloat(q.get('t')) * DAY_LEN;
  if (q.get('play') === '1') {
    state = 'playing';
    ui.crosshair.style.display = 'block';
    ui.hotbar.style.display = 'flex';
    ui.hint.style.display = 'block';
    if (q.has('yaw')) player.yaw = parseFloat(q.get('yaw'));
    if (q.has('pitch')) player.pitch = parseFloat(q.get('pitch'));
  } else {
    ui.menu.style.display = 'flex';
    state = 'menu';
  }
  // 构建移动端快捷栏
  if (mobile.isMobile) {
    MobileInput.buildHotbar(atlasCanvas, (i) => {
      selectSlot(i);
    });
    const firstSlot = document.querySelector('#mobile-hotbar .m-slot');
    if (firstSlot) firstSlot.classList.add('active');
  }

  clock.start();
  loop();
})();
