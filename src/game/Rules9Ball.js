import { TABLE, PHYSICS } from '../physics/constants.js';

/**
 * Standard WPA 9-Ball Match Rules Engine
 *  - Must strike the lowest-numbered remaining ball on the table FIRST
 *  - Pocketing any ball legally (including 9-ball combo/break!) keeps turn or wins if 9-ball drops!
 *  - Foul (scratch, no hit, wrong first ball, no rail after contact) -> Opponent gets Ball-in-Hand anywhere!
 *  - If 9-ball drops on a foul, 9-ball is re-spotted on the foot spot!
 */
export class Rules9Ball {
  constructor() {
    this.gameType = '9ball';
    this.reset(0);
  }

  reset(firstTurn = 0) {
    this.turn = firstTurn;
    this.groups = [null, null]; // Unused in 9-ball, kept for shared HUD interface
    this.isBreakShot = true;
    this.ballInHand = false;
    this.kitchenOnly = false;
    this.winner = null;
    this.winReason = '';
    this.lastSummary = '9 球开球局 · 必须先击中 1 号球';
  }

  exportState() {
    return {
      gameType: '9ball',
      turn: this.turn,
      groups: [null, null],
      isBreakShot: this.isBreakShot,
      ballInHand: this.ballInHand,
      kitchenOnly: this.kitchenOnly,
      winner: this.winner,
      winReason: this.winReason,
      lastSummary: this.lastSummary,
    };
  }

  importState(st) {
    this.turn = st.turn;
    this.groups = [null, null];
    this.isBreakShot = st.isBreakShot;
    this.ballInHand = st.ballInHand;
    this.kitchenOnly = st.kitchenOnly;
    this.winner = st.winner;
    this.winReason = st.winReason;
    this.lastSummary = st.lastSummary;
  }

  getLowestBallId(balls) {
    let lowest = Infinity;
    for (const b of balls) {
      if (b.id >= 1 && b.id <= 9 && !b.pocketed && b.id < lowest) {
        lowest = b.id;
      }
    }
    return lowest === Infinity ? null : lowest;
  }

  isTargetLegal(_playerIdx, ballId, balls) {
    return ballId === this.getLowestBallId(balls);
  }

  _respotNineBall(balls) {
    const nine = balls.find((b) => b.id === 9);
    if (!nine) return;
    let x = TABLE.FOOT_SPOT_X;
    const z = 0;
    const minD = PHYSICS.R * 2.08;
    // Shift gently toward foot rail if foot spot is occupied
    while (
      x < TABLE.HALF_L - PHYSICS.R * 1.5 &&
      balls.some((b) => b.id !== 9 && !b.pocketed && Math.hypot(b.x - x, b.z - z) < minD)
    ) {
      x += PHYSICS.R * 1.2;
    }
    nine.pocketed = false;
    nine.falling = false;
    nine.pocketId = -1;
    nine.x = x;
    nine.y = PHYSICS.R;
    nine.z = z;
    nine.vx = nine.vy = nine.vz = 0;
    nine.wx = nine.wy = nine.wz = 0;
    nine.state = 'rest';
  }

  evaluateShot(balls, shotEvents) {
    const shooter = this.turn;
    const opponent = 1 - shooter;

    const firstHitEv = shotEvents.find((e) => e.type === 'cue-hit');
    const firstHitId = firstHitEv ? firstHitEv.ballId : null;
    const pocketedIds = shotEvents.filter((e) => e.type === 'pocket').map((e) => e.ballId);
    const railBalls = new Set(shotEvents.filter((e) => e.type === 'cushion').map((e) => e.ballId));

    // Reconstruct the lowest ball BEFORE this shot (lowest among currently unpocketed + pocketed obj balls)
    let lowestBefore = Infinity;
    for (const b of balls) {
      if (b.id >= 1 && b.id <= 9) {
        if (!b.pocketed || pocketedIds.includes(b.id)) {
          if (b.id < lowestBefore) lowestBefore = b.id;
        }
      }
    }

    const scratched = pocketedIds.includes(0);
    const ninePocketed = pocketedIds.includes(9);
    const objPocketed = pocketedIds.filter((id) => id >= 1 && id <= 9);

    let foul = false;
    let foulReason = '';

    if (this.isBreakShot) {
      this.isBreakShot = false;
      if (scratched) {
        foul = true;
        foulReason = '开球母球落袋犯规';
      } else if (firstHitId !== 1) {
        foul = true;
        foulReason = '9球开球必须先击中 1 号球';
      } else if (objPocketed.length === 0 && railBalls.size < 4) {
        foul = true;
        foulReason = '开球不足4颗球碰库犯规';
      }
    } else {
      if (scratched) {
        foul = true;
        foulReason = '母球落袋 (洗袋犯规)';
      } else if (!firstHitId) {
        foul = true;
        foulReason = '未击中任何目标球';
      } else if (firstHitId !== lowestBefore) {
        foul = true;
        foulReason = `必须先击中最小号球 (${lowestBefore}号)`;
      } else if (objPocketed.length === 0 && railBalls.size === 0) {
        foul = true;
        foulReason = '击球后无进袋且无球碰库犯规';
      }
    }

    // 9-ball pocketed check!
    if (ninePocketed) {
      if (!foul) {
        this.winner = shooter;
        this.winReason = '合法打进 9 号金球，赢得本局胜利！';
        this.lastSummary = this.winReason;
        this.ballInHand = false;
        return this.exportState();
      } else {
        // Foul with 9-ball pocketed -> re-spot 9-ball!
        this._respotNineBall(balls);
      }
    }

    if (foul) {
      this.turn = opponent;
      this.ballInHand = true;
      this.kitchenOnly = false;
      this.lastSummary = `${foulReason}，对手获得全场自由球`;
      return this.exportState();
    }

    this.ballInHand = false;
    this.kitchenOnly = false;

    if (objPocketed.length > 0) {
      const nextLow = this.getLowestBallId(balls);
      this.lastSummary = `漂亮进袋！继续进攻 ${nextLow} 号球`;
    } else {
      this.turn = opponent;
      const nextLow = this.getLowestBallId(balls);
      this.lastSummary = `未进袋，换对手进攻 ${nextLow} 号球`;
    }

    return this.exportState();
  }
}
