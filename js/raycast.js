/**
 * raycast.js —— 体素光线步进（Amanatides & Woo DDA 算法）
 * 沿视线逐格穿越体素网格，返回第一个"可交互"方块及其入射面法线，
 * 用于：挖掘定位 / 放置定位 / 目标高亮框。
 */
import { BLOCKS } from './blocks.js';

/**
 * @param {World} world
 * @param {THREE.Vector3} origin 射线起点（眼睛）
 * @param {THREE.Vector3} dir 单位方向向量
 * @param {number} maxDist 最大触及距离（米）
 * @returns {{x,y,z,nx,ny,nz,id}|null} 命中信息；未命中返回 null
 */
export function raycastVoxel(world, origin, dir, maxDist = 8) {
  let x = Math.floor(origin.x), y = Math.floor(origin.y), z = Math.floor(origin.z);

  const stepX = dir.x > 0 ? 1 : -1;
  const stepY = dir.y > 0 ? 1 : -1;
  const stepZ = dir.z > 0 ? 1 : -1;

  // 沿各轴穿越一格所需的参数距离
  const tDeltaX = dir.x !== 0 ? Math.abs(1 / dir.x) : Infinity;
  const tDeltaY = dir.y !== 0 ? Math.abs(1 / dir.y) : Infinity;
  const tDeltaZ = dir.z !== 0 ? Math.abs(1 / dir.z) : Infinity;

  // 从起点到各轴第一个网格面的参数距离
  let tMaxX = dir.x !== 0 ? ((dir.x > 0 ? x + 1 - origin.x : origin.x - x) * tDeltaX) : Infinity;
  let tMaxY = dir.y !== 0 ? ((dir.y > 0 ? y + 1 - origin.y : origin.y - y) * tDeltaY) : Infinity;
  let tMaxZ = dir.z !== 0 ? ((dir.z > 0 ? z + 1 - origin.z : origin.z - z) * tDeltaZ) : Infinity;

  let nx = 0, ny = 0, nz = 0, t = 0;

  for (let i = 0; i < 256; i++) {
    // 检查当前格
    const id = world.getBlock(x, y, z);
    const d = BLOCKS[id];
    if (d && d.target) return { x, y, z, nx, ny, nz, id };

    // 走向最近的下一个网格面
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      x += stepX; t = tMaxX; tMaxX += tDeltaX;
      nx = -stepX; ny = 0; nz = 0;
    } else if (tMaxY < tMaxZ) {
      y += stepY; t = tMaxY; tMaxY += tDeltaY;
      nx = 0; ny = -stepY; nz = 0;
    } else {
      z += stepZ; t = tMaxZ; tMaxZ += tDeltaZ;
      nx = 0; ny = 0; nz = -stepZ;
    }
    if (t > maxDist) return null;
  }
  return null;
}
