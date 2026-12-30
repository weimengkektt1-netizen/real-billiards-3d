import { PHYSICS, POCKETS, TABLE } from '../physics/constants.js';

/**
 * Smart Physics-Aware 8-Ball & 9-Ball AI Opponent with 3 Difficulty Tiers:
 *  - 'easy':   新手 AI (noticeable aim variance, simple hits)
 *  - 'medium': 俱乐部 AI (solid cuts, occasional slight miss)
 *  - 'pro':    职业大师 AI (razor accuracy, bank-shot fallback, positional follow/draw!)
 */

const DIFF_CONFIG = {
  easy:   { jitter: 0.042, allowBank: false, useSpin: false },
  medium: { jitter: 0.017, allowBank: true,  useSpin: false },
  pro:    { jitter: 0.0045, allowBank: true, useSpin: true  },
};

export class PoolAI {
  constructor(difficulty = 'medium') {
    this.difficulty = difficulty;
  }

  setDifficulty(diff) {
    this.difficulty = DIFF_CONFIG[diff] ? diff : 'medium';
  }

  chooseCuePlacement(balls, rules, aiIndex) {
    const targets = balls.filter((b) => !b.pocketed && rules.isTargetLegal(aiIndex, b.id, balls));
    let bestPos = { x: TABLE.HEAD_STRING_X, z: 0 };
    let bestScore = -1e9;

    const R = PHYSICS.R;
    for (const t of targets) {
      for (const p of POCKETS) {
        const dx = p.x - t.x;
        const dz = p.z - t.z;
        const dTP = Math.hypot(dx, dz) || 1;
        for (const backDist of [0.34, 0.48, 0.24]) {
          const cx = t.x - (dx / dTP) * backDist;
          const cz = t.z - (dz / dTP) * backDist;

          if (rules.kitchenOnly && cx > TABLE.HEAD_STRING_X) continue;
          if (Math.abs(cx) > TABLE.HALF_L - R * 2 || Math.abs(cz) > TABLE.HALF_W - R * 2) continue;
          if (this._overlapsAny(cx, cz, balls)) continue;

          const pathBlocked = this._isPathBlocked(t.x, t.z, p.x, p.z, balls, [0, t.id]);
          const cueBlocked = this._isPathBlocked(cx, cz, t.x, t.z, balls, [0, t.id]);
          const score = (pathBlocked ? -120 : 60) + (cueBlocked ? -120 : 60) - dTP * 15;
          if (score > bestScore) {
            bestScore = score;
            bestPos = { x: cx, z: cz };
          }
        }
      }
    }
    return bestPos;
  }

