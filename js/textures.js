/**
 * textures.js —— 程序化像素纹理
 * 不依赖任何外部图片：所有方块贴图都在运行时用 Canvas 逐像素绘制，
 * 并打包进一张 4×4 的纹理图集（Texture Atlas），配合最近邻采样还原像素风。
 */
import * as THREE from 'three';
import { mulberry32 } from './noise.js';

export const ATLAS_SIZE = 128;   // 图集边长（px）
export const TILE_SIZE = 32;     // 每格贴图边长（px）
const COLS = 4;

// 图集中每格贴图的索引
export const TILE = {
  GRASS_TOP: 0, GRASS_SIDE: 1, DIRT: 2, STONE: 3,
  SAND: 4, LOG_SIDE: 5, LOG_TOP: 6, LEAVES: 7,
  PLANKS: 8, GLASS: 9, BRICK: 10, COBBLE: 11,
  BEDROCK: 12,
};

/** 计算某格贴图在图集中的像素偏移 */
function tileOrigin(t) {
  return { x: (t % COLS) * TILE_SIZE, y: Math.floor(t / COLS) * TILE_SIZE };
}

/**
 * 生成方块纹理图集
 * @returns {HTMLCanvasElement} 128×128 图集画布（快捷栏图标也会复用它）
 */
