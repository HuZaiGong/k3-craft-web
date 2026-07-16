/**
 * world.js —— 体素世界：地形生成 / 区块存储 / 网格化（面剔除 + 环境光遮蔽）
 *
 * 世界被划分为 16×64×16 的区块（Chunk），每个区块合并成两个 BufferGeometry：
 *   · 不透明网格（草地、石头、玻璃等，共用纹理图集材质，1 次绘制调用）
 *   · 水体网格（半透明、双面，材质独立以便滚动 UV 模拟流动）
 * 只生成"暴露在空气/透明方块旁"的面 —— 这是体素渲染最重要的优化。
 */
import * as THREE from 'three';
import { SimplexNoise, hash2 } from './noise.js';
import { B, BLOCKS, faceTile } from './blocks.js';
import { TILE_SIZE, ATLAS_SIZE } from './textures.js';

export const CHUNK = 16;          // 区块边长
export const HEIGHT = 64;         // 世界高度
export const WORLD_CX = 12;       // X 向区块数
export const WORLD_CZ = 12;       // Z 向区块数
export const SIZE_X = WORLD_CX * CHUNK; // 192
export const SIZE_Z = WORLD_CZ * CHUNK; // 192
export const SEA = 20;            // 海平面高度

// ---- 立方体 6 个面的顶点表（局部坐标 0/1，附带面内 UV） ----
// 顶点顺序配合索引 (0,1,2, 2,1,3) 保证环绕方向朝外
const FACES = [
  { dir: [-1, 0, 0], shade: 0.80, corners: [[0,1,0, 0,1],[0,0,0, 0,0],[0,1,1, 1,1],[0,0,1, 1,0]] }, // 左
  { dir: [ 1, 0, 0], shade: 0.80, corners: [[1,1,1, 0,1],[1,0,1, 0,0],[1,1,0, 1,1],[1,0,0, 1,0]] }, // 右
  { dir: [ 0,-1, 0], shade: 0.55, corners: [[1,0,1, 1,0],[0,0,1, 0,0],[1,0,0, 1,1],[0,0,0, 0,1]] }, // 底
  { dir: [ 0, 1, 0], shade: 1.00, corners: [[0,1,1, 1,1],[1,1,1, 0,1],[0,1,0, 1,0],[1,1,0, 0,0]] }, // 顶
  { dir: [ 0, 0,-1], shade: 0.70, corners: [[1,0,0, 0,0],[0,0,0, 1,0],[1,1,0, 0,1],[0,1,0, 1,1]] }, // 后
  { dir: [ 0, 0, 1], shade: 0.70, corners: [[0,0,1, 0,0],[1,0,1, 1,0],[0,1,1, 0,1],[1,1,1, 1,1]] }, // 前
];

// 环境光遮蔽（AO）亮度曲线：0=全遮挡 3=无遮挡
const AO_CURVE = [0.35, 0.55, 0.75, 1.0];
// 图集 UV 内缩 1px，防止相邻贴图渗色
const UV_INSET = 1 / ATLAS_SIZE;
const TILE_UV = TILE_SIZE / ATLAS_SIZE;

export class World {
  constructor(seed) {
    this.seed = seed;
    this.noise = new SimplexNoise(seed);
    /** 区块数据：key "cx,cz" -> Uint8Array(CHUNK*CHUNK*HEIGHT) */
    this.chunks = new Map();
    /** 区块网格：key -> {opaque: Mesh, water: Mesh} */
    this.meshes = new Map();
    this.onEdit = null; // 编辑回调（main.js 用它做存档）
  }

  key(cx, cz) { return cx + ',' + cz; }
  static localIndex(lx, y, lz) { return (y * CHUNK + lz) * CHUNK + lx; }

  /** 读取世界坐标下的方块（越界：y<0 视为基岩，水平越界视为空气） */
  getBlock(x, y, z) {
    if (y < 0) return B.BEDROCK;
    if (y >= HEIGHT) return B.AIR;
    if (x < 0 || z < 0 || x >= SIZE_X || z >= SIZE_Z) return B.AIR;
    const c = this.chunks.get((x >> 4) + ',' + (z >> 4));
    return c ? c[(y * CHUNK + (z & 15)) * CHUNK + (x & 15)] : B.AIR;
  }

