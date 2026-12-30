import { TABLE, PHYSICS, POCKETS, CUSHION_SEGMENTS, BALL_SPECS, getStandard8BallRack } from './constants.js';

/**
 * Hyper-Realistic Deterministic 3D Rigid-Body Billiards Physics Engine (v2 AAA)
 * Enhancements:
 *  - Multi-iteration ball-ball impulse solver (3 passes/substep) for authentic Newton's-cradle
 *    rack break energy transmission (wing balls fire realistically toward corner pockets!)
 *  - Full cue strike dynamics: high/low spin, left/right English, squirt, massé/swerve,
 *    chalk-dependent miscue physics
 *  - Real-time curved massé/swerve mini-trajectory rollout preview
 *  - Rich shot feat detection (Bank Shot / Combo Shot / Double Pocket)
 */

export class BilliardsPhysics {
  constructor() {
    this.balls = [];
    this.isMoving = false;
    this.shotEvents = [];
    this.soundQueue = [];
    this.vfxQueue = []; // Consumed by BilliardsScene for chalk puff & impact spark particles
    this.resetRack(getStandard8BallRack());
  }

  resetRack(placements) {
    this.balls = placements.map((p) => {
      const spec = BALL_SPECS[p.id];
      return {
        id: p.id,
        group: spec.group,
        color: spec.color,
        stripe: spec.stripe,
        x: p.x,
        y: PHYSICS.R,
        z: p.z,
        vx: 0,
        vy: 0,
        vz: 0,
        wx: 0,
        wy: 0,
        wz: 0,
        qx: 0,
        qy: 0,
        qz: 0,
        qw: 1,
        pocketed: false,
        pocketId: -1,
        falling: false,
        state: 'rest',
      };
    });
    this.isMoving = false;
    this.shotEvents = [];
    this.soundQueue = [];
    this.vfxQueue = [];
  }

  getCueBall() {
    return this.balls.find((b) => b.id === 0);
  }

  getBall(id) {
    return this.balls.find((b) => b.id === id);
  }

  getSnapshot() {
    return this.balls.map((b) => ({
      id: b.id,
      x: b.x, y: b.y, z: b.z,
      vx: b.vx, vy: b.vy, vz: b.vz,
      wx: b.wx, wy: b.wy, wz: b.wz,
      qx: b.qx, qy: b.qy, qz: b.qz, qw: b.qw,
      pocketed: b.pocketed,
      pocketId: b.pocketId,
      falling: b.falling,
      state: b.state,
    }));
  }

  loadSnapshot(snap) {
    const byId = new Map(snap.map((s) => [s.id, s]));
    this.balls = snap.map((s) => {
      const spec = BALL_SPECS[s.id];
      return {
        ...s,
        group: spec.group,
        color: spec.color,
        stripe: spec.stripe,
      };
    });
    this.isMoving = this.balls.some(
      (b) => !b.pocketed && (Math.hypot(b.vx, b.vz) > PHYSICS.STOP_V || Math.hypot(b.wx, b.wy, b.wz) > PHYSICS.STOP_W)
    );
    this.shotEvents = [];
    return byId;
  }

  isValidCuePosition(x, z, kitchenOnly = false) {
    const R = PHYSICS.R;
    const margin = R + 0.002;
    const maxX = kitchenOnly ? TABLE.HEAD_STRING_X : TABLE.HALF_L - margin;
    if (x < -TABLE.HALF_L + margin || x > maxX) return false;
    if (z < -TABLE.HALF_W + margin || z > TABLE.HALF_W - margin) return false;

    for (const p of POCKETS) {
      if (Math.hypot(x - p.x, z - p.z) < p.r + R * 0.5) return false;
    }
    for (const b of this.balls) {
      if (b.id === 0 || b.pocketed) continue;
      if (Math.hypot(x - b.x, z - b.z) < 2 * R + 0.002) return false;
    }
    return true;
  }

