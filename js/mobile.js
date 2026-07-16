/**
 * mobile.js —— 移动端输入层
 * 虚拟摇杆 + 触摸按钮 + 陀螺仪辅助 + 触摸视角控制
 */
import { HOTBAR } from './blocks.js';

export class MobileInput {
  constructor(onStateChange) {
    this.onStateChange = onStateChange;
    this.isMobile = false;
    this.gyroEnabled = false;
    this.gyroBase = null;

    this.joystick = { active: false, dx: 0, dy: 0 };
    this.keys = { f: false, b: false, l: false, r: false, jump: false, sprint: false };

    this.init();
  }

  init() {
    this.isMobile = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    if (!this.isMobile) return;

    this.setupUI();
    this.setupJoystick();
    this.setupButtons();
    this.setupTouchLook();
    this.setupGyro();
  }

  setupUI() {
    document.getElementById('mobile-ui').style.display = 'flex';
    document.getElementById('mobile-hotbar').style.display = 'flex';
    document.getElementById('gyro-btn').style.display = 'block';

    const hint = document.getElementById('hint');
    if (hint) hint.style.display = 'none';
  }

  setupJoystick() {
    const area = document.getElementById('joystick');
    const knob = document.getElementById('joystick-knob');
    const radius = 80 - 28;
    let startX, startY, touchId;

    const onStart = (e) => {
      const t = e.changedTouches[0];
      touchId = t.identifier;
      const rect = area.getBoundingClientRect();
      startX = rect.left + rect.width / 2;
      startY = rect.top + rect.height / 2;
      this.joystick.active = true;
      knob.classList.add('active');
      onMove(e);
    };

    const onMove = (e) => {
      if (!this.joystick.active) return;
      for (const t of e.changedTouches) {
        if (t.identifier !== touchId) continue;
        let dx = t.clientX - startX;
        let dy = t.clientY - startY;
        const dist = Math.hypot(dx, dy);
        if (dist > radius) {
          dx = (dx / dist) * radius;
          dy = (dy / dist) * radius;
        }
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
        this.joystick.dx = dx / radius;
        this.joystick.dy = dy / radius;
        this.updateKeysFromJoystick();
        break;
      }
    };

    const onEnd = () => {
      this.joystick.active = false;
      this.joystick.dx = 0;
      this.joystick.dy = 0;
      knob.classList.remove('active');
      knob.style.transform = 'translate(0, 0)';
      this.updateKeysFromJoystick();
    };

    area.addEventListener('touchstart', onStart, { passive: false });
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd);
    document.addEventListener('touchcancel', onEnd);
  }

  updateKeysFromJoystick() {
    const deadzone = 0.15;
    const dx = this.joystick.dx;
    const dy = this.joystick.dy;

    this.keys.f = dy < -deadzone;
    this.keys.b = dy > deadzone;
    this.keys.l = dx < -deadzone;
    this.keys.r = dx > deadzone;

    if (this.onStateChange) this.onStateChange(this.keys);
  }

  setupButtons() {
    const bindBtn = (id, key) => {
      const btn = document.getElementById(id);
      if (!btn) return;

      const onStart = (e) => {
        e.preventDefault();
        this.keys[key] = true;
        if (this.onStateChange) this.onStateChange(this.keys);
      };
      const onEnd = (e) => {
        e.preventDefault();
        this.keys[key] = false;
        if (this.onStateChange) this.onStateChange(this.keys);
      };

      btn.addEventListener('touchstart', onStart, { passive: false });
      btn.addEventListener('touchend', onEnd);
      btn.addEventListener('touchcancel', onEnd);
    };

    bindBtn('m-jump', 'jump');
    bindBtn('m-sprint', 'sprint');

    const flyBtn = document.getElementById('m-fly');
    if (flyBtn) {
      flyBtn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('mobile-toggle-fly'));
      });
    }

    this.setupActionBtn('m-break', 'break');
    this.setupActionBtn('m-place', 'place');
  }

  setupActionBtn(id, action) {
    const btn = document.getElementById(id);
    if (!btn) return;

    let interval;

    const start = (e) => {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('mobile-action', { detail: action }));
      interval = setInterval(() => {
        window.dispatchEvent(new CustomEvent('mobile-action', { detail: action }));
      }, action === 'break' ? 230 : 260);
    };

    const end = (e) => {
      e.preventDefault();
      clearInterval(interval);
    };

    btn.addEventListener('touchstart', start, { passive: false });
    btn.addEventListener('touchend', end);
    btn.addEventListener('touchcancel', end);
  }

  setupTouchLook() {
    let touchId = null;
    let lastX, lastY;
    const sensitivity = 0.004;

    document.addEventListener('touchstart', (e) => {
      if (this.joystick.active) {
        const t = e.changedTouches[0];
        if (t.clientX > window.innerWidth * 0.4) {
          touchId = t.identifier;
          lastX = t.clientX;
          lastY = t.clientY;
        }
      } else {
        const t = e.changedTouches[0];
        if (t.clientX > window.innerWidth * 0.35) {
          touchId = t.identifier;
          lastX = t.clientX;
          lastY = t.clientY;
        }
      }
    }, { passive: false });

    document.addEventListener('touchmove', (e) => {
      if (touchId === null) return;
      for (const t of e.changedTouches) {
        if (t.identifier !== touchId) continue;
        const dx = t.clientX - lastX;
        const dy = t.clientY - lastY;
        lastX = t.clientX;
        lastY = t.clientY;

        window.dispatchEvent(new CustomEvent('mobile-look', {
          detail: { dx: -dx * sensitivity, dy: -dy * sensitivity }
        }));
        break;
      }
    }, { passive: false });

    document.addEventListener('touchend', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === touchId) {
          touchId = null;
          break;
        }
      }
    });
  }

  setupGyro() {
    const btn = document.getElementById('gyro-btn');
    if (!btn) return;

    if (!window.DeviceOrientationEvent) {
      btn.style.display = 'none';
      return;
    }

    btn.addEventListener('touchstart', async (e) => {
      e.preventDefault();

      if (!this.gyroEnabled) {
        if (typeof DeviceOrientationEvent.requestPermission === 'function') {
          try {
            const result = await DeviceOrientationEvent.requestPermission();
            if (result !== 'granted') return;
          } catch { return; }
        }

        this.gyroEnabled = true;
        this.gyroBase = null;
        btn.textContent = '陀螺仪: 开';
        btn.classList.add('on');

        window.addEventListener('deviceorientation', this.onGyro);
      } else {
        this.gyroEnabled = false;
        btn.textContent = '陀螺仪: 关';
        btn.classList.remove('on');
        window.removeEventListener('deviceorientation', this.onGyro);
      }
    });
  }

  onGyro(e) {
    if (!this.gyroBase) {
      this.gyroBase = { alpha: e.alpha, beta: e.beta, gamma: e.gamma };
      return;
    }

    const sensitivity = 0.003;
    const dAlpha = (e.alpha - this.gyroBase.alpha) * sensitivity;
    const dBeta = (e.beta - this.gyroBase.beta) * sensitivity;

    window.dispatchEvent(new CustomEvent('mobile-look', {
      detail: { dx: dAlpha, dy: -dBeta * 0.5 }
    }));
  }

  static buildHotbar(atlasCanvas, onSelect) {
    const container = document.getElementById('mobile-hotbar');
    if (!container) return;

    HOTBAR.forEach((id, i) => {
      const slot = document.createElement('div');
      slot.className = 'm-slot';
      slot.dataset.index = i;

      const cv = document.createElement('canvas');
      cv.width = cv.height = 32;
      const t = window.BLOCK_TILES?.[id]?.[1] || 0;
      cv.getContext('2d').drawImage(
        atlasCanvas,
        (t % 4) * 32, ((t / 4) | 0) * 32, 32, 32,
        0, 0, 32, 32
      );

      const num = document.createElement('span');
      num.className = 'm-num';
      num.textContent = i + 1;

      slot.appendChild(cv);
      slot.appendChild(num);

      slot.addEventListener('touchstart', (e) => {
        e.preventDefault();
        onSelect(i);
        container.querySelectorAll('.m-slot').forEach(s => s.classList.remove('active'));
        slot.classList.add('active');
      });

      container.appendChild(slot);
    });
  }

  getKeys() {
    return this.keys;
  }
}