  /** 直接写入（不触发重建，供生成阶段使用） */
  setRaw(x, y, z, id) {
    if (x < 0 || z < 0 || x >= SIZE_X || z >= SIZE_Z || y < 0 || y >= HEIGHT) return;
    const c = this.chunks.get((x >> 4) + ',' + (z >> 4));
    if (c) c[(y * CHUNK + (z & 15)) * CHUNK + (x & 15)] = id;
  }

  /** 玩家编辑：写入 + 重建所在区块（边界处连带重建邻块）+ 记录改动 */
  setBlock(x, y, z, id) {
    this.setRaw(x, y, z, id);
    const cx = x >> 4, cz = z >> 4;
    this.rebuildChunk(cx, cz);
    if ((x & 15) === 0) this.rebuildChunk(cx - 1, cz);
    if ((x & 15) === 15) this.rebuildChunk(cx + 1, cz);
    if ((z & 15) === 0) this.rebuildChunk(cx, cz - 1);
    if ((z & 15) === 15) this.rebuildChunk(cx, cz + 1);
    if (this.onEdit) this.onEdit(x, y, z, id);
  }

  isSolid(x, y, z) {
    const d = BLOCKS[this.getBlock(x, y, z)];
    return !!(d && d.solid);
  }
  isOpaque(x, y, z) {
    const d = BLOCKS[this.getBlock(x, y, z)];
    return !!(d && d.opaque);
  }

  // ==================== 地形生成 ====================

  /** 某列的地表高度（顶部空气层的 y 值） */
  heightAt(x, z) {
    const n = this.noise;
    let h = 23 + n.fbm(x * 0.011, z * 0.011, 4) * 12 + n.fbm(x * 0.055, z * 0.055, 2) * 2.5;
    const m = n.fbm(x * 0.004 + 100, z * 0.004 + 100, 3); // 低频山脉
    if (m > 0.25) h += (m - 0.25) * 46;
    return Math.max(3, Math.min(HEIGHT - 14, Math.floor(h)));
  }

  /** 生成一个区块的地形数据（不含树木） */
  generateChunk(cx, cz) {
    const data = new Uint8Array(CHUNK * CHUNK * HEIGHT);
    for (let lz = 0; lz < CHUNK; lz++)
      for (let lx = 0; lx < CHUNK; lx++) {
        const x = cx * CHUNK + lx, z = cz * CHUNK + lz;
        const top = this.heightAt(x, z);        // 地表以上第一格空气的 y
        const sandy = top <= SEA + 1;           // 水边/水下铺沙
        for (let y = 0; y < top; y++) {
          let id;
          if (y === 0) id = B.BEDROCK;                       // 世界底板
          else if (y === top - 1) id = sandy ? B.SAND : B.GRASS; // 表层
          else if (y >= top - 3) id = sandy ? B.SAND : B.DIRT;   // 亚表层
          else id = B.STONE;                                    // 深处岩层
          data[(y * CHUNK + lz) * CHUNK + lx] = id;
        }
        // 低于海平面的沟壑注水
        for (let y = top; y <= SEA; y++) data[(y * CHUNK + lz) * CHUNK + lx] = B.WATER;
      }
    this.chunks.set(this.key(cx, cz), data);
  }

  /** 全局树木装饰（在地形全部生成后调用，允许跨区块写入） */
  placeTrees() {
    for (let z = 2; z < SIZE_Z - 2; z++)
      for (let x = 2; x < SIZE_X - 2; x++) {
        if (hash2(x, z) > 0.012) continue;              // ~1.2% 的列长树
        const top = this.heightAt(x, z);
        if (top <= SEA + 1) continue;                    // 不长在水里/沙滩
        if (this.getBlock(x, top - 1, z) !== B.GRASS) continue;
        const trunk = 4 + Math.floor(hash2(x * 3, z * 7) * 3); // 树干高 4~6
        // 树冠：下两层 5×5，上两层 3×3，随机缺角更自然
        for (let dy = trunk - 2; dy <= trunk + 1; dy++) {
          const r = dy <= trunk - 1 ? 2 : 1;
          for (let dx = -r; dx <= r; dx++)
            for (let dz = -r; dz <= r; dz++) {
              if (dx === 0 && dz === 0 && dy < trunk) continue; // 树干位置
              if (Math.abs(dx) === r && Math.abs(dz) === r && hash2(x + dx * 9, z + dz * 9 + dy) < 0.5) continue;
              const yy = top + dy;
              if (yy < HEIGHT && this.getBlock(x + dx, yy, z + dz) === B.AIR)
                this.setRaw(x + dx, yy, z + dz, B.LEAVES);
            }
        }
        for (let dy = 0; dy < trunk; dy++) this.setRaw(x, top + dy, z, B.LOG);
      }
  }