  respawnCueBall(kitchenOnly = false) {
    const cue = this.getCueBall();
    if (!cue) return;
    const candidates = [
      { x: TABLE.HEAD_STRING_X, z: 0 },
      { x: TABLE.HEAD_STRING_X - 0.15, z: 0 },
      { x: TABLE.HEAD_STRING_X, z: 0.25 },
      { x: TABLE.HEAD_STRING_X, z: -0.25 },
      { x: -0.95, z: 0 },
      { x: -0.95, z: 0.3 },
      { x: -0.95, z: -0.3 },
    ];
    let chosen = { x: TABLE.HEAD_STRING_X, z: 0 };
    for (const c of candidates) {
      if (this.isValidCuePosition(c.x, c.z, kitchenOnly)) {
        chosen = c;
        break;
      }
    }
    cue.pocketed = false;
    cue.falling = false;
    cue.pocketId = -1;
    cue.x = chosen.x;
    cue.y = PHYSICS.R;
    cue.z = chosen.z;
    cue.vx = cue.vy = cue.vz = 0;
    cue.wx = cue.wy = cue.wz = 0;
    cue.state = 'rest';
  }

  /**
   * Apply realistic cue-stick strike with optional chalkLevel [0..1]
   */
  strikeCueBall({ angle, power, tipX = 0, tipY = 0, elevation = 0, chalkLevel = 1 }) {
    const cue = this.getCueBall();
    if (!cue || cue.pocketed) return false;

    const pClamped = Math.max(0.02, Math.min(1, power));
    const speedCurve = Math.pow(pClamped, 1.35);
    const vCue = PHYSICS.MIN_SHOT_SPEED + speedCurve * (PHYSICS.MAX_SHOT_SPEED - PHYSICS.MIN_SHOT_SPEED);

    let a = tipX;
    let b = tipY;
    const tipR = Math.hypot(a, b);
    // Low chalk reduces safe grip radius slightly (realistic chalk durability!)
    const safeLimit = PHYSICS.MAX_TIP_OFFSET - (1 - Math.max(0, Math.min(1, chalkLevel))) * 0.14;
    const miscue = tipR > safeLimit + 0.015 && pClamped > 0.28;

    if (tipR > PHYSICS.MAX_TIP_OFFSET) {
      const s = PHYSICS.MAX_TIP_OFFSET / tipR;
      a *= s;
      b *= s;
    }

    const phi = (Math.max(0, Math.min(60, elevation)) * Math.PI) / 180;
    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);

    const cDepth = Math.sqrt(Math.max(0.05, 1 - a * a - b * b));
    const mRatio = PHYSICS.MASS / PHYSICS.CUE_MASS;
    const squirtRad = Math.atan((2.5 * a * cDepth) / (1 + mRatio + 2.5 * a * a)) * 0.24 * cosPhi;
    const miscueDeflect = miscue ? (a >= 0 ? -0.14 : 0.14) : 0;
    const launchAngle = angle - squirtRad + miscueDeflect;

    const dirX = Math.cos(launchAngle);
    const dirZ = Math.sin(launchAngle);

    const energyFactor = 1 / (1 + 1.15 * (a * a + b * b));
    const v0 = vCue * energyFactor * (miscue ? 0.42 : 1.0);

    const vHoriz = v0 * cosPhi;
    cue.vx = dirX * vHoriz;
    cue.vz = dirZ * vHoriz;
    cue.vy = 0;

    const R = PHYSICS.R;
    const wRoll = (2.5 * b * v0) / R;
    const wSide = (2.5 * a * v0 * cosPhi) / R;
    const wMasse = (2.5 * a * v0 * sinPhi) / R;

    cue.wx = wRoll * dirZ + wMasse * dirX;
    cue.wy = wSide;
    cue.wz = -wRoll * dirX + wMasse * dirZ;

    cue.state = 'sliding';
    this.isMoving = true;
    this.shotEvents = [];

