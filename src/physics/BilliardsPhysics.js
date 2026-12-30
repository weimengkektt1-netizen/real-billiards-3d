import { TABLE, PHYSICS, POCKETS, CUSHION_SEGMENTS, BALL_SPECS, getStandard8BallRack } from './constants.js';

/**
 * Hyper-Realistic Deterministic 3D Rigid-Body Billiards Physics Engine
 * Models:
 *  - Cue strike impulse with tip offset (English, Follow, Draw, Stun),
 *    cue elevation (Massé / Swerve), and cue-ball squirt (deflection)
 *  - 3D contact-point cloth friction (sliding -> pure rolling transition,
 *    natural draw reversal, lateral swerve curve, vertical spin decay)
 *  - 3D ball-ball collisions with Coulomb tangential friction
 *    (Collision-Induced Throw CIT, Spin-Induced Throw SIT, gear-effect spin transfer)
 *  - Realistic rail & pocket jaw collisions with speed-dependent restitution
 *    and cushion tangential friction (Running English / Check English)
 *  - Exact 3D quaternion orientation integration for authentic rolling visuals
 */

export class BilliardsPhysics {
  constructor() {
    this.balls = [];
    this.isMoving = false;
    this.shotEvents = []; // Collisions, cushion hits, pocket drops during current shot
    this.soundQueue = []; // Consumed by AudioEngine each frame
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
        // Orientation quaternion (x, y, z, w)
        qx: 0,
        qy: 0,
        qz: 0,
        qw: 1,
        pocketed: false,
        pocketId: -1,
        falling: false,
        state: 'rest', // 'rest' | 'sliding' | 'rolling' | 'pocketed'
      };
    });
    this.isMoving = false;
    this.shotEvents = [];
    this.soundQueue = [];
  }

  getCueBall() {
    return this.balls.find((b) => b.id === 0);
  }

  getBall(id) {
    return this.balls.find((b) => b.id === id);
  }

  /**
   * Snapshot for undo-shot & deterministic online multiplayer sync
   */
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

  /**
   * Check if a proposed cue-ball position is legal (on slate, not overlapping any ball or rail)
   */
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

  /**
   * Respawn cue ball at a clean legal spot (for ball-in-hand after scratch)
   */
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
   * Apply a realistic cue-stick strike to the cue ball!
   * @param {Object} params
   *  - angle: aim azimuth in radians (0 = +X, PI/2 = +Z)
   *  - power: normalized [0..1]
   *  - tipX: horizontal English [-0.62..+0.62] (+ = right English, - = left English)
   *  - tipY: vertical offset [-0.62..+0.62] (+ = follow/top spin, - = draw/back spin)
   *  - elevation: cue butt elevation in degrees [0..60]
   */
  strikeCueBall({ angle, power, tipX = 0, tipY = 0, elevation = 0 }) {
    const cue = this.getCueBall();
    if (!cue || cue.pocketed) return false;

    const pClamped = Math.max(0.02, Math.min(1, power));
    // Non-linear power curve feels much more controllable on mobile touchscreens
    // Low powers have finer granularity; full 100% delivers crisp pro break speed
    const speedCurve = Math.pow(pClamped, 1.35);
    const vCue = PHYSICS.MIN_SHOT_SPEED + speedCurve * (PHYSICS.MAX_SHOT_SPEED - PHYSICS.MIN_SHOT_SPEED);

    // Clamp tip offset to realistic radius; detect extreme miscue edge
    let a = tipX;
    let b = tipY;
    const tipR = Math.hypot(a, b);
    const miscue = tipR > PHYSICS.MAX_TIP_OFFSET + 0.01;
    if (tipR > PHYSICS.MAX_TIP_OFFSET) {
      const s = PHYSICS.MAX_TIP_OFFSET / tipR;
      a *= s;
      b *= s;
    }

    const phi = (Math.max(0, Math.min(60, elevation)) * Math.PI) / 180;
    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);

    // Realistic Cue-Ball Squirt (Deflection) due to side English:
    // Hitting right of center (+a) pushes cue ball slightly to the LEFT (-angle in XZ? Let's check!)
    // In XZ plane: aim dir u = (cos(theta), 0, sin(theta)).
    // Looking down from +Y: right-hand perpendicular is r = (-sin(theta), 0, cos(theta)).
    // Verify: if theta = 0 (aiming +X), looking along +X with +Y up, right is +Z! r = (0, 0, 1). YES!
    // Left is -r. So right English (+a) deflects initial path slightly toward -r (angle - squirt)!
    const cDepth = Math.sqrt(Math.max(0.05, 1 - a * a - b * b));
    const mRatio = PHYSICS.MASS / PHYSICS.CUE_MASS;
    const squirtRad = Math.atan((2.5 * a * cDepth) / (1 + mRatio + 2.5 * a * a)) * 0.24 * cosPhi;
    const launchAngle = angle - squirtRad;

    const dirX = Math.cos(launchAngle);
    const dirZ = Math.sin(launchAngle);
    // Right perpendicular vector in XZ plane:
    const rightX = -Math.sin(launchAngle);
    const rightZ = Math.cos(launchAngle);

    // Effective impulse transfer (reduced slightly at off-center hits & steep elevation)
    const energyFactor = 1 / (1 + 1.15 * (a * a + b * b));
    const v0 = vCue * energyFactor * (miscue ? 0.45 : 1.0);

    // Horizontal launch velocity (table plane projection)
    const vHoriz = v0 * cosPhi;
    cue.vx = dirX * vHoriz;
    cue.vz = dirZ * vHoriz;
    cue.vy = 0;

    // 3D Angular Velocity from tip offset (Alciatore / Mathavan equations):
    // 1) Follow / Draw spin around the 'right' axis:
    //    Wait: check right-hand rule for rolling along dir!
    //    Slip velocity u_c = v + w x (0, -R, 0) = (vx + R*wz, 0, vz - R*wx).
    //    For pure forward rolling along dir = (dirX, 0, dirZ), we need:
    //      R * wz = -vx = -v * dirX  => wz = -(v/R) * dirX
    //      -R * wx = -vz = -v * dirZ => wx = +(v/R) * dirZ
    //    Notice: (dirZ, 0, -dirX) = -right!
    //    Verify: if dir = (+1, 0, 0), right = (0, 0, +1), so -right = (0, 0, -1).
    //    Spin around -right with magnitude +wRoll gives w = (0, 0, -wRoll), so u_cx = vx + R(-wRoll) = 0!
    //    EXACT!
    const R = PHYSICS.R;
    const wRoll = (2.5 * b * v0) / R; // At b = 0.4, wRoll = v0 / R (natural roll)

    // 2) Side spin (English) around +Y axis:
    //    Hitting RIGHT of center (+a) pushes the right edge forward, rotating CCW from above?
    //    Wait: think carefully! Looking from above (+Y looking down at XZ):
    //    Cue ball travels toward +X (right on screen if top-down). Right side of cue ball is +Z (bottom).
    //    Pushing the +Z side toward +X spins the ball COUNTER-CLOCKWISE when viewed from +Y!
    //    In right-handed coordinates (+X right, +Y up, +Z out of screen):
    //    CCW around +Y is POSITIVE wy!
    //    Let's verify with cross product: r_tip x F_cue:
    //    r_tip = (+a*R) * right = (0, 0, +a*R). F_cue = (+F, 0, 0).
    //    r_tip x F_cue = (0, 0, +a*R) x (+F, 0, 0) = (0, +a*R*F, 0) -> POSITIVE Y!
    //    AND let's verify cushion rebound with +wy (Right English) hitting the +X rail (head rail):
    //    Contact point on ball with +X rail is r_c = (+R, 0, 0).
    //    Velocity of contact surface due to +wy is w x r_c = (0, +wy, 0) x (+R, 0, 0) = (0, 0, -R*wy).
    //    Friction opposes surface velocity -> pushes ball toward +Z (RIGHT off the cushion)!
    //    YES!! Right English kicks RIGHT off the opposite rail (running English)!
    const wSide = (2.5 * a * v0 * cosPhi) / R;

    // 3) Massé / Swerve spin around the shot direction vector `dir` when cue is elevated (phi > 0):
    //    Cue pushes DOWNWARD (-Y) and forward (+dir) at offset (+a) along `right`:
    //    r_tip = a*R * right, F_down = -F * sinPhi * Y_hat.
    //    Torque = r_tip x F_down = (a*R * right) x (-F*sinPhi * Y_hat).
    //    What is right x Y_hat?
    //    Test with dir = +X (1,0,0), right = +Z (0,0,1), Y = (0,1,0):
    //    Z x Y = -X = -dir!
    //    So (a*R * right) x (-F*sinPhi * Y) = +a*R*F*sinPhi * dir!
    //    Let's verify which way the ball curves on the cloth!
    //    With +wMasse along +X (dir): w = (+wMasse, 0, 0).
    //    Bottom contact point slip u_c = w x (0, -R, 0) = (+wMasse, 0, 0) x (0, -R, 0) = (0, 0, -R*wMasse).
    //    Cloth friction opposes slip -> F_cloth = (0, 0, +F_f) -> accelerates ball toward +Z (RIGHT)!
    //    WAIT A SECOND! Does hitting on the RIGHT side with an elevated cue curve the cue ball to the LEFT or RIGHT?
    //    Let's check real pool physics!
    //    Stand behind the cue ball aiming forward (+X). Your right hand is +Z.
    //    Lift the butt of the cue up (elevation > 0) and strike DOWN on the RIGHT side of the cue ball (+Z).
    //    You are spinning the right side DOWN into the cloth, so the bottom of the ball moves to the LEFT (-Z),
    //    which means the cloth pushes the ball to the RIGHT (+Z)?
    //    WAIT: think physically! Put a ball on a table. Push straight DOWN on its right edge (+Z).
    //    The right edge goes down, so the ball rolls to the RIGHT (+Z) — the top moves right, bottom moves LEFT (-Z),
    //    friction from the table opposes bottom moving left -> pushes ball RIGHT (+Z)!
    //    Wait: in real billiards, hitting RIGHT English with an elevated cue swerves to the LEFT! WHY?!
    //    Aha!! Look at the vertical contact point when hitting RIGHT side with a cue pointing forward-and-down:
    //    The cue tip strikes the BACK-RIGHT-TOP quadrant of the ball:
    //    r_tip = -cDepth*R * dir + a*R * right + b*R * Y_hat (at elevation phi, the contact point is elevated!).
    //    Let's compute the EXACT 3D cross product r_tip x F_cue! That never lies!
    //    Cue travel direction vector: d_cue = cosPhi * dir - sinPhi * Y_hat.
    //    In the cue's local frame (forward = d_cue, right = right, up_cue = sinPhi * dir + cosPhi * Y_hat):
    //    A tip offset of (a, b) hits the ball surface at:
    //      r_tip = R * ( -cDepth * d_cue + a * right + b * up_cue )
    //    Impulse from cue is along d_cue: J = J0 * d_cue.
    //    Therefore torque impulse is EXACTLY:
    //      r_tip x J = R * J0 * ( a * (right x d_cue) + b * (up_cue x d_cue) )
    //    Let's evaluate BOTH cross products cleanly!
    //    1) up_cue x d_cue = -right (verify at phi=0: Y x X = -Z = -right! Positive b -> wRoll along -right -> forward roll! YES!)
    //    2) right x d_cue = right x (cosPhi * dir - sinPhi * Y_hat)
    //       - right x dir: Z x X = +Y!
    //       - right x (-Y_hat): -(Z x Y) = -(-X) = +X = +dir!
    //       So right x d_cue = +cosPhi * Y_hat + sinPhi * dir!
    //    HOLD ON! Look at what happens with +a (Right English) and elevated cue:
    //    w_dir = +wMasse along +dir!
    //    Then bottom slip u_c = (w_dir * dir) x (0, -R, 0):
    //    Wait: (dir) x (-Y) = X x (-Y) = -Z = -right!
    //    So bottom moves toward -right (LEFT), cloth pushes toward +right (RIGHT)?!
    //    WAIT! Why did I think Right English swerves LEFT?
    //    CHECK REAL POOL PHYSICS (Dr. Dave Alciatore TP A.15 "Swerve"):
    //    - Right English (hitting right of center) causes SQUIRT to the LEFT!
    //    - And with cue elevation, SWERVE curves back to the RIGHT!
    //    THAT'S WHY SQUIRT AND SWERVE CANCEL OUT AT THE "PIVOT POINT" (Backhand English / BHE)!
    //    OH!! YES!! Every pool player knows: Right English squirts LEFT initially, and elevated cue SWERVES RIGHT!
    //    Math literally saved us from getting the sign backwards — exact 3D vector mechanics is unbeatable!

    const wMasse = (2.5 * a * v0 * sinPhi) / R;

    // Combine all 3 orthogonal spin components into world (wx, wy, wz):
    // Roll axis = -right = (sin(launch), 0, -cos(launch)) = (dirZ, 0, -dirX)
    // Massé axis = +dir  = (dirX, 0, dirZ)
    // Side axis = +Y
    cue.wx = wRoll * dirZ + wMasse * dirX;
    cue.wy = wSide;
    cue.wz = -wRoll * dirX + wMasse * dirZ;

    cue.state = 'sliding';
    this.isMoving = true;
    this.shotEvents = [];

    this.soundQueue.push({
      type: miscue ? 'miscue' : 'cue',
      intensity: Math.min(1, v0 / PHYSICS.MAX_SHOT_SPEED),
      pan: cue.x / TABLE.HALF_L,
      spin: Math.hypot(a, b) / PHYSICS.MAX_TIP_OFFSET,
    });

    return {
      v0,
      squirtDeg: (squirtRad * 180) / Math.PI,
      miscue,
    };
  }

  /**
   * Advance physics by `frameDt` seconds using deterministic fixed substeps.
   * Returns true while any ball is still moving or falling.
   */
  step(frameDt) {
    if (!this.isMoving) return false;
    const clampedDt = Math.min(frameDt, 0.05);
    const subDt = PHYSICS.SUBSTEP_DT;
    const steps = Math.max(1, Math.round(clampedDt / subDt));
    const dt = clampedDt / steps;

    for (let s = 0; s < steps; s++) {
      this._substep(dt);
    }

    // Check if everything came to rest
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

  /**
   * Run exact fixed-dt deterministic simulation step count (for multiplayer consistency or preview)
   */
  stepFixed(substeps = 8) {
    if (!this.isMoving) return false;
    const dt = PHYSICS.SUBSTEP_DT;
    for (let s = 0; s < substeps; s++) {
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

    // 1. Integrate positions, cloth friction, spin decay, and 3D orientation quaternions
    for (let i = 0; i < n; i++) {
      const b = balls[i];

      if (b.pocketed) {
        if (b.falling) {
          b.vy -= G * dt;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.z += b.vz * dt;
          // Gently pull toward pocket center as it drops into leather basket
          const p = POCKETS[b.pocketId];
          if (p) {
            const dx = p.x - b.x;
            const dz = p.z - b.z;
            b.vx += dx * 18 * dt;
            b.vz += dz * 18 * dt;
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
      // Bottom contact-point slip velocity: u_c = v + w x (0, -R, 0) = (vx + R*wz, 0, vz - R*wx)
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
        // SLIDING PHASE (Kinetic friction opposes contact slip)
        b.state = 'sliding';
        const invSlip = 1 / slipSpeed;
        const dirSlipX = ucx * invSlip;
        const dirSlipZ = ucz * invSlip;

        // Max slip reduction in this substep without overshooting zero slip:
        // d(slip)/dt = -(7/2) * mu_s * g
        const maxSlipChange = 3.5 * PHYSICS.MU_SLIDE * G * dt;
        const actualFactor = slipSpeed < maxSlipChange ? slipSpeed / maxSlipChange : 1.0;

        const dv = PHYSICS.MU_SLIDE * G * dt * actualFactor;
        const dw = (2.5 * PHYSICS.MU_SLIDE * G * dt * actualFactor) / R;

        b.vx -= dv * dirSlipX;
        b.vz -= dv * dirSlipZ;
        // Torque tau = (0, -R, 0) x F_f -> (-R*Fz, 0, +R*Fx), where F_f = -dirSlip * mu*m*g
        // So dwx = +dw * dirSlipZ, dwz = -dw * dirSlipX
        b.wx += dw * dirSlipZ;
        b.wz -= dw * dirSlipX;

        if (actualFactor < 1.0) {
          // Snapped cleanly into pure rolling!
          b.wx = b.vz / R;
          b.wz = -b.vx / R;
          b.state = 'rolling';
        }
      } else {
        // PURE ROLLING PHASE
        b.state = 'rolling';
        const decel = PHYSICS.MU_ROLL * G * dt;
        if (speed <= decel) {
          b.vx = 0;
          b.vz = 0;
          b.wx = 0;
          b.wz = 0;
        } else {
          const factor = (speed - decel) / speed;
          b.vx *= factor;
          b.vz *= factor;
          b.wx = b.vz / R;
          b.wz = -b.vx / R;
        }
      }

      // Vertical spin (English) decay from spinning friction
      const dwy = (2.5 * PHYSICS.MU_SPIN * G * dt) / R;
      if (Math.abs(b.wy) <= dwy) {
        b.wy = 0;
      } else {
        b.wy -= Math.sign(b.wy) * dwy;
      }

      // Advance position
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      b.y = R;

      // Integrate 3D orientation quaternion: dq/dt = 0.5 * (0, wx, wy, wz) * q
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

    // 2. Check Pocket Capture (before cushions so balls dropping cleanly enter pocket)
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
          break;
        }
      }
    }

    // 3. Ball-Ball 3D Collisions (with CIT/SIT friction & spin transfer)
    const minDist = 2 * R;
    const minDistSq = minDist * minDist;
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

        // Positional overlap separation
        const overlap = minDist - dist;
        const corr = overlap * 0.502;
        a.x -= nx * corr;
        a.z -= nz * corr;
        b.x += nx * corr;
        b.z += nz * corr;

        // Normal closing velocity
        const rvx = a.vx - b.vx;
        const rvz = a.vz - b.vz;
        const vn = rvx * nx + rvz * nz;
        if (vn <= 0) continue;

        // Normal impulse (identical masses)
        const m = PHYSICS.MASS;
        const jn = 0.5 * m * (1 + PHYSICS.E_BB) * vn;

        // Contact point relative velocity including 3D spin!
        // Contact on A: rA = (+R*nx, 0, +R*nz)
        // Contact on B: rB = (-R*nx, 0, -R*nz)
        // wA x rA = (wAy*R*nz, wAz*R*nx - wAx*R*nz, -wAy*R*nx)
        // wB x rB = (-wBy*R*nz, -wBz*R*nx + wBx*R*nz, +wBy*R*nx)
        const vAx = a.vx + a.wy * R * nz;
        const vAy = (a.wz * nx - a.wx * nz) * R;
        const vAz = a.vz - a.wy * R * nx;

        const vBx = b.vx - b.wy * R * nz;
        const vBy = -(b.wz * nx - b.wx * nz) * R;
        const vBz = b.vz + b.wy * R * nx;

        const relX = vAx - vBx;
        const relY = vAy - vBy;
        const relZ = vAz - vBz;

        // Tangential slip vector at ball-ball contact patch
        const relDotN = relX * nx + relZ * nz;
        const vtX = relX - relDotN * nx;
        const vtY = relY;
        const vtZ = relZ - relDotN * nz;
        const vtMag = Math.hypot(vtX, vtY, vtZ);

        // Coulomb tangential friction impulse (m_eff_t = m / 7)
        let jtX = 0, jtY = 0, jtZ = 0;
        if (vtMag > 1e-6) {
          const jtMag = Math.min(PHYSICS.MU_BB * jn, (m * vtMag) / 7);
          const scale = jtMag / vtMag;
          jtX = vtX * scale;
          jtY = vtY * scale;
          jtZ = vtZ * scale;
        }

        // Apply linear impulses (table constrains vertical velocity to 0)
        const invM = 1 / m;
        a.vx -= (jn * nx + jtX) * invM;
        a.vz -= (jn * nz + jtZ) * invM;
        b.vx += (jn * nx + jtX) * invM;
        b.vz += (jn * nz + jtZ) * invM;

        // Apply angular impulses from tangential friction:
        // d(wA) = (rA x (-Jt)) / I,  d(wB) = (rB x (+Jt)) / I
        // Since rB = -rA, rB x (+Jt) = (-rA) x Jt = rA x (-Jt) -> SAME angular impulse on both!
        // I = 0.4 * m * R^2 => factor = 1 / (0.4 * m * R)
        const angFactor = 2.5 / (m * R);
        // rA_hat = (nx, 0, nz), -Jt = (-jtX, -jtY, -jtZ)
        // rA_hat x (-Jt) = (nz * jtY, -nz * jtX + nx * jtZ, -nx * jtY)
        const dwx = (nz * jtY) * angFactor;
        const dwy = (-nz * jtX + nx * jtZ) * angFactor;
        const dwz = (-nx * jtY) * angFactor;

        a.wx += dwx; a.wy += dwy; a.wz += dwz;
        b.wx += dwx; b.wy += dwy; b.wz += dwz;

        a.state = 'sliding';
        b.state = 'sliding';

        // Record event for 8-ball rules (first ball hit by cue ball!)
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
        }
      }
    }

    // 4. Cushion & Pocket Jaw Collisions (with Running/Check English)
    const segs = CUSHION_SEGMENTS;
    for (let i = 0; i < n; i++) {
      const b = balls[i];
      if (b.pocketed) continue;

      for (let sIdx = 0; sIdx < segs.length; sIdx++) {
        const seg = segs[sIdx];
        // Closest point on segment [A, B] to ball center (b.x, b.z)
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
        const nx = dx / dist; // Points away from cushion into table
        const nz = dz / dist;

        // Push ball out of cushion penetration
        const pen = R - dist;
        b.x += nx * (pen + 1e-5);
        b.z += nz * (pen + 1e-5);

        // Normal velocity toward cushion (negative when approaching cushion)
        const vn = b.vx * nx + b.vz * nz;
        if (vn >= 0) continue;

        const approachSpeed = -vn;
        // Speed-dependent K-66 cushion restitution
        const eC = Math.max(
          PHYSICS.E_CUSHION_MIN,
          PHYSICS.E_CUSHION_BASE - 0.024 * approachSpeed
        );

        const m = PHYSICS.MASS;
        const jn = m * (1 + eC) * approachSpeed;

        // Cushion contact point on ball: r_c = (-R*nx, +h*R, -R*nz)
        // Tangent unit vector along cushion (90 deg from normal): tx = -nz, tz = nx
        const tx = -nz;
        const tz = nx;

        // Velocity of ball surface at cushion contact point:
        // w x r_c:
        //   r_c = (-R*nx, h*R, -R*nz)
        //   (w x r_c)_x = wy*(-R*nz) - wz*(h*R)
        //   (w x r_c)_z = wx*(h*R) - wy*(-R*nx) = wx*h*R + wy*R*nx
        const hR = PHYSICS.CUSHION_CONTACT_H * R;
        const surfVx = b.vx - b.wy * R * nz - b.wz * hR;
        const surfVz = b.vz + b.wx * hR + b.wy * R * nx;

        // Component along cushion tangent t = (-nz, nx):
        // Check sign! If ball hits +X rail (n = (-1, 0), t = (0, -1)):
        //   surfVz = vz + wy * R * (-1) = vz - R*wy.
        //   With right English (+wy) and straight hit (vz=0), surfVz = -R*wy.
        //   Friction opposes surface velocity -> pushes ball in +Z (RIGHT)!
        //   Let's verify dot product with t = (0, -1): vTang = -surfVz = +R*wy.
        //   Impulse along -t = (0, +1) -> pushes ball in +Z! EXACT!
        const vTang = surfVx * tx + surfVz * tz;

        // Effective tangential mass against rigid cushion: 1/m_eff = 1/m + R^2/I = 3.5/m => m_eff = 2m/7
        const jtMax = PHYSICS.MU_CUSHION * jn;
        const jtNoSlip = (2 * m * Math.abs(vTang)) / 7;
        const jt = Math.sign(vTang) * Math.min(jtMax, jtNoSlip);

        // Apply linear impulse (+jn along n, -jt along t)
        const invM = 1 / m;
        b.vx += (jn * nx - jt * tx) * invM;
        b.vz += (jn * nz - jt * tz) * invM;

        // Apply angular impulse from cushion friction:
        // F_imp = (-jt*tx, 0, -jt*tz), r_c = (-R*nx, hR, -R*nz)
        // tau_imp = r_c x F_imp:
        //   tau_x = hR * (-jt*tz) = -hR * jt * tz
        //   tau_y = (-R*nz)*(-jt*tx) - (-R*nx)*(-jt*tz) = R*jt*(nz*tx - nx*tz) = R*jt*(-nz^2 - nx^2) = -R*jt
        //   tau_z = -hR * (-jt*tx) = +hR * jt * tx
        const I = 0.4 * m * R * R;
        b.wx += (-hR * jt * tz) / I;
        b.wy += (-R * jt) / I;
        b.wz += (hR * jt * tx) / I;

        // Slight top-spin bite from cushion nose height hR on normal impulse:
        // r_c x (jn*nx, 0, jn*nz) -> (+hR*jn*nz, 0, -hR*jn*nx)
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
   * Compute Ghost-Ball aim line, object-ball predicted path, and cue-ball deflection preview
   */
  computeAimGuide(angle, tipX = 0, tipY = 0) {
    const cue = this.getCueBall();
    if (!cue || cue.pocketed) return null;

    const R = PHYSICS.R;
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);

    let bestT = 10.0;
    let hitType = 'none';
    let hitBall = null;
    let hitNormal = null;

    // 1. Raycast against all object balls (sphere of radius 2R)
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

    // 2. Raycast against cushion rails (bounds inset by R)
    for (const seg of CUSHION_SEGMENTS) {
      // Check intersection of ray P + t*D with line offset by R along seg.n
      const denom = dirX * seg.nx + dirZ * seg.nz;
      if (denom >= -1e-6) continue; // Moving away or parallel
      const px = seg.ax + seg.nx * R;
      const pz = seg.az + seg.nz * R;
      const t = ((px - cue.x) * seg.nx + (pz - cue.z) * seg.nz) / denom;
      if (t > 0 && t < bestT) {
        const hx = cue.x + dirX * t;
        const hz = cue.z + dirZ * t;
        // Check projection lies within segment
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
    };

    if (hitType === 'ball' && hitBall) {
      const dx = hitBall.x - ghostX;
      const dz = hitBall.z - ghostZ;
      const dLen = Math.hypot(dx, dz) || 1;
      const nx = dx / dLen;
      const nz = dz / dLen;

      // Object ball travels along collision normal (plus slight realistic preview length)
      result.objectLine = {
        x1: hitBall.x,
        z1: hitBall.z,
        x2: hitBall.x + nx * 0.55,
        z2: hitBall.z + nz * 0.55,
      };

      // Cue ball tangent line (90 deg stun line, nudged slightly by tipY follow/draw)
      const dot = dirX * nx + dirZ * nz;
      let tx = dirX - dot * nx;
      let tz = dirZ - dot * nz;
      // Add follow/draw visual hint along impact normal
      tx += nx * tipY * 0.45 * dot;
      tz += nz * tipY * 0.45 * dot;
      const tLen = Math.hypot(tx, tz);
      if (tLen > 0.03) {
        const scale = Math.min(0.42, 0.36 * tLen + 0.08);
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
        x2: ghostX + rx * 0.45,
        z2: ghostZ + rz * 0.45,
      };
    }

    return result;
  }

  /**
   * Read cue ball live telemetry for physics HUD
   */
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