  /** 找出生点：世界中心第一格坚实地面之上 */
  findSpawn() {
    const x = SIZE_X >> 1, z = SIZE_Z >> 1;
    for (let y = HEIGHT - 1; y > 0; y--)
      if (this.isSolid(x, y, z)) return { x: x + 0.5, y: y + 1.01, z: z + 0.5 };
    return { x: x + 0.5, y: HEIGHT - 8, z: z + 0.5 };
  }

  // ==================== 网格化 ====================

  /** 面是否应该被渲染（面剔除规则） */
  static faceVisible(id, nid) {
    if (nid === B.AIR) return true;
    const nd = BLOCKS[nid];
    if (id === B.WATER) return nid !== B.WATER && !nd.opaque; // 水-水相邻剔除
    if (nd.opaque) return false;                              // 被不透明方块挡住剔除
    return nid !== id;                                        // 玻璃-玻璃相邻剔除
  }

  /**
   * 计算某个面 4 个顶点的 AO 等级（0~3）
   * 采样与该面相邻层中、顶点两侧及对角的 3 个方块
   */
  computeAO(nx, ny, nz, face, corner) {
    const [dx, dy, dz] = face.dir;
    // 面法向轴 a，两个切向轴 u/v
    let a = 0; if (dy) a = 1; else if (dz) a = 2;
    const u = (a + 1) % 3, v = (a + 2) % 3;
    const c = [nx, ny, nz];
    // 顶点在 u/v 方向上的偏移（±1）
    const du = corner[u] === 1 ? 1 : -1;
    const dv = corner[v] === 1 ? 1 : -1;
    const s1 = [0, 0, 0], s2 = [0, 0, 0], cc = [0, 0, 0];
    s1[u] = du; s2[v] = dv; cc[u] = du; cc[v] = dv;
    const o1 = this.isOpaque(c[0] + s1[0], c[1] + s1[1], c[2] + s1[2]) ? 1 : 0;
    const o2 = this.isOpaque(c[0] + s2[0], c[1] + s2[1], c[2] + s2[2]) ? 1 : 0;
    const oc = this.isOpaque(c[0] + cc[0], c[1] + cc[1], c[2] + cc[2]) ? 1 : 0;
    // 两侧都被堵住时对角采样失效（防止内角过亮）
    return (o1 && o2) ? 0 : 3 - (o1 + o2 + oc);
  }

