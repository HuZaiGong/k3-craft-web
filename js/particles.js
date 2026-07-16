/**
 * particles.js —— 破坏方块的碎屑粒子
 * 使用单个 THREE.Points + 预分配缓冲池，零运行时内存分配。
 */
import * as THREE from 'three';

const MAX = 600; // 粒子池容量

export class Particles {
  constructor(scene) {
    this.pos = new Float32Array(MAX * 3);
    this.col = new Float32Array(MAX * 3);
    this.vel = new Float32Array(MAX * 3);
    this.life = new Float32Array(MAX);   // 剩余寿命，<=0 表示空闲
    this.head = 0;                        // 环形写入指针

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); // 永不剔除

    const mat = new THREE.PointsMaterial({
      size: 0.14, vertexColors: true, sizeAttenuation: true,
      transparent: true, opacity: 0.95, depthWrite: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    scene.add(this.points);
    this._c = new THREE.Color();
  }

  /** 在 (x,y,z) 处爆发一团 color 颜色的碎屑 */
  spawn(x, y, z, colorHex, count = 22) {
    this._c.setHex(colorHex);
    for (let n = 0; n < count; n++) {
      const i = this.head; this.head = (this.head + 1) % MAX;
      const i3 = i * 3;
      this.pos[i3] = x + (Math.random() - 0.5) * 0.7;
      this.pos[i3 + 1] = y + (Math.random() - 0.5) * 0.7;
      this.pos[i3 + 2] = z + (Math.random() - 0.5) * 0.7;
      // 颜色微抖动，碎屑更立体
      const v = 0.75 + Math.random() * 0.45;
      this.col[i3] = this._c.r * v; this.col[i3 + 1] = this._c.g * v; this.col[i3 + 2] = this._c.b * v;
      this.vel[i3] = (Math.random() - 0.5) * 4.5;
      this.vel[i3 + 1] = Math.random() * 4.5 + 1;
      this.vel[i3 + 2] = (Math.random() - 0.5) * 4.5;
      this.life[i] = 0.5 + Math.random() * 0.35;
    }
  }

  update(dt) {
    let any = false;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      this.life[i] -= dt;
      const i3 = i * 3;
      if (this.life[i] <= 0) { this.pos[i3 + 1] = -999; continue; } // 死后藏到地下
      this.vel[i3 + 1] -= 14 * dt; // 粒子重力
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
    }
    if (any) {
      this.points.geometry.attributes.position.needsUpdate = true;
      this.points.geometry.attributes.color.needsUpdate = true;
    }
  }
}