export function createAtlasCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS_SIZE;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(ATLAS_SIZE, ATLAS_SIZE);
  const d = img.data;
  const rand = mulberry32(20260716); // 固定种子，纹理永远一致

  /** 向某格贴图写入一个像素 */
  function px(t, x, y, r, g, b, a = 255) {
    const o = tileOrigin(t);
    const i = ((o.y + y) * ATLAS_SIZE + (o.x + x)) * 4;
    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a;
  }
  /** 基础噪声填充：base 颜色 ± amp 抖动 */
  function noiseFill(t, base, amp, randFn = rand) {
    for (let y = 0; y < TILE_SIZE; y++)
      for (let x = 0; x < TILE_SIZE; x++) {
        const v = (randFn() - 0.5) * 2 * amp;
        px(t, x, y, base[0] + v, base[1] + v, base[2] + v);
      }
  }

  // ---- 草顶 ----
  noiseFill(TILE.GRASS_TOP, [96, 158, 60], 16);
  for (let i = 0; i < 60; i++) { // 零星亮草叶
    const x = (rand() * 32) | 0, y = (rand() * 32) | 0;
    px(TILE.GRASS_TOP, x, y, 120, 190, 80);
  }

  // ---- 草侧面：泥土底 + 不规则草皮边 ----
  noiseFill(TILE.GRASS_SIDE, [134, 96, 67], 14);
  for (let x = 0; x < TILE_SIZE; x++) {
    const depth = 5 + ((rand() * 4) | 0); // 草皮向下延伸 5~8 px
    for (let y = 0; y < depth; y++) {
      const v = (rand() - 0.5) * 24;
      px(TILE.GRASS_SIDE, x, y, 96 + v, 158 + v, 60 + v);
    }
  }

  // ---- 泥土 ----
  noiseFill(TILE.DIRT, [134, 96, 67], 14);
  for (let i = 0; i < 26; i++) { // 深色土块斑点
    const x = (rand() * 32) | 0, y = (rand() * 32) | 0;
    px(TILE.DIRT, x, y, 108, 76, 52);
  }

  // ---- 石头 ----
  noiseFill(TILE.STONE, [126, 126, 126], 10);

  // ---- 沙子 ----
  noiseFill(TILE.SAND, [219, 207, 163], 9);

  // ---- 树干侧面：竖向树皮条纹 ----
  for (let y = 0; y < TILE_SIZE; y++)
    for (let x = 0; x < TILE_SIZE; x++) {
      const stripe = (x % 8 < 2) ? -22 : 0; // 每 8px 一条深纹
      const v = (rand() - 0.5) * 14;
      px(TILE.LOG_SIDE, x, y, 105 + stripe + v, 82 + stripe + v, 50 + stripe * 0.6 + v);
    }

  // ---- 树干顶面：同心年轮 ----
  for (let y = 0; y < TILE_SIZE; y++)
    for (let x = 0; x < TILE_SIZE; x++) {
      const dx = Math.abs(x - 15.5), dy = Math.abs(y - 15.5);
      const ring = ((Math.max(dx, dy) | 0) % 4 < 2) ? 18 : -8; // 方形年轮
      const edge = (x < 2 || y < 2 || x > 29 || y > 29) ? -30 : 0; // 外圈树皮
      const v = (rand() - 0.5) * 10;
      px(TILE.LOG_TOP, x, y, 150 + ring + edge + v, 118 + ring + edge + v, 74 + ring * 0.6 + edge + v);
    }

  // ---- 树叶（带少量镂空，配合 alphaTest） ----
  for (let y = 0; y < TILE_SIZE; y++)
    for (let x = 0; x < TILE_SIZE; x++) {
      if (rand() < 0.07) { px(TILE.LEAVES, x, y, 0, 0, 0, 0); continue; } // 镂空
      const v = (rand() - 0.5) * 36;
      px(TILE.LEAVES, x, y, 44 + v, 105 + v, 36 + v);
    }

  // ---- 木板：横向板材 ----
  for (let y = 0; y < TILE_SIZE; y++)
    for (let x = 0; x < TILE_SIZE; x++) {
      const board = (y / 8) | 0;
      let v = (board * 37 % 3) * 8 - 8 + (rand() - 0.5) * 10; // 每块板亮度微差
      if (y % 8 === 0) v = -38;                                // 板间缝
      if ((x + board * 11) % 32 === 16) v = -38;               // 错开的竖缝
      px(TILE.PLANKS, x, y, 171 + v, 138 + v, 92 + v);
    }

  // ---- 玻璃：透明底 + 边框 + 高光 ----
  for (let y = 0; y < TILE_SIZE; y++)
    for (let x = 0; x < TILE_SIZE; x++) {
      const border = x === 0 || y === 0 || x === 31 || y === 31;
      const shine = (x - y === 8 || x - y === 9) && x > 4 && x < 24; // 斜向高光
      if (border) px(TILE.GLASS, x, y, 205, 228, 240, 255);
      else if (shine) px(TILE.GLASS, x, y, 235, 248, 255, 220);
      else px(TILE.GLASS, x, y, 0, 0, 0, 0);
    }

  // ---- 砖块 ----
  for (let y = 0; y < TILE_SIZE; y++)
    for (let x = 0; x < TILE_SIZE; x++) {
      const row = (y / 8) | 0;
      const off = (row % 2) * 8; // 错缝砌筑
      const mortar = (y % 8 === 0) || ((x + off) % 16 === 0);
      const v = (rand() - 0.5) * 14;
      if (mortar) px(TILE.BRICK, x, y, 178 + v, 172 + v, 165 + v);
      else px(TILE.BRICK, x, y, 152 + v, 74 + v, 58 + v);
    }

  // ---- 圆石：8px 石粒 + 深色缝隙 ----
  for (let y = 0; y < TILE_SIZE; y++)
    for (let x = 0; x < TILE_SIZE; x++) {
      const cell = ((x / 8) | 0) + ((y / 8) | 0) * 4;
      const cv = ((cell * 53) % 7) * 5 - 14; // 每粒石头固定亮度差
      const gap = (x % 8 === 0 || y % 8 === 0);
      const v = (rand() - 0.5) * 12;
      if (gap) px(TILE.COBBLE, x, y, 70 + v, 70 + v, 70 + v);
      else px(TILE.COBBLE, x, y, 122 + cv + v, 122 + cv + v, 122 + cv + v);
    }

  // ---- 基岩：高对比乱纹 ----
  for (let y = 0; y < TILE_SIZE; y++)
    for (let x = 0; x < TILE_SIZE; x++) {
      const v = (rand() - 0.5) * 90;
      px(TILE.BEDROCK, x, y, 72 + v, 72 + v, 74 + v);
    }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** 由图集画布创建 Three.js 纹理（最近邻采样 = 像素风关键） */
export function createAtlasTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 水面纹理：蓝色噪声 + 横向波纹，可无限平铺，运行时滚动偏移形成流动感 */
export function createWaterTexture() {
  const S = 32;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(S, S);
  const d = img.data;
  const rand = mulberry32(777);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const wave = Math.sin((x + y * 3) * 0.55) * 14;
      const v = (rand() - 0.5) * 12;
      const i = (y * S + x) * 4;
      d[i] = 42 + wave * 0.3 + v;
      d[i + 1] = 110 + wave * 0.6 + v;
      d[i + 2] = 205 + wave + v;
      d[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