  /**
   * 构建一个区块的几何数据
   * @returns {{opaque: {pos,norm,uv,col,idx}, water: {...}|null}}
   */
  buildChunkGeometry(cx, cz) {
    const opq = { pos: [], norm: [], uv: [], col: [], idx: [] };
    const wat = { pos: [], norm: [], uv: [], col: [], idx: [] };
    const baseX = cx * CHUNK, baseZ = cz * CHUNK;
    const chunk = this.chunks.get(this.key(cx, cz));
    if (!chunk) return { opaque: opq, water: wat };

    for (let y = 0; y < HEIGHT; y++)
      for (let lz = 0; lz < CHUNK; lz++)
        for (let lx = 0; lx < CHUNK; lx++) {
          const id = chunk[(y * CHUNK + lz) * CHUNK + lx];
          if (id === B.AIR) continue;
          const x = baseX + lx, z = baseZ + lz;
          const isWater = id === B.WATER;
          const out = isWater ? wat : opq;

          for (const face of FACES) {
            const [dx, dy, dz] = face.dir;
            const nid = this.getBlock(x + dx, y + dy, z + dz);
            if (!World.faceVisible(id, nid)) continue; // ★ 面剔除

            // 贴图 UV（水用整张贴图 0~1；其余查图集格子）
            let u0, u1, v0, v1;
            if (isWater) { u0 = 0; u1 = 1; v0 = 0; v1 = 1; }
            else {
              const t = faceTile(id, face.dir);
              const tc = t % 4, tr = (t / 4) | 0;
              u0 = tc * TILE_UV + UV_INSET;
              u1 = (tc + 1) * TILE_UV - UV_INSET;
              v1 = 1 - tr * TILE_UV - UV_INSET;      // 贴图顶部（flipY）
              v0 = 1 - (tr + 1) * TILE_UV + UV_INSET;
            }

            // 该面位于"空气一侧"的邻居坐标（AO 采样层）
            const anx = x + dx, any = y + dy, anz = z + dz;
            const ndx = out.pos.length / 3;
            const ao = [0, 0, 0, 0];

            for (let ci = 0; ci < 4; ci++) {
              const [px, py, pz, cu, cv] = face.corners[ci];
              out.pos.push(lx + px, y + py, lz + pz);
              out.norm.push(dx, dy, dz);
              out.uv.push(cu === 1 ? u1 : u0, cv === 1 ? v1 : v0);
              if (isWater) { out.col.push(1, 1, 1); continue; }
              ao[ci] = this.computeAO(anx, any, anz, face, face.corners[ci]);
              const l = face.shade * AO_CURVE[ao[ci]];
              out.col.push(l, l, l);
            }

            // 根据 AO 亮度翻转四边形对角线，避免亮度插值出现"接缝"
            if (!isWater && ao[1] + ao[2] < ao[0] + ao[3])
              out.idx.push(ndx, ndx + 1, ndx + 3, ndx, ndx + 3, ndx + 2);
            else
              out.idx.push(ndx, ndx + 1, ndx + 2, ndx + 2, ndx + 1, ndx + 3);
          }
        }

    return { opaque: opq, water: wat };
  }

  /** 数组数据 -> BufferGeometry */
  static toGeometry(d) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(d.norm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(d.col, 3));
    g.setIndex(d.idx);
    g.computeBoundingSphere();
    return g;
  }

  /** 初始化图形资源（材质由 main.js 传入，做到数据与渲染解耦） */
  initGraphics(scene, matOpaque, matWater) {
    this.scene = scene;
    this.matOpaque = matOpaque;
    this.matWater = matWater;
  }

  /** 首次构建某个区块的网格并加入场景 */
  buildChunk(cx, cz) {
    const { opaque, water } = this.buildChunkGeometry(cx, cz);
    const group = {};
    if (opaque.idx.length) {
      const m = new THREE.Mesh(World.toGeometry(opaque), this.matOpaque);
      m.position.set(cx * CHUNK, 0, cz * CHUNK);
      m.matrixAutoUpdate = false; m.updateMatrix();
      this.scene.add(m); group.opaque = m;
    }
    if (water.idx.length) {
      const m = new THREE.Mesh(World.toGeometry(water), this.matWater);
      m.position.set(cx * CHUNK, 0, cz * CHUNK);
      m.matrixAutoUpdate = false; m.updateMatrix();
      m.renderOrder = 1; // 水在不透明物之后渲染
      this.scene.add(m); group.water = m;
    }
    this.meshes.set(this.key(cx, cz), group);
  }

  /** 编辑后重建（复用 Mesh 对象只换 Geometry，避免场景图抖动） */
  rebuildChunk(cx, cz) {
    if (cx < 0 || cz < 0 || cx >= WORLD_CX || cz >= WORLD_CZ) return;
    const k = this.key(cx, cz);
    const old = this.meshes.get(k);
    if (!old) return; // 尚未构建（生成阶段）
    const { opaque, water } = this.buildChunkGeometry(cx, cz);
    if (old.opaque) {
      old.opaque.geometry.dispose();
      old.opaque.geometry = World.toGeometry(opaque);
      old.opaque.visible = opaque.idx.length > 0;
    }
    if (old.water) {
      old.water.geometry.dispose();
      old.water.geometry = World.toGeometry(water);
      old.water.visible = water.idx.length > 0;
    }
  }
}