    const spinMag = Math.hypot(a, b) / PHYSICS.MAX_TIP_OFFSET;
    this.soundQueue.push({
      type: miscue ? 'miscue' : 'cue',
      intensity: Math.min(1, v0 / PHYSICS.MAX_SHOT_SPEED),
      pan: cue.x / TABLE.HALF_L,
      spin: spinMag,
    });

    // Queue 3D chalk dust puff at tip contact point!
    this.vfxQueue.push({
      type: 'chalk_puff',
      x: cue.x - Math.cos(angle) * R,
      y: R + b * R * 0.65,
      z: cue.z - Math.sin(angle) * R,
      dirX: Math.cos(angle),
      dirZ: Math.sin(angle),
      intensity: Math.min(1, 0.3 + pClamped * 0.7 + spinMag * 0.4),
      miscue,
    });

    return {
      v0,
      squirtDeg: (squirtRad * 180) / Math.PI,
      miscue,
    };
  }

  step(frameDt) {
    if (!this.isMoving) return false;
    const clampedDt = Math.min(frameDt, 0.05);
    const subDt = PHYSICS.SUBSTEP_DT;
    const steps = Math.max(1, Math.round(clampedDt / subDt));
    const dt = clampedDt / steps;

    for (let s = 0; s < steps; s++) {
      this._substep(dt);
    }

    let active = false;
    for (const b of this.balls) {
      if (b.pocketed) {
        if (b.falling) active = true;
        continue;
      }
      if (b.state !== 'rest') {
        active = true;
        break;
      }
    }
    this.isMoving = active;
    return active;
  }

  _substep(dt) {
    const R = PHYSICS.R;
    const G = PHYSICS.G;
    const balls = this.balls;
    const n = balls.length;

    // 1. Integrate positions, 3D contact-point cloth friction, spin decay, and quaternions
    for (let i = 0; i < n; i++) {
      const b = balls[i];

      if (b.pocketed) {
        if (b.falling) {
          b.vy -= G * dt;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.z += b.vz * dt;
          const p = POCKETS[b.pocketId];
          if (p) {
            b.vx += (p.x - b.x) * 18 * dt;
            b.vz += (p.z - b.z) * 18 * dt;
            b.vx *= 0.96;
            b.vz *= 0.96;
          }
          if (b.y <= -0.14) {
            b.y = -0.14;
            b.vx = b.vy = b.vz = 0;
            b.wx = b.wy = b.wz = 0;
            b.falling = false;
          }
        }
        continue;
      }

      const speed = Math.hypot(b.vx, b.vz);
      const ucx = b.vx + R * b.wz;
      const ucz = b.vz - R * b.wx;
      const slipSpeed = Math.hypot(ucx, ucz);

      if (speed < PHYSICS.STOP_V && slipSpeed < PHYSICS.STOP_V && Math.abs(b.wy) < PHYSICS.STOP_W) {
        b.vx = b.vz = 0;
        b.wx = b.wy = b.wz = 0;
        b.state = 'rest';
        continue;
      }

      if (slipSpeed > PHYSICS.SLIP_EPS) {
        b.state = 'sliding';
        const invSlip = 1 / slipSpeed;
        const dirSlipX = ucx * invSlip;
        const dirSlipZ = ucz * invSlip;

        const maxSlipChange = 3.5 * PHYSICS.MU_SLIDE * G * dt;
        const actualFactor = slipSpeed < maxSlipChange ? slipSpeed / maxSlipChange : 1.0;

        const dv = PHYSICS.MU_SLIDE * G * dt * actualFactor;
        const dw = (2.5 * PHYSICS.MU_SLIDE * G * dt * actualFactor) / R;

        b.vx -= dv * dirSlipX;
        b.vz -= dv * dirSlipZ;
        b.wx += dw * dirSlipZ;
        b.wz -= dw * dirSlipX;

        if (actualFactor < 1.0) {
          b.wx = b.vz / R;
          b.wz = -b.vx / R;
          b.state = 'rolling';
        }
      } else {
        b.state = 'rolling';
        const decel = PHYSICS.MU_ROLL * G * dt;
        if (speed <= decel) {
          b.vx = b.vz = 0;
          b.wx = b.wz = 0;
        } else {
          const factor = (speed - decel) / speed;
          b.vx *= factor;
          b.vz *= factor;
          b.wx = b.vz / R;
          b.wz = -b.vx / R;
        }
      }

      const dwy = (2.5 * PHYSICS.MU_SPIN * G * dt) / R;
      if (Math.abs(b.wy) <= dwy) b.wy = 0;
      else b.wy -= Math.sign(b.wy) * dwy;

      b.x += b.vx * dt;
      b.z += b.vz * dt;
      b.y = R;

      const wMag = Math.hypot(b.wx, b.wy, b.wz);
      if (wMag > 1e-5) {
        const halfAngle = 0.5 * wMag * dt;
        const s = Math.sin(halfAngle) / wMag;
        const dqx = b.wx * s;
        const dqy = b.wy * s;
        const dqz = b.wz * s;
        const dqw = Math.cos(halfAngle);

        const nqx = dqw * b.qx + dqx * b.qw + dqy * b.qz - dqz * b.qy;
        const nqy = dqw * b.qy - dqx * b.qz + dqy * b.qw + dqz * b.qx;
        const nqz = dqw * b.qz + dqx * b.qy - dqy * b.qx + dqz * b.qw;
        const nqw = dqw * b.qw - dqx * b.qx - dqy * b.qy - dqz * b.qz;

        const qLen = Math.hypot(nqx, nqy, nqz, nqw) || 1;
        b.qx = nqx / qLen;
        b.qy = nqy / qLen;
        b.qz = nqz / qLen;
        b.qw = nqw / qLen;
      }
    }

    // 2. Check Pocket Capture
    for (let i = 0; i < n; i++) {
      const b = balls[i];
      if (b.pocketed) continue;
      for (let pIdx = 0; pIdx < POCKETS.length; pIdx++) {
        const p = POCKETS[pIdx];
        const dist = Math.hypot(b.x - p.x, b.z - p.z);
        if (dist < p.r) {
          b.pocketed = true;
          b.pocketId = p.id;
          b.falling = true;
          b.state = 'pocketed';
          b.vy = -0.35;
          b.vx *= 0.45;
          b.vz *= 0.45;
          const pocketedInSame = balls.filter((other) => other.pocketed && other.pocketId === p.id).length;
          this.shotEvents.push({ type: 'pocket', ballId: b.id, pocketId: p.id });
          this.soundQueue.push({
            type: 'pocket',
            intensity: Math.min(1, 0.35 + Math.hypot(b.vx, b.vz) / 3.5),
            pan: p.x / TABLE.HALF_L,
            pocketedCount: pocketedInSame,
          });
          this.vfxQueue.push({
            type: 'pocket_ring',
            x: p.x,
            z: p.z,
            color: b.id === 0 ? '#ff4f5e' : b.color,
          });
          break;
        }
      }
    }

    // 3. Multi-pass Ball-Ball 3D Collisions (3 passes for crisp Newton's-cradle rack break!)
    const minDist = 2 * R;
    const minDistSq = minDist * minDist;
    const m = PHYSICS.MASS;
    const invM = 1 / m;
    const angFactor = 2.5 / (m * R);

    for (let iter = 0; iter < 3; iter++) {
      let anyHit = false;
      for (let i = 0; i < n; i++) {
        const a = balls[i];
        if (a.pocketed) continue;
        for (let j = i + 1; j < n; j++) {
          const b = balls[j];
          if (b.pocketed) continue;

          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const distSq = dx * dx + dz * dz;
          if (distSq >= minDistSq || distSq < 1e-12) continue;

          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;

          // Separate overlap cleanly
          const overlap = minDist - dist;
          const corr = overlap * 0.501;
          a.x -= nx * corr;
          a.z -= nz * corr;
          b.x += nx * corr;
          b.z += nz * corr;

          const rvx = a.vx - b.vx;
          const rvz = a.vz - b.vz;
          const vn = rvx * nx + rvz * nz;
          if (vn <= 0) continue;

          anyHit = true;
          const jn = 0.5 * m * (1 + PHYSICS.E_BB) * vn;

          const vAx = a.vx + a.wy * R * nz;
          const vAy = (a.wz * nx - a.wx * nz) * R;
          const vAz = a.vz - a.wy * R * nx;

          const vBx = b.vx - b.wy * R * nz;
          const vBy = -(b.wz * nx - b.wx * nz) * R;
          const vBz = b.vz + b.wy * R * nx;

          const relX = vAx - vBx;
          const relY = vAy - vBy;
          const relZ = vAz - vBz;

          const relDotN = relX * nx + relZ * nz;
          const vtX = relX - relDotN * nx;
          const vtY = relY;
          const vtZ = relZ - relDotN * nz;
          const vtMag = Math.hypot(vtX, vtY, vtZ);

          let jtX = 0, jtY = 0, jtZ = 0;
          if (vtMag > 1e-6) {
            const jtMag = Math.min(PHYSICS.MU_BB * jn, (m * vtMag) / 7);
            const scale = jtMag / vtMag;
            jtX = vtX * scale;
            jtY = vtY * scale;
            jtZ = vtZ * scale;
          }

          a.vx -= (jn * nx + jtX) * invM;
          a.vz -= (jn * nz + jtZ) * invM;
          b.vx += (jn * nx + jtX) * invM;
          b.vz += (jn * nz + jtZ) * invM;

          const dwx = nz * jtY * angFactor;
          const dwy = (-nz * jtX + nx * jtZ) * angFactor;
          const dwz = -nx * jtY * angFactor;

          a.wx += dwx; a.wy += dwy; a.wz += dwz;
          b.wx += dwx; b.wy += dwy; b.wz += dwz;

          a.state = 'sliding';
          b.state = 'sliding';

          if (a.id === 0 || b.id === 0) {
            const otherId = a.id === 0 ? b.id : a.id;
            this.shotEvents.push({ type: 'cue-hit', ballId: otherId, speed: vn });
          }

          if (vn > 0.03) {
            this.soundQueue.push({
              type: 'ball',
              intensity: Math.min(1, vn / 5.2),
              pan: ((a.x + b.x) * 0.5) / TABLE.HALF_L,
            });
            if (vn > 2.2) {
              this.vfxQueue.push({
                type: 'impact_spark',
                x: (a.x + b.x) * 0.5,
                y: R,
                z: (a.z + b.z) * 0.5,
                intensity: Math.min(1, vn / 6.5),
              });
            }
          }
        }
      }
      if (!anyHit) break;
    }

    // 4. Cushion & Pocket Jaw Collisions (with Running/Check English)
    const segs = CUSHION_SEGMENTS;
    const I = 0.4 * m * R * R;
    const hR = PHYSICS.CUSHION_CONTACT_H * R;

    for (let i = 0; i < n; i++) {
      const b = balls[i];
      if (b.pocketed) continue;

      for (let sIdx = 0; sIdx < segs.length; sIdx++) {
        const seg = segs[sIdx];
        const apx = b.x - seg.ax;
        const apz = b.z - seg.az;
        let t = (apx * seg.dx + apz * seg.dz) / (seg.len * seg.len);
        if (t < 0) t = 0;
        else if (t > 1) t = 1;

        const cx = seg.ax + t * seg.dx;
        const cz = seg.az + t * seg.dz;
        const dx = b.x - cx;
        const dz = b.z - cz;
        const distSq = dx * dx + dz * dz;

        if (distSq >= R * R || distSq < 1e-12) continue;

        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const nz = dz / dist;

        const pen = R - dist;
        b.x += nx * (pen + 1e-5);
        b.z += nz * (pen + 1e-5);

        const vn = b.vx * nx + b.vz * nz;
        if (vn >= 0) continue;

        const approachSpeed = -vn;
        const eC = Math.max(
          PHYSICS.E_CUSHION_MIN,
          PHYSICS.E_CUSHION_BASE - 0.024 * approachSpeed
        );

        const jn = m * (1 + eC) * approachSpeed;
        const tx = -nz;
        const tz = nx;

        const surfVx = b.vx - b.wy * R * nz - b.wz * hR;
        const surfVz = b.vz + b.wx * hR + b.wy * R * nx;
        const vTang = surfVx * tx + surfVz * tz;

        const jtMax = PHYSICS.MU_CUSHION * jn;
        const jtNoSlip = (2 * m * Math.abs(vTang)) / 7;
        const jt = Math.sign(vTang) * Math.min(jtMax, jtNoSlip);

        b.vx += (jn * nx - jt * tx) * invM;
        b.vz += (jn * nz - jt * tz) * invM;

        b.wx += (-hR * jt * tz) / I;
        b.wy += (-R * jt) / I;
        b.wz += (hR * jt * tx) / I;

        b.wx += (hR * jn * nz * 0.25) / I;
        b.wz += (-hR * jn * nx * 0.25) / I;

        b.state = 'sliding';

        if (seg.kind === 'rail') {
          this.shotEvents.push({ type: 'cushion', ballId: b.id, speed: approachSpeed });
        }

        if (approachSpeed > 0.07) {
          this.soundQueue.push({
            type: 'cushion',
            intensity: Math.min(1, approachSpeed / 4.8),
            pan: b.x / TABLE.HALF_L,
          });
        }
      }
    }
  }

  /**
   * Analyze shotEvents after balls stop to detect stylish real-world feats (Bank Shot, Combo, Double)
   */
  detectShotFeats() {
    const feats = [];
    const firstHit = this.shotEvents.find((e) => e.type === 'cue-hit')?.ballId ?? null;
    const pocketedObjs = this.shotEvents
      .filter((e) => e.type === 'pocket' && e.ballId !== 0)
      .map((e) => e.ballId);
    const scratched = this.shotEvents.some((e) => e.type === 'pocket' && e.ballId === 0);

    if (scratched || pocketedObjs.length === 0) return feats;

    if (pocketedObjs.length >= 2) {
      feats.push(`🔥 一杆进 ${pocketedObjs.length} 球！`);
    }

    // Bank shot: pocketed object ball hit a rail BEFORE dropping into pocket!
    for (const pid of pocketedObjs) {
      const pIdx = this.shotEvents.findIndex((e) => e.type === 'pocket' && e.ballId === pid);
      const hitRailBefore = this.shotEvents
        .slice(0, pIdx)
        .some((e) => e.type === 'cushion' && e.ballId === pid);
      if (hitRailBefore) {
        feats.push('🎯 精彩翻袋进球！');
        break;
      }
    }

    // Combo / Carom shot: cue hit ball A first, and ball B (not A) went in!
    if (firstHit !== null && pocketedObjs.length === 1 && pocketedObjs[0] !== firstHit) {
      feats.push('⚡ 组合球传进！');
    }

    return feats;
  }

  /**
   * Compute Ghost-Ball aim line, object-ball path, cue-ball deflection, AND
   * real-time curved Massé / Swerve preview arc when elevated with English!
   */
  computeAimGuide(angle, tipX = 0, tipY = 0, elevation = 0, power = 0.55) {
    const cue = this.getCueBall();
    if (!cue || cue.pocketed) return null;

    const R = PHYSICS.R;
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);

    let bestT = 10.0;
    let hitType = 'none';
    let hitBall = null;
    let hitNormal = null;

    // 1. Raycast against object balls
    for (const b of this.balls) {
      if (b.id === 0 || b.pocketed) continue;
      const ocx = b.x - cue.x;
      const ocz = b.z - cue.z;
      const proj = ocx * dirX + ocz * dirZ;
      if (proj <= 0) continue;
      const perpSq = ocx * ocx + ocz * ocz - proj * proj;
      const rSumSq = (2 * R) * (2 * R);
      if (perpSq >= rSumSq) continue;
      const t = proj - Math.sqrt(rSumSq - perpSq);
      if (t > 0 && t < bestT) {
        bestT = t;
        hitType = 'ball';
        hitBall = b;
      }
    }

    // 2. Raycast against cushions
    for (const seg of CUSHION_SEGMENTS) {
      const denom = dirX * seg.nx + dirZ * seg.nz;
      if (denom >= -1e-6) continue;
      const px = seg.ax + seg.nx * R;
      const pz = seg.az + seg.nz * R;
      const t = ((px - cue.x) * seg.nx + (pz - cue.z) * seg.nz) / denom;
      if (t > 0 && t < bestT) {
        const hx = cue.x + dirX * t;
        const hz = cue.z + dirZ * t;
        const s = ((hx - px) * seg.dx + (hz - pz) * seg.dz) / (seg.len * seg.len);
        if (s >= -0.02 && s <= 1.02) {
          bestT = t;
          hitType = 'rail';
          hitBall = null;
          hitNormal = { x: seg.nx, z: seg.nz };
        }
      }
    }

    const ghostX = cue.x + dirX * bestT;
    const ghostZ = cue.z + dirZ * bestT;

    const result = {
      start: { x: cue.x, z: cue.z },
      ghost: { x: ghostX, z: ghostZ },
      hitType,
      hitBallId: hitBall ? hitBall.id : null,
      objectLine: null,
      cueDeflectLine: null,
      railBounceLine: null,
      swerveCurve: null,
    };

    // 3. Real-time Swerve / Massé curved trajectory preview when cue is elevated with English!
    if (elevation >= 8 && Math.abs(tipX) >= 0.08) {
      result.swerveCurve = this._simulateCueCurvePreview(cue, angle, Math.max(0.35, power), tipX, tipY, elevation);
    }

    if (hitType === 'ball' && hitBall) {
      const dx = hitBall.x - ghostX;
      const dz = hitBall.z - ghostZ;
      const dLen = Math.hypot(dx, dz) || 1;
      const nx = dx / dLen;
      const nz = dz / dLen;

      result.objectLine = {
        x1: hitBall.x,
        z1: hitBall.z,
        x2: hitBall.x + nx * 0.62,
        z2: hitBall.z + nz * 0.62,
      };

      const dot = dirX * nx + dirZ * nz;
      let tx = dirX - dot * nx;
      let tz = dirZ - dot * nz;
      tx += nx * tipY * 0.48 * dot;
      tz += nz * tipY * 0.48 * dot;
      const tLen = Math.hypot(tx, tz);
      if (tLen > 0.03) {
        const scale = Math.min(0.46, 0.38 * tLen + 0.08);
        result.cueDeflectLine = {
          x1: ghostX,
          z1: ghostZ,
          x2: ghostX + (tx / tLen) * scale,
          z2: ghostZ + (tz / tLen) * scale,
        };
      }
    } else if (hitType === 'rail' && hitNormal) {
      const dot = dirX * hitNormal.x + dirZ * hitNormal.z;
      const rx = dirX - 2 * dot * hitNormal.x;
      const rz = dirZ - 2 * dot * hitNormal.z;
      result.railBounceLine = {
        x1: ghostX,
        z1: ghostZ,
        x2: ghostX + rx * 0.5,
        z2: ghostZ + rz * 0.5,
      };
    }

    return result;
  }

  /**
   * Fast analytical-substep preview of the cue ball's curved Massé / Swerve arc
   */
  _simulateCueCurvePreview(cue, angle, power, tipX, tipY, elevation) {
    const R = PHYSICS.R;
    const G = PHYSICS.G;
    const speedCurve = Math.pow(Math.max(0.25, Math.min(1, power)), 1.35);
    const vCue = PHYSICS.MIN_SHOT_SPEED + speedCurve * (PHYSICS.MAX_SHOT_SPEED - PHYSICS.MIN_SHOT_SPEED);
    const phi = (elevation * Math.PI) / 180;
    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);
    const a = tipX;
    const b = tipY;
    const cDepth = Math.sqrt(Math.max(0.05, 1 - a * a - b * b));
    const squirt = Math.atan((2.5 * a * cDepth) / (1 + PHYSICS.MASS / PHYSICS.CUE_MASS + 2.5 * a * a)) * 0.24 * cosPhi;
    const launch = angle - squirt;
    const dirX = Math.cos(launch);
    const dirZ = Math.sin(launch);
    const v0 = vCue / (1 + 1.15 * (a * a + b * b));

    let x = cue.x;
    let z = cue.z;
    let vx = dirX * v0 * cosPhi;
    let vz = dirZ * v0 * cosPhi;
    const wRoll = (2.5 * b * v0) / R;
    const wMasse = (2.5 * a * v0 * sinPhi) / R;
    let wx = wRoll * dirZ + wMasse * dirX;
    let wz = -wRoll * dirX + wMasse * dirZ;

    const pts = [{ x, z }];
    const dt = 0.012;
    const maxSteps = 55;

    for (let k = 0; k < maxSteps; k++) {
      const ucx = vx + R * wz;
      const ucz = vz - R * wx;
      const slip = Math.hypot(ucx, ucz);
      if (slip > PHYSICS.SLIP_EPS) {
        const maxCh = 3.5 * PHYSICS.MU_SLIDE * G * dt;
        const fac = slip < maxCh ? slip / maxCh : 1;
        const dv = PHYSICS.MU_SLIDE * G * dt * fac;
        const dw = (2.5 * PHYSICS.MU_SLIDE * G * dt * fac) / R;
        vx -= (dv * ucx) / slip;
        vz -= (dv * ucz) / slip;
        wx += (dw * ucz) / slip;
        wz -= (dw * ucx) / slip;
      } else {
        const sp = Math.hypot(vx, vz);
        const dec = PHYSICS.MU_ROLL * G * dt;
        if (sp <= dec) break;
        const f = (sp - dec) / sp;
        vx *= f;
        vz *= f;
        wx = vz / R;
        wz = -vx / R;
      }

      x += vx * dt;
      z += vz * dt;
      pts.push({ x, z });

      // Stop curve preview if hitting rail or an object ball
      if (Math.abs(x) > TABLE.HALF_L - R || Math.abs(z) > TABLE.HALF_W - R) break;
      let hitObj = false;
      for (const ob of this.balls) {
        if (ob.id === 0 || ob.pocketed) continue;
        if (Math.hypot(x - ob.x, z - ob.z) < 2 * R) {
          hitObj = true;
          break;
        }
      }
      if (hitObj) break;
    }

    return pts.length > 2 ? pts : null;
  }

  getCueTelemetry() {
    const cue = this.getCueBall();
    if (!cue || cue.pocketed) {
      return { speed: 0, spinRpm: 0, state: '落袋' };
    }
    const speed = Math.hypot(cue.vx, cue.vz);
    const wMag = Math.hypot(cue.wx, cue.wy, cue.wz);
    const spinRpm = Math.round((wMag * 60) / (2 * Math.PI));
    const stateMap = { rest: '静止', sliding: '滑行/吃塞', rolling: '纯滚动', pocketed: '落袋' };
    return {
      speed,
      spinRpm,
      state: stateMap[cue.state] || '静止',
    };
  }
}
