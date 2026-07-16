import { SimplexNoise, hash2 } from './noise.js';
import { B } from './blocks.js';
import { CHUNK, HEIGHT, SEA } from './world.js';

const RENDER_DIST = 6;
const CHUNK_CACHE = new Map();

export class InfiniteWorld {
  constructor(seed) {
    this.seed = seed;
    this.noise = new SimplexNoise(seed);
    this.playerChunk = { x: 0, z: 0 };
  }

  getChunkCoord(worldX, worldZ) {
    return {
      cx: Math.floor(worldX / CHUNK),
      cz: Math.floor(worldZ / CHUNK)
    };
  }

  generateChunk(cx, cz) {
    const key = `${cx},${cz}`;
    if (CHUNK_CACHE.has(key)) return CHUNK_CACHE.get(key);

    const data = new Uint8Array(CHUNK * CHUNK * HEIGHT);

    for (let lz = 0; lz < CHUNK; lz++)
      for (let lx = 0; lx < CHUNK; lx++) {
        const x = cx * CHUNK + lx;
        const z = cz * CHUNK + lz;
        const top = this.heightAt(x, z);
        const sandy = top <= SEA + 1;

        for (let y = 0; y < top; y++) {
          let id;
          if (y === 0) id = B.BEDROCK;
          else if (y === top - 1) id = sandy ? B.SAND : B.GRASS;
          else if (y >= top - 3) id = sandy ? B.SAND : B.DIRT;
          else id = B.STONE;
          data[(y * CHUNK + lz) * CHUNK + lx] = id;
        }

        for (let y = top; y <= SEA; y++) {
          data[(y * CHUNK + lz) * CHUNK + lx] = B.WATER;
        }
      }

    this.placeTreesInChunk(cx, cz, data);

    CHUNK_CACHE.set(key, data);
    return data;
  }

  heightAt(x, z) {
    const n = this.noise;
    let h = 23 + n.fbm(x * 0.011, z * 0.011, 4) * 12 + n.fbm(x * 0.055, z * 0.055, 2) * 2.5;
    const m = n.fbm(x * 0.004 + 100, z * 0.004 + 100, 3);
    if (m > 0.25) h += (m - 0.25) * 46;
    return Math.max(3, Math.min(HEIGHT - 14, Math.floor(h)));
  }

  placeTreesInChunk(cx, cz, data) {
    for (let z = 0; z < CHUNK; z++)
      for (let x = 0; x < CHUNK; x++) {
        const wx = cx * CHUNK + x;
        const wz = cz * CHUNK + z;
        if (hash2(wx, wz) > 0.012) continue;

        const top = this.heightAt(wx, wz);
        if (top <= SEA + 1) continue;

        const groundId = data[((top - 1) * CHUNK + z) * CHUNK + x];
        if (groundId !== B.GRASS) continue;

        const trunk = 4 + Math.floor(hash2(wx * 3, wz * 7) * 3);

        for (let dy = trunk - 2; dy <= trunk + 1; dy++) {
          const r = dy <= trunk - 1 ? 2 : 1;
          for (let dx = -r; dx <= r; dx++)
            for (let dz = -r; dz <= r; dz++) {
              if (dx === 0 && dz === 0 && dy < trunk) continue;
              if (Math.abs(dx) === r && Math.abs(dz) === r && hash2(wx + dx * 9, wz + dz * 9 + dy) < 0.5) continue;
              const yy = top + dy;
              if (yy >= HEIGHT) continue;
              const idx = (yy * CHUNK + z + dz) * CHUNK + x + dx;
              if (z + dz >= 0 && z + dz < CHUNK && x + dx >= 0 && x + dx < CHUNK) {
                if (data[idx] === B.AIR) data[idx] = B.LEAVES;
              }
            }
        }

        for (let dy = 0; dy < trunk; dy++) {
          const idx = ((top + dy) * CHUNK + z) * CHUNK + x;
          if (top + dy < HEIGHT) data[idx] = B.LOG;
        }
      }
  }

  getBlock(x, y, z) {
    if (y < 0) return B.BEDROCK;
    if (y >= HEIGHT) return B.AIR;

    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    const lx = ((x % CHUNK) + CHUNK) % CHUNK;
    const lz = ((z % CHUNK) + CHUNK) % CHUNK;

    const chunk = this.generateChunk(cx, cz);
    return chunk[(y * CHUNK + lz) * CHUNK + lx];
  }

  updatePlayerPos(px, pz) {
    const newCx = Math.floor(px / CHUNK);
    const newCz = Math.floor(pz / CHUNK);

    if (newCx === this.playerChunk.x && newCz === this.playerChunk.z) return [];

    this.playerChunk.x = newCx;
    this.playerChunk.z = newCz;

    const toDelete = [];
    for (const key of CHUNK_CACHE.keys()) {
      const [ccx, ccz] = key.split(',').map(Number);
      const dist = Math.max(Math.abs(ccx - newCx), Math.abs(ccz - newCz));
      if (dist > RENDER_DIST + 2) {
        toDelete.push(key);
      }
    }

    return toDelete;
  }

  getVisibleChunks() {
    const cx = this.playerChunk.x;
    const cz = this.playerChunk.z;
    const chunks = [];

    for (let dz = -RENDER_DIST; dz <= RENDER_DIST; dz++)
      for (let dx = -RENDER_DIST; dx <= RENDER_DIST; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dz));
        if (dist > RENDER_DIST) continue;
        chunks.push({ cx: cx + dx, cz: cz + dz, dist });
      }

    chunks.sort((a, b) => a.dist - b.dist);
    return chunks;
  }
}