  computeShot(balls, rules, aiIndex) {
    const cfg = DIFF_CONFIG[this.difficulty] || DIFF_CONFIG.medium;
    const cue = balls.find((b) => b.id === 0);
    if (!cue || cue.pocketed) return { angle: 0, power: 0.5, tipX: 0, tipY: 0, elevation: 0 };

    // Pro Break Shot
    if (rules.isBreakShot) {
      const apex = balls.find((b) => b.id === 1) || { x: TABLE.FOOT_SPOT_X, z: 0 };
      const angle = Math.atan2(apex.z - cue.z, apex.x - cue.x) + (Math.random() - 0.5) * cfg.jitter * 0.5;
      return { angle, power: 0.96, tipX: 0, tipY: 0.14, elevation: 0 };
    }

    const targets = balls.filter((b) => !b.pocketed && rules.isTargetLegal(aiIndex, b.id, balls));
    const R = PHYSICS.R;

    let bestShot = null;
    let bestScore = -1e9;

    // 1. Direct pocket shots
    for (const t of targets) {
      for (const p of POCKETS) {
        const tpX = p.x - t.x;
        const tpZ = p.z - t.z;
        const dTP = Math.hypot(tpX, tpZ);
        if (dTP < 0.02) continue;
        const uX = tpX / dTP;
        const uZ = tpZ / dTP;

        const gx = t.x - uX * (2 * R);
        const gz = t.z - uZ * (2 * R);

        const cgX = gx - cue.x;
        const cgZ = gz - cue.z;
        const dCG = Math.hypot(cgX, cgZ);
        if (dCG < 0.01) continue;
        const vX = cgX / dCG;
        const vZ = cgZ / dCG;

        const align = vX * uX + vZ * uZ;
        if (align < 0.25) continue;

        if (this._isPathBlocked(cue.x, cue.z, gx, gz, balls, [0, t.id])) continue;
        if (this._isPathBlocked(t.x, t.z, p.x, p.z, balls, [0, t.id])) continue;

        // Penalize risk of scratching straight into the same pocket on dead-straight shots
        const scratchPenalty = align > 0.96 && dTP < 0.55 ? 12 : 0;
        const score = align * 125 - (dCG + dTP) * 20 - scratchPenalty;
        if (score > bestScore) {
          bestScore = score;
          const angle = Math.atan2(cgZ, cgX);
          const distTotal = dCG + dTP;
          const power = Math.max(0.26, Math.min(0.76, 0.22 + distTotal * 0.17 + (1 - align) * 0.24));

          // Pro AI applies stun/draw to avoid scratching or hold center table!
          let tipY = 0.08;
          if (cfg.useSpin) {
            tipY = align > 0.93 ? -0.18 : align > 0.72 ? 0.16 : 0.04;
          }

          bestShot = {
            angle: angle + (Math.random() - 0.5) * cfg.jitter,
            power,
            tipX: 0,
            tipY,
            elevation: 0,
          };
        }
      }
    }

    // 2. Bank Shot Evaluation (mirrored pockets across long rails) when no easy direct shot!
    if (cfg.allowBank && (!bestShot || bestScore < 45)) {
      const railsZ = [-TABLE.HALF_W + R, TABLE.HALF_W - R];
      for (const t of targets) {
        for (const rz of railsZ) {
          for (const p of POCKETS) {
            // Mirror pocket across rail z = rz
            const mpX = p.x;
            const mpZ = 2 * rz - p.z;
            const tpX = mpX - t.x;
            const tpZ = mpZ - t.z;
            const dTP = Math.hypot(tpX, tpZ);
            if (dTP < 0.2) continue;
            const uX = tpX / dTP;
            const uZ = tpZ / dTP;

            const gx = t.x - uX * (2 * R);
            const gz = t.z - uZ * (2 * R);
            const cgX = gx - cue.x;
            const cgZ = gz - cue.z;
            const dCG = Math.hypot(cgX, cgZ);
            const vX = cgX / (dCG || 1);
            const vZ = cgZ / (dCG || 1);
            const align = vX * uX + vZ * uZ;
            if (align < 0.5) continue;
            if (this._isPathBlocked(cue.x, cue.z, gx, gz, balls, [0, t.id])) continue;

            const bankScore = align * 82 - (dCG + dTP) * 22;
            if (bankScore > bestScore) {
              bestScore = bankScore;
              bestShot = {
                angle: Math.atan2(cgZ, cgX) + (Math.random() - 0.5) * cfg.jitter * 1.1,
                power: Math.max(0.45, Math.min(0.78, 0.35 + (dCG + dTP) * 0.14)),
                tipX: 0,
                tipY: 0,
                elevation: 0,
              };
            }
          }
        }
      }
    }

    if (bestShot) return bestShot;

    // 3. Fallback: safe legal contact with closest legal target
    if (targets.length > 0) {
      targets.sort((a, b) => Math.hypot(a.x - cue.x, a.z - cue.z) - Math.hypot(b.x - cue.x, b.z - cue.z));
      const t = targets[0];
      return {
        angle: Math.atan2(t.z - cue.z, t.x - cue.x),
        power: 0.44,
        tipX: 0,
        tipY: 0,
        elevation: 0,
      };
    }

    return { angle: 0, power: 0.4, tipX: 0, tipY: 0, elevation: 0 };
  }

  _overlapsAny(x, z, balls) {
    const minD = PHYSICS.R * 2.15;
    for (const b of balls) {
      if (b.id === 0 || b.pocketed) continue;
      if (Math.hypot(x - b.x, z - b.z) < minD) return true;
    }
    return false;
  }

  _isPathBlocked(x1, z1, x2, z2, balls, ignoreIds) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) return false;
    const ux = dx / len;
    const uz = dz / len;
    const minClear = PHYSICS.R * 2.02;

    for (const b of balls) {
      if (b.pocketed || ignoreIds.includes(b.id)) continue;
      const px = b.x - x1;
      const pz = b.z - z1;
      const proj = px * ux + pz * uz;
      if (proj <= 0 || proj >= len) continue;
      const perp = Math.abs(px * (-uz) + pz * ux);
      if (perp < minClear) return true;
    }
    return false;
  }
}
