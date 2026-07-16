/**
 * blocks.js —— 方块定义表
 * 每种方块的：名称 / 贴图(顶,侧,底) / 碰撞与剔除属性 / 粒子颜色
 */
import { TILE } from './textures.js';

// 方块 ID 常量（存储在区块 Uint8Array 中的值）
export const B = {
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, SAND: 4, WATER: 5,
  LOG: 6, LEAVES: 7, PLANKS: 8, GLASS: 9, BRICK: 10,
  COBBLE: 11, BEDROCK: 12,
};

/**
 * 属性说明：
 *  tiles   —— [顶面, 侧面, 底面] 在图集中的索引
 *  solid   —— 是否参与碰撞（水可以游进去）
 *  opaque  —— 是否完全不透光（用于面剔除：相邻不透明面会被剔除；树叶按不透明处理换取性能）
 *  target  —— 能否被准星选中/破坏
 *  water   —— 是否是水（走特殊网格通道与物理）
 *  color   —— 破坏粒子使用的代表色
 */
export const BLOCKS = [];
function def(id, cfg) { BLOCKS[id] = { id, solid: true, opaque: true, target: true, water: false, color: 0xffffff, ...cfg }; }

def(B.AIR,    { name: '空气',   solid: false, opaque: false, target: false });
def(B.GRASS,  { name: '草方块', tiles: [TILE.GRASS_TOP, TILE.GRASS_SIDE, TILE.DIRT], color: 0x6fae4a });
def(B.DIRT,   { name: '泥土',   tiles: [TILE.DIRT, TILE.DIRT, TILE.DIRT], color: 0x866043 });
def(B.STONE,  { name: '石头',   tiles: [TILE.STONE, TILE.STONE, TILE.STONE], color: 0x7e7e7e });
def(B.SAND,   { name: '沙子',   tiles: [TILE.SAND, TILE.SAND, TILE.SAND], color: 0xdbcfa3 });
def(B.WATER,  { name: '水',     solid: false, opaque: false, target: false, water: true, color: 0x2a6ecd });
def(B.LOG,    { name: '原木',   tiles: [TILE.LOG_TOP, TILE.LOG_SIDE, TILE.LOG_TOP], color: 0x695232 });
def(B.LEAVES, { name: '树叶',   tiles: [TILE.LEAVES, TILE.LEAVES, TILE.LEAVES], color: 0x2e6b24 });
def(B.PLANKS, { name: '木板',   tiles: [TILE.PLANKS, TILE.PLANKS, TILE.PLANKS], color: 0xab8a5c });
def(B.GLASS,  { name: '玻璃',   tiles: [TILE.GLASS, TILE.GLASS, TILE.GLASS], opaque: false, color: 0xcde4f0 });
def(B.BRICK,  { name: '砖块',   tiles: [TILE.BRICK, TILE.BRICK, TILE.BRICK], color: 0x984a3a });
def(B.COBBLE, { name: '圆石',   tiles: [TILE.COBBLE, TILE.COBBLE, TILE.COBBLE], color: 0x7a7a7a });
def(B.BEDROCK,{ name: '基岩',   tiles: [TILE.BEDROCK, TILE.BEDROCK, TILE.BEDROCK], color: 0x48484a });

/** 快捷栏 9 格（数字键 1~9 / 滚轮切换） */
export const HOTBAR = [
  B.GRASS, B.DIRT, B.STONE, B.COBBLE, B.PLANKS,
  B.LOG, B.SAND, B.GLASS, B.BRICK,
];

export const BLOCK_TILES = {};
HOTBAR.forEach(id => { BLOCK_TILES[id] = BLOCKS[id].tiles; });

/** 取某个面的图集索引：dir=[0,1,0]顶面 / [0,-1,0]底面 / 其余侧面 */
export function faceTile(id, dir) {
  const t = BLOCKS[id].tiles;
  if (dir[1] === 1) return t[0];
  if (dir[1] === -1) return t[2];
  return t[1];
}
