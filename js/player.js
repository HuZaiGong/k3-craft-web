/**
 * player.js —— 第一人称玩家：指针锁视角 / 移动 / AABB 碰撞 / 跳跃 / 游泳 / 飞行
 *
 * 碰撞方案：玩家是一个 0.6×1.8×0.6 的轴对齐包围盒（AABB），
 * 每帧按 X→Z→Y 三轴分别移动并回退修正，简单稳定、不会穿透。
 */
import * as THREE from 'three';
import { B, BLOCKS } from './blocks.js';
import { SIZE_X, SIZE_Z, HEIGHT } from './world.js';

const GRAVITY = 26;       // 重力加速度 m/s²
const JUMP_VEL = 8.4;     // 跳跃初速
const WALK_SPEED = 4.3;   // 步行
const SPRINT_SPEED = 6.8; // 疾跑（Shift）
const FLY_SPEED = 11;     // 飞行
const WATER_SPEED = 2.6;  // 水中移动
const MOUSE_SENS = 0.0023; // 鼠标灵敏度

export class Player {
  constructor(world) {
    this.world = world;
    this.pos = new THREE.Vector3();   // 脚底中心
    this.vel = new THREE.Vector3();
    this.yaw = 0;                     // 偏航（左右看）
    this.pitch = 0;                   // 俯仰（上下看）
    this.halfW = 0.3;                 // 半宽
    this.height = 1.8;                // 身高
    this.eye = 1.62;                  // 眼睛离地高度
    this.onGround = false;
    this.fly = false;
    this.inWater = false;
    this.headInWater = false;
    this.moving = false;
    this.sprinting = false;
  }

  /** 鼠标增量 -> 视角 */
  look(dx, dy) {
    this.yaw -= dx * MOUSE_SENS;
    this.pitch -= dy * MOUSE_SENS;
    const lim = Math.PI / 2 - 0.001;
    this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
  }

  /** 视线方向单位向量 */
  lookDir(out) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  /** 检测某格是否固体（y<0 永远是地板） */
  solid(x, y, z) {
    if (y < 0) return true;
    return this.world.isSolid(x, y, z);
  }

  /** 沿某轴移动后，若与固体相交则回退并清零该轴速度 */
  clip(axis, amount) {
    const p = this.pos, hw = this.halfW, h = this.height;
    const minX = Math.floor(p.x - hw), maxX = Math.floor(p.x + hw);
    const minY = Math.floor(p.y), maxY = Math.floor(p.y + h - 0.001);
    const minZ = Math.floor(p.z - hw), maxZ = Math.floor(p.z + hw);
    for (let y = minY; y <= maxY; y++)
      for (let x = minX; x <= maxX; x++)
        for (let z = minZ; z <= maxZ; z++) {
          if (!this.solid(x, y, z)) continue;
          const EPS = 0.001;
          if (axis === 'x') { p.x = amount > 0 ? x - hw - EPS : x + 1 + hw + EPS; this.vel.x = 0; }
          else if (axis === 'z') { p.z = amount > 0 ? z - hw - EPS : z + 1 + hw + EPS; this.vel.z = 0; }
          else {
            if (amount <= 0) { p.y = y + 1; this.onGround = true; }
            else { p.y = y - h - EPS; }
            this.vel.y = 0;
          }
          return;
        }
  }

  /**
   * 每帧更新
   * @param {number} dt 秒
   * @param {object} k 按键状态 {f,b,l,r,jump,sprint}
   */
  update(dt, k) {
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // 前向(-sin,-cos) 与 右向(cos,-sin) 合成期望移动方向
    let wx = 0, wz = 0;
    const f = (k.f ? 1 : 0) - (k.b ? 1 : 0);
    const r = (k.r ? 1 : 0) - (k.l ? 1 : 0);
    wx = -sin * f + cos * r;
    wz = -cos * f - sin * r;
    const len = Math.hypot(wx, wz);
    if (len > 0) { wx /= len; wz /= len; }
    this.moving = len > 0;
    this.sprinting = !!(k.sprint && k.f && !this.fly);

    // ---- 水状态检测（脚/头是否在水中）----
    const feetBlock = this.world.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y + 0.2), Math.floor(this.pos.z));
    const headBlock = this.world.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y + this.eye), Math.floor(this.pos.z));
    this.inWater = feetBlock === B.WATER || headBlock === B.WATER;
    this.headInWater = headBlock === B.WATER;

    // ---- 水平速度 ----
    let speed = this.fly ? FLY_SPEED : (this.sprinting ? SPRINT_SPEED : WALK_SPEED);
    if (this.inWater && !this.fly) speed = WATER_SPEED;
    this.vel.x = wx * speed;
    this.vel.z = wz * speed;

    // ---- 垂直速度 ----
    if (this.fly) {
      this.vel.y = ((k.jump ? 1 : 0) - (k.sprint ? 1 : 0)) * FLY_SPEED;
    } else if (this.inWater) {
      // 水中物理：自然浮力 + 主动上浮
      if (!this.headInWater) {
        this.vel.y = Math.max(this.vel.y, 4.5);
      } else {
        this.vel.y -= 2.5 * dt;
        this.vel.y *= 0.92;
        if (this.vel.y < -1.5) this.vel.y = -1.5;
        if (k.jump) this.vel.y = Math.min(this.vel.y + 35 * dt, 5.5);
      }
    } else {
      this.vel.y -= GRAVITY * dt;
      if (this.vel.y < -40) this.vel.y = -40; // 终端速度
      if (k.jump && this.onGround) { this.vel.y = JUMP_VEL; this.onGround = false; }
    }

    // ---- 分轴移动与碰撞 ----
    this.onGround = false;
    const dx = this.vel.x * dt, dy = this.vel.y * dt, dz = this.vel.z * dt;
    this.pos.x += dx; this.clip('x', dx);
    this.pos.z += dz; this.clip('z', dz);
    this.pos.y += dy; this.clip('y', dy);

    // 世界边界 & 兜底
    if (!this.inWater) {
      this.pos.x = Math.max(this.halfW, Math.min(SIZE_X - this.halfW, this.pos.x));
      this.pos.z = Math.max(this.halfW, Math.min(SIZE_Z - this.halfW, this.pos.z));
    }
    if (this.pos.y > HEIGHT + 20) { this.pos.y = HEIGHT + 20; this.vel.y = 0; }
    if (this.pos.y < 1) { this.pos.y = 1; this.vel.y = 0; }
  }

  /** 相机对齐到眼睛 */
  applyCamera(camera) {
    camera.position.set(this.pos.x, this.pos.y + this.eye, this.pos.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = this.yaw;
    camera.rotation.x = this.pitch;
    camera.rotation.z = 0;
  }
}
