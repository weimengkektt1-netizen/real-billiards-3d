import './styles.css';
import { BilliardsPhysics } from './physics/BilliardsPhysics.js';
import {
  BALL_SPECS,
  PHYSICS,
  getDrillRack,
  getStandard8BallRack,
  getStandard9BallRack,
} from './physics/constants.js';
import { BilliardsScene } from './scene/BilliardsScene.js';
import { AudioEngine } from './scene/AudioEngine.js';
import { Rules8Ball } from './game/Rules8Ball.js';
import { Rules9Ball } from './game/Rules9Ball.js';
import { PoolAI } from './game/PoolAI.js';
import { OnlineClient } from './net/OnlineClient.js';
import { AuthManager } from './auth/AuthManager.js';

function haptic(ms) {
  try {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(ms);
    }
  } catch {
    // Ignore unsupported devices
  }
}

/**
 * RealPool 3D — AAA Main Game Controller
 * Connects 480Hz 3D Rigid-Body Physics, Pool Hall 3D Scene + VFX, Physical-Modeling Audio,
 * 8-Ball & 9-Ball Rules, 3-Tier Smart AI, Mobile Touch Controls + Haptics, Slow-Mo Replay,
 * Chalk Durability Ritual, Supabase Email Auth & Cloud Stats, and Hybrid WS / WebRTC P2P Multiplayer.
 */
class RealPoolApp {
  constructor() {
    this.physics = new BilliardsPhysics();
    this.scene = new BilliardsScene(document.getElementById('canvas-container'));
    this.audio = new AudioEngine();
    this.rules = new Rules8Ball();
    this.ai = new PoolAI('medium');

    // Mode & Ruleset
    this.mode = 'lobby'; // 'lobby' | 'practice' | 'ai' | 'online'
    this.gameType = '8ball'; // '8ball' | '9ball'
    this.aiDifficulty = 'medium'; // 'easy' | 'medium' | 'pro'
    this.hasActiveGame = false;
    this.currentDrill = 'full8';

    // Aim, Spin, Chalk & Replay State
    this.aimAngle = 0;
    this.power = 0;
    this.tipX = 0;
    this.tipY = 0;
    this.elevation = 0;
    this.chalkLevel = 1.0; // [0..1]
    this.streakCount = 0;

    // Replay State
    this.lastShotRecord = null; // { preSnap, postSnap, shotPayload }
    this.isReplaying = false;

    // Visual & Practice State
    this.guideMode = 'short'; // 'off' | 'short' | 'full'
    this.showTelemetry = false;
    this.undoStack = [];
    this.ballInHand = false;
    this.bihKitchenOnly = false;
    this.bihValid = true;
    this.wasMoving = false;
    this.pendingAI = false;

    // Online State
    this.localName = localStorage.getItem('realpool_name') || `球手${Math.floor(100 + Math.random() * 899)}`;
    this.playerNames = [this.localName, '对手'];
    this.localPlayerIdx = 0;
    this.remoteShotInFlight = false;
    this.online = new OnlineClient({
      onMessage: (msg) => this._handleOnlineMessage(msg),
      onConnectionChange: (ok) => {
        if (!ok && this.mode === 'online') {
          this.showToast('联机连接已断开');
        }
      },
    });

    // Email Auth & Cloud Profile
    this.auth = new AuthManager({
      onAuthChange: ({ user, profile }) => this._syncAuthUI(user, profile),
      onPasswordRecovery: () => this._openAuthModal('recovery'),
    });

    this._bindDom();
    this._bindTouchControls();
    this._bindMenuControls();
    this._bindCustomizeControls();
    this._bindAuthControls();
    this._bindFullscreen();
    this.auth.init();
    this._checkUrlRoomInvite();

    this.scene.syncBallMeshes(this.physics.balls);
    this.lastTime = performance.now();
    this._loop(this.lastTime);
  }

  _bindDom() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      hudTop: $('hud-top'),
      telemetryBar: $('telemetry-bar'),
      telSpeed: $('tel-speed'),
      telSpin: $('tel-spin'),
      telElev: $('tel-elev'),
      telState: $('tel-state'),
      calloutBanner: $('callout-banner'),
      replayBanner: $('replay-banner'),
      practiceTools: $('practice-tools'),
      onlineChatBar: $('online-chat-bar'),
      powerWrap: $('power-control-wrap'),
      powerTrack: $('power-track'),
      powerFill: $('power-fill'),
      powerHandle: $('power-cue-handle'),
      powerReadout: $('power-readout'),
      powerCancelZone: $('power-cancel-zone'),
      rightWrap: $('right-controls-wrap'),
      fineAimWheel: $('fine-aim-wheel'),
      fineAimTicks: $('fine-aim-ticks'),
      btnAimMicroLeft: $('btn-aim-micro-left'),
      btnAimMicroRight: $('btn-aim-micro-right'),
      spinBtn: $('btn-spin-open'),
      spinDotPreview: $('spin-dot-preview'),
      spinBtnLabel: $('spin-btn-label'),
      bihBanner: $('bih-banner'),
      bihText: $('bih-text'),
      bihConfirm: $('btn-bih-confirm'),

      // Top HUD
      btnMenu: $('btn-menu'),
      btnCamera: $('btn-camera'),
      cameraLabel: $('camera-label'),
      btnCustomizeHud: $('btn-customize-hud'),
      cueHeightWrap: $('cue-height-wrap'),
      cueHeightSlider: $('cue-height-slider'),
      cueHeightVal: $('cue-height-val'),
      btnCamUp: $('btn-cam-up'),
      btnCamDown: $('btn-cam-down'),
      btnSound: $('btn-sound'),
      iconSoundOn: $('icon-sound-on'),
      iconSoundOff: $('icon-sound-off'),
      btnFullscreen: $('btn-fullscreen'),
      iconFsEnter: $('icon-fs-enter'),
      iconFsExit: $('icon-fs-exit'),
      matchStatus: $('match-status'),
      roomCodePill: $('room-code-pill'),
      hudRoomCode: $('hud-room-code'),
      btnCopyRoom: $('btn-copy-room'),
      playerACard: $('player-a-card'),
      playerAName: $('player-a-name'),
      playerAGroup: $('player-a-group'),
      playerABalls: $('player-a-balls'),
      playerBCard: $('player-b-card'),
      playerBName: $('player-b-name'),
      playerBGroup: $('player-b-group'),
      playerBBalls: $('player-b-balls'),

      // Practice & Match Bottom Tools
      btnUndoShot: $('btn-undo-shot'),
      btnReplayShot: $('btn-replay-shot'),
      btnReplayAi: $('btn-replay-ai'),
      btnChalkPractice: $('btn-chalk-practice'),
      btnChalkMatch: $('btn-chalk-match'),
      btnPlaceCue: $('btn-place-cue'),
      btnGuideMode: $('btn-guide-mode'),
      btnDrillMenu: $('btn-drill-menu'),
      btnTelemetryToggle: $('btn-telemetry-toggle'),

      // Spin Modal
      spinModal: $('spin-modal'),
      spinPad: $('spin-pad'),
      spinDot: $('spin-dot'),
      spinValX: $('spin-val-x'),
      spinValY: $('spin-val-y'),
      elevSlider: $('elev-slider'),
      elevVal: $('elev-val'),
      btnSpinReset: $('btn-spin-reset'),
      btnSpinApply: $('btn-spin-apply'),
      btnSpinClose: $('btn-spin-close'),

      // Drill Modal
      drillModal: $('drill-modal'),
      btnDrillClose: $('btn-drill-close'),

      // Customize Modal
      customizeModal: $('customize-modal'),
      btnOpenCustomize: $('btn-open-customize'),
      btnCustomizeClose: $('btn-customize-close'),
      btnCustomizeDone: $('btn-customize-done'),
      clothThemeGrid: $('cloth-theme-grid'),
      cueStyleGrid: $('cue-style-grid'),

      // Lobby & Overlays
      lobbyOverlay: $('lobby-overlay'),
      inputNickname: $('input-nickname'),
      segRuleset: $('seg-ruleset'),
      segAiDiff: $('seg-ai-diff'),
      aiModeSub: $('ai-mode-sub'),
      onlineRuleTag: $('online-rule-tag'),
      btnModePractice: $('btn-mode-practice'),
      btnModeAI: $('btn-mode-ai'),
      btnOnlineCreate: $('btn-online-create'),
      btnOnlineQuick: $('btn-online-quick'),
      inputRoomCode: $('input-room-code'),
      btnOnlineJoin: $('btn-online-join'),
      onlineStatusText: $('online-status-text'),
      btnLobbyFullscreen: $('btn-lobby-fullscreen'),
      btnResumeGame: $('btn-resume-game'),

      waitingOverlay: $('waiting-overlay'),
      waitingTitle: $('waiting-title'),
      waitingRoomBox: $('waiting-room-box'),
      waitingCodeDisplay: $('waiting-code-display'),
      btnWaitingCopy: $('btn-waiting-copy'),
      btnWaitingCancel: $('btn-waiting-cancel'),

      gameoverOverlay: $('gameover-overlay'),
      gameoverIcon: $('gameover-icon'),
      gameoverTitle: $('gameover-title'),
      gameoverReason: $('gameover-reason'),
      btnRematch: $('btn-rematch'),
      btnGameoverMenu: $('btn-gameover-menu'),

      // Auth & Profile DOM
      accountGuestView: $('account-guest-view'),
      accountUserView: $('account-user-view'),
      accountAvatarChar: $('account-avatar-char'),
      accountDisplayName: $('account-display-name'),
      accountDisplayEmail: $('account-display-email'),
      accountStatsBadge: $('account-stats-badge'),
      btnOpenAuth: $('btn-open-auth'),
      btnOpenProfile: $('btn-open-profile'),
      btnQuickLogout: $('btn-quick-logout'),

      authModal: $('auth-modal'),
      authModalTitle: $('auth-modal-title'),
      authTabs: $('auth-tabs'),
      btnAuthClose: $('btn-auth-close'),
      formAuthLogin: $('form-auth-login'),
      loginEmail: $('login-email'),
      loginPassword: $('login-password'),
      btnLoginSubmit: $('btn-login-submit'),
      btnGoForgot: $('btn-go-forgot'),
      btnResendConfirm: $('btn-resend-confirm'),
      formAuthRegister: $('form-auth-register'),
      regNickname: $('reg-nickname'),
      regEmail: $('reg-email'),
      regPassword: $('reg-password'),
      btnRegisterSubmit: $('btn-register-submit'),
      formAuthOtp: $('form-auth-otp'),
      otpEmail: $('otp-email'),
      otpCode: $('otp-code'),
      btnSendOtp: $('btn-send-otp'),
      btnOtpSubmit: $('btn-otp-submit'),
      formAuthForgot: $('form-auth-forgot'),
      forgotEmail: $('forgot-email'),
      btnForgotSubmit: $('btn-forgot-submit'),
      btnBackLogin: $('btn-back-login'),
      formAuthRecovery: $('form-auth-recovery'),
      recoveryPassword: $('recovery-password'),
      btnRecoverySubmit: $('btn-recovery-submit'),
      authFeedback: $('auth-feedback'),

      profileModal: $('profile-modal'),
      btnProfileClose: $('btn-profile-close'),
      btnProfileDone: $('btn-profile-done'),
      btnProfileLogout: $('btn-profile-logout'),
      profileAvatar: $('profile-avatar'),
      profileEmailText: $('profile-email-text'),
      profileNickInput: $('profile-nick-input'),
      btnProfileSaveNick: $('btn-profile-save-nick'),
      statTotal: $('stat-total'),
      statWins: $('stat-wins'),
      statLosses: $('stat-losses'),
      statRate: $('stat-rate'),
      profileMatchList: $('profile-match-list'),

      toast: $('toast-banner'),
    };

    this.el.inputNickname.value = this.localName;
  }

  _canControlNow() {
    if (this.isReplaying || this.physics.isMoving || this.scene.strikeAnim.active) return false;
    if (this.mode === 'practice') return true;
    if (this.mode === 'ai') return this.rules.winner === null && this.rules.turn === 0;
    if (this.mode === 'online') return this.rules.winner === null && this.rules.turn === this.localPlayerIdx;
    return false;
  }

  /* ======================== TOUCH & POINTER CONTROLS ======================== */

  _bindTouchControls() {
    const canvas = this.scene.renderer.domElement;
    let draggingCanvas = false;
    let dragMovedDist = 0;
    let lastClientX = 0;
    let lastClientY = 0;
    let lastTablePt = null;
    let dragMode = null;
    let dragOriginX = 0;
    let dragOriginY = 0;

    const unlockAudio = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlockAudio, { passive: true });

    canvas.addEventListener('pointerdown', (e) => {
      if (!this._canControlNow()) return;
      canvas.setPointerCapture(e.pointerId);
      draggingCanvas = true;
      dragMovedDist = 0;
      dragMode = null;
      dragOriginX = e.clientX;
      dragOriginY = e.clientY;
      lastClientX = e.clientX;
      lastClientY = e.clientY;

      const pt = this.scene.screenToTablePoint(e.clientX, e.clientY);
      lastTablePt = pt;

      if (this.ballInHand && pt) {
        this._moveCueBallInHand(pt.x, pt.z);
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!draggingCanvas || !this._canControlNow()) return;

      const dx = e.clientX - lastClientX;
      const dy = e.clientY - lastClientY;
      dragMovedDist += Math.hypot(dx, dy);

      if (this.ballInHand) {
        const pt = this.scene.screenToTablePoint(e.clientX, e.clientY);
        if (pt) this._moveCueBallInHand(pt.x, pt.z);
        return;
      }

      if (this.scene.cameraMode === 'top') {
        const pt = this.scene.screenToTablePoint(e.clientX, e.clientY);
        const cue = this.physics.getCueBall();
        if (pt && lastTablePt && cue && !cue.pocketed) {
          const prevA = Math.atan2(lastTablePt.z - cue.z, lastTablePt.x - cue.x);
          const currA = Math.atan2(pt.z - cue.z, pt.x - cue.x);
          let delta = currA - prevA;
          while (delta > Math.PI) delta -= Math.PI * 2;
          while (delta < -Math.PI) delta += Math.PI * 2;
          this.aimAngle += delta;
          lastTablePt = pt;
          this._emitOnlineAim();
        }
      } else {
        lastClientX = e.clientX;
        lastClientY = e.clientY;

        if (!dragMode) {
          const totalX = Math.abs(e.clientX - dragOriginX);
          const totalY = Math.abs(e.clientY - dragOriginY);
          if (totalY > 14 && totalY > totalX * 1.65) {
            dragMode = 'height';
          } else if (totalX > 6) {
            dragMode = 'aim';
          }
        }

        if (dragMode === 'height') {
          this._setCueCameraHeight(this.scene.cueHeightFactor + dy * 0.0042);
        } else {
          // Velocity-sensitive precision aiming (slow drag = fine precision!)
          const speedScale = Math.abs(dx) > 12 ? 0.0052 : Math.abs(dx) < 3 ? 0.0020 : 0.0032;
          this.aimAngle += dx * speedScale;
          this._emitOnlineAim();
        }
      }
    });

    const endCanvasDrag = (e) => {
      if (draggingCanvas && dragMovedDist < 9 && !this.ballInHand && this.scene.cameraMode === 'top' && this._canControlNow()) {
        // Quick tap on an object ball in Top-Down View snaps aim straight to that ball!
        const pt = this.scene.screenToTablePoint(e.clientX, e.clientY);
        const cue = this.physics.getCueBall();
        if (pt && cue && !cue.pocketed) {
          let tappedBall = null;
          let bestD = PHYSICS.R * 3.4;
          for (const b of this.physics.balls) {
            if (b.id === 0 || b.pocketed) continue;
            const d = Math.hypot(b.x - pt.x, b.z - pt.z);
            if (d < bestD) {
              bestD = d;
              tappedBall = b;
            }
          }
          if (tappedBall) {
            this.aimAngle = Math.atan2(tappedBall.z - cue.z, tappedBall.x - cue.x);
            this._emitOnlineAim();
            haptic(5);
          }
        }
      }
      draggingCanvas = false;
      lastTablePt = null;
    };
    canvas.addEventListener('pointerup', endCanvasDrag);
    canvas.addEventListener('pointercancel', () => {
      draggingCanvas = false;
      lastTablePt = null;
    });

    canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this._canControlNow() || this.ballInHand) return;
        e.preventDefault();
        this.aimAngle += Math.sign(e.deltaY) * 0.006;
        this._emitOnlineAim();
      },
      { passive: false }
    );

    // 2. Fine-Tune Aim Wheel + Micro Step Buttons (Right Edge)
    let fineDragging = false;
    let fineLastY = 0;
    let tickOffset = 0;

    this.el.fineAimWheel.addEventListener('pointerdown', (e) => {
      if (!this._canControlNow() || this.ballInHand) return;
      e.stopPropagation();
      this.el.fineAimWheel.setPointerCapture(e.pointerId);
      fineDragging = true;
      fineLastY = e.clientY;
    });

    this.el.fineAimWheel.addEventListener('pointermove', (e) => {
      if (!fineDragging || !this._canControlNow()) return;
      const dy = e.clientY - fineLastY;
      fineLastY = e.clientY;
      this.aimAngle += dy * 0.00105;
      tickOffset = (tickOffset + dy) % 24;
      this.el.fineAimTicks.style.backgroundPosition = `center ${tickOffset}px`;
      this._emitOnlineAim();
    });

    const endFine = () => { fineDragging = false; };
    this.el.fineAimWheel.addEventListener('pointerup', endFine);
    this.el.fineAimWheel.addEventListener('pointercancel', endFine);

    const microStep = (dir) => {
      if (!this._canControlNow() || this.ballInHand) return;
      this.aimAngle += dir * 0.0021; // ~0.12 degree precision nudge!
      haptic(4);
      this._emitOnlineAim();
    };
    this.el.btnAimMicroLeft.addEventListener('click', () => microStep(-1));
    this.el.btnAimMicroRight.addEventListener('click', () => microStep(1));

    // 3. Left Power Cue Pull-Back Track (with Haptic & Acoustic Tension Ticks!)
    let powerDragging = false;
    let powerStartY = 0;
    let lastPowerTier = 0;

    const updatePowerVisual = (p) => {
      this.power = Math.max(0, Math.min(1, p));
      const pct = Math.round(this.power * 100);
      this.el.powerFill.style.height = `${pct}%`;
      const trackH = this.el.powerTrack.clientHeight || 220;
      const travel = Math.max(40, trackH - 72);
      this.el.powerHandle.style.top = `${10 + this.power * travel}px`;

      const vEst =
        this.power < 0.04
          ? 0
          : PHYSICS.MIN_SHOT_SPEED +
            Math.pow(this.power, 1.35) * (PHYSICS.MAX_SHOT_SPEED - PHYSICS.MIN_SHOT_SPEED);
      this.el.powerReadout.textContent = !powerDragging
        ? '0%'
        : pct < 4
        ? '取消'
        : `${pct}% · ${vEst.toFixed(1)}m/s`;
      this.el.powerCancelZone.classList.toggle('cancelling', powerDragging && this.power < 0.04);

      if (powerDragging) {
        const tier = Math.floor(pct / 25);
        if (tier !== lastPowerTier && tier > 0) {
          lastPowerTier = tier;
          haptic(tier === 4 ? 12 : 5);
          this.audio.play({ type: 'tick', intensity: tier * 0.25 });
        } else if (tier === 0) {
          lastPowerTier = 0;
        }
      }
    };

    this.el.powerTrack.addEventListener('pointerdown', (e) => {
      if (!this._canControlNow() || this.ballInHand) return;
      e.stopPropagation();
      this.el.powerTrack.setPointerCapture(e.pointerId);
      powerDragging = true;
      lastPowerTier = 0;
      powerStartY = e.clientY;
      updatePowerVisual(0);
    });

    this.el.powerTrack.addEventListener('pointermove', (e) => {
      if (!powerDragging || !this._canControlNow()) return;
      const dy = e.clientY - powerStartY;
      const maxDrag = Math.max(120, (this.el.powerTrack.clientHeight || 220) * 0.82);
      updatePowerVisual(Math.max(0, Math.min(1, dy / maxDrag)));
      this._emitOnlineAim();
    });

    const releasePower = () => {
      if (!powerDragging) return;
      powerDragging = false;
      const shotPower = this.power;
      updatePowerVisual(0);
      if (shotPower >= 0.04 && this._canControlNow() && !this.ballInHand) {
        haptic(14);
        this._executeLocalShot(shotPower);
      } else {
        this._emitOnlineAim();
      }
    };
    this.el.powerTrack.addEventListener('pointerup', releasePower);
    this.el.powerTrack.addEventListener('pointercancel', () => {
      powerDragging = false;
      updatePowerVisual(0);
    });

    // 4. Spin & Elevation Selector Pad
    let spinDragging = false;
    const setSpinFromPointer = (e) => {
      const rect = this.el.spinPad.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = rect.width * 0.5;
      let nx = (e.clientX - cx) / maxR;
      let ny = -(e.clientY - cy) / maxR;
      const mag = Math.hypot(nx, ny);
      const lim = PHYSICS.MAX_TIP_OFFSET;
      if (mag > lim) {
        nx = (nx / mag) * lim;
        ny = (ny / mag) * lim;
      }
      this.tipX = nx;
      this.tipY = ny;
      this._refreshSpinUI();
      this._emitOnlineAim();
    };

    this.el.spinPad.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.el.spinPad.setPointerCapture(e.pointerId);
      spinDragging = true;
      setSpinFromPointer(e);
    });
    this.el.spinPad.addEventListener('pointermove', (e) => {
      if (!spinDragging) return;
      setSpinFromPointer(e);
    });
    const endSpinDrag = () => { spinDragging = false; };
    this.el.spinPad.addEventListener('pointerup', endSpinDrag);
    this.el.spinPad.addEventListener('pointercancel', endSpinDrag);

    this.el.elevSlider.addEventListener('input', () => {
      this.elevation = Number(this.el.elevSlider.value);
      this._refreshSpinUI();
      this._emitOnlineAim();
    });

    // Desktop keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === 'v' || e.key === 'V') {
        this._toggleCamera();
      } else if (e.key === 'f' || e.key === 'F') {
        this._toggleFullscreen();
      } else if (e.key === 'c' || e.key === 'C') {
        if (this.mode !== 'lobby') this._applyChalk();
      } else if (e.key === 'ArrowLeft' && this._canControlNow()) {
        this.aimAngle -= e.shiftKey ? 0.003 : 0.022;
        this._emitOnlineAim();
      } else if (e.key === 'ArrowRight' && this._canControlNow()) {
        this.aimAngle += e.shiftKey ? 0.003 : 0.022;
        this._emitOnlineAim();
      } else if ((e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') && this.scene.cameraMode === 'cue') {
        this._setCueCameraHeight(this.scene.cueHeightFactor + 0.1);
      } else if ((e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') && this.scene.cameraMode === 'cue') {
        this._setCueCameraHeight(this.scene.cueHeightFactor - 0.1);
      }
    });
  }

  _bindMenuControls() {
    this.el.inputNickname.addEventListener('change', () => {
      const val = this.el.inputNickname.value.trim();
      if (val) {
        this.localName = val.slice(0, 14);
        localStorage.setItem('realpool_name', this.localName);
      }
    });

    // 8-Ball / 9-Ball ruleset segmented switch
    const refreshLobbyLabels = () => {
      const ruleName = this.gameType === '9ball' ? '9 球' : '8 球';
      const diffName = { easy: '新手 AI', medium: '俱乐部 AI', pro: '职业大师 AI' }[this.aiDifficulty];
      this.el.aiModeSub.textContent = `${ruleName} vs ${diffName}`;
      this.el.onlineRuleTag.textContent = `${ruleName}对战`;
    };

    this.el.segRuleset.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.gameType = btn.getAttribute('data-rule') === '9ball' ? '9ball' : '8ball';
        this.el.segRuleset.querySelectorAll('.seg-btn').forEach((b) =>
          b.classList.toggle('active', b === btn)
        );
        refreshLobbyLabels();
      });
    });

    this.el.segAiDiff.querySelectorAll('.diff-pill').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.aiDifficulty = btn.getAttribute('data-diff') || 'medium';
        this.ai.setDifficulty(this.aiDifficulty);
        this.el.segAiDiff.querySelectorAll('.diff-pill').forEach((b) =>
          b.classList.toggle('active', b === btn)
        );
        refreshLobbyLabels();
      });
    });

    this.el.btnModePractice.addEventListener('click', () =>
      this.startPractice(this.gameType === '9ball' ? 'full9' : 'full8')
    );
    this.el.btnModeAI.addEventListener('click', () => this.startAIMatch());

    this.el.btnOnlineCreate.addEventListener('click', async () => {
      this._saveNickname();
      this.el.onlineStatusText.textContent = '正在创建联机房间...';
      try {
        await this.online.createRoom(this.localName, this.gameType);
        this.el.onlineStatusText.textContent = '';
      } catch (err) {
        this.el.onlineStatusText.textContent = err.message;
      }
    });

    this.el.btnOnlineQuick.addEventListener('click', async () => {
      this._saveNickname();
      this.el.onlineStatusText.textContent = '正在匹配在线对手...';
      try {
        await this.online.quickMatch(this.localName, this.gameType);
        this.el.onlineStatusText.textContent = '';
      } catch (err) {
        this.el.onlineStatusText.textContent = err.message;
      }
    });

    this.el.btnOnlineJoin.addEventListener('click', async () => {
      this._saveNickname();
      const code = this.el.inputRoomCode.value.trim().toUpperCase();
      if (code.length < 4) {
        this.el.onlineStatusText.textContent = '请输入正确的 6 位房间号';
        return;
      }
      this.el.onlineStatusText.textContent = `正在加入房间 ${code}...`;
      try {
        await this.online.joinRoom(code, this.localName);
        this.el.onlineStatusText.textContent = '';
      } catch (err) {
        this.el.onlineStatusText.textContent = err.message;
      }
    });

    this.el.btnResumeGame.addEventListener('click', () => {
      this.el.lobbyOverlay.classList.add('hidden');
    });

    this.el.btnMenu.addEventListener('click', () => {
      this.el.btnResumeGame.classList.toggle('hidden', !this.hasActiveGame);
      this.el.lobbyOverlay.classList.remove('hidden');
    });

    this.el.btnCamera.addEventListener('click', () => this._toggleCamera());
    this.el.cueHeightSlider.addEventListener('input', () => {
      this._setCueCameraHeight(Number(this.el.cueHeightSlider.value) / 100);
    });
    this.el.btnCamUp.addEventListener('click', () => {
      this._setCueCameraHeight(this.scene.cueHeightFactor + 0.2);
    });
    this.el.btnCamDown.addEventListener('click', () => {
      this._setCueCameraHeight(this.scene.cueHeightFactor - 0.2);
    });
    this.el.btnSound.addEventListener('click', () => {
      this.audio.unlock();
      const on = this.audio.toggle();
      this.el.iconSoundOn.classList.toggle('hidden', !on);
      this.el.iconSoundOff.classList.toggle('hidden', on);
      this.showToast(on ? '音效已开启' : '音效已静音');
    });

    // Chalk ritual buttons
    this.el.btnChalkPractice.addEventListener('click', () => this._applyChalk());
    this.el.btnChalkMatch.addEventListener('click', () => this._applyChalk());

    // Slow-Mo Replay buttons
    this.el.btnReplayShot.addEventListener('click', () => this._startSlowMoReplay());
    this.el.btnReplayAi.addEventListener('click', () => this._startSlowMoReplay());
    this.el.replayBanner.addEventListener('click', () => this._finishReplay());

    // Spin modal
    this.el.spinBtn.addEventListener('click', () => {
      this._refreshSpinUI();
      this.el.spinModal.classList.remove('hidden');
    });
    const closeSpin = () => this.el.spinModal.classList.add('hidden');
    this.el.btnSpinClose.addEventListener('click', closeSpin);
    this.el.btnSpinApply.addEventListener('click', closeSpin);
    this.el.btnSpinReset.addEventListener('click', () => {
      this.tipX = 0;
      this.tipY = 0;
      this.elevation = 0;
      this.el.elevSlider.value = '0';
      this._refreshSpinUI();
      this._emitOnlineAim();
    });

    // Ball-in-hand confirm
    this.el.bihConfirm.addEventListener('click', () => {
      if (!this.ballInHand) return;
      if (!this.bihValid) {
        this.showToast('当前位置重叠或越界，请拖到绿色合法区域');
        return;
      }
      const cue = this.physics.getCueBall();
      this.ballInHand = false;
      this.rules.ballInHand = false;
      this.el.bihBanner.classList.add('hidden');
      if (this.mode === 'online' && cue) {
        this.online.sendCuePlace(cue.x, cue.z, true);
      }
      this._updateControlVisibility();
    });

    // Practice Tools
    this.el.btnUndoShot.addEventListener('click', () => {
      if (this.mode !== 'practice' || this.physics.isMoving || this.isReplaying) return;
      const prev = this.undoStack.pop();
      if (!prev) {
        this.showToast('没有可悔杆的记录');
        return;
      }
      this.physics.loadSnapshot(prev.snap);
      this.aimAngle = prev.aimAngle;
      this.tipX = prev.tipX;
      this.tipY = prev.tipY;
      this.elevation = prev.elevation;
      this.el.elevSlider.value = String(this.elevation);
      this._refreshSpinUI();
      this.showToast('已撤回上一杆');
    });

    this.el.btnPlaceCue.addEventListener('click', () => {
      if (this.mode !== 'practice' || this.physics.isMoving || this.isReplaying) return;
      const cue = this.physics.getCueBall();
      if (cue && cue.pocketed) this.physics.respawnCueBall(false);
      this.ballInHand = !this.ballInHand;
      this.bihKitchenOnly = false;
      this.bihValid = true;
      this.el.bihBanner.classList.toggle('hidden', !this.ballInHand);
      this.el.bihText.textContent = '自由摆球：拖动桌面上的白色母球，完成后点击确认';
      this._updateControlVisibility();
    });

    this.el.btnGuideMode.addEventListener('click', () => {
      const order = ['short', 'full', 'off'];
      const labels = { short: '辅助: 真实短线', full: '辅助: 完整轨迹', off: '辅助: 关闭(纯手瞄)' };
      this.guideMode = order[(order.indexOf(this.guideMode) + 1) % order.length];
      this.el.btnGuideMode.textContent = labels[this.guideMode];
    });

    this.el.btnDrillMenu.addEventListener('click', () => {
      this.el.drillModal.classList.remove('hidden');
    });
    this.el.btnDrillClose.addEventListener('click', () => {
      this.el.drillModal.classList.add('hidden');
    });
    document.querySelectorAll('.drill-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const drill = btn.getAttribute('data-drill');
        this.el.drillModal.classList.add('hidden');
        this.startPractice(drill);
      });
    });

    this.el.btnTelemetryToggle.addEventListener('click', () => {
      this.showTelemetry = !this.showTelemetry;
      this.el.telemetryBar.classList.toggle('hidden', !this.showTelemetry);
      this.el.btnTelemetryToggle.classList.toggle('active', this.showTelemetry);
    });

    // Online Waiting Room & Copy Invite
    const copyRoomInvite = async () => {
      const code = this.online.roomCode;
      if (!code) return;
      const url = `${window.location.origin}${window.location.pathname}?room=${code}`;
      try {
        await navigator.clipboard.writeText(url);
        this.showToast(`邀请链接已复制！(房间号: ${code})`);
      } catch {
        this.showToast(`房间号: ${code} (请手动分享当前网址)`);
      }
    };
    this.el.btnWaitingCopy.addEventListener('click', copyRoomInvite);
    this.el.btnCopyRoom.addEventListener('click', copyRoomInvite);

    this.el.btnWaitingCancel.addEventListener('click', () => {
      this.online.cancelWait();
      this.el.waitingOverlay.classList.add('hidden');
    });

    document.querySelectorAll('.chat-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const text = btn.getAttribute('data-msg');
        this.online.sendChat(text);
        this.showToast(`${this.localName}: ${text}`);
      });
    });

    this.el.btnRematch.addEventListener('click', () => {
      if (this.mode === 'ai') {
        this.el.gameoverOverlay.classList.add('hidden');
        this.startAIMatch();
      } else if (this.mode === 'online') {
        this.online.requestRematch();
        this.showToast('已发送再来一局请求，等待对手确认...');
      }
    });

    this.el.btnGameoverMenu.addEventListener('click', () => {
      this.el.gameoverOverlay.classList.add('hidden');
      if (this.mode === 'online') this.online.leaveRoom();
      this.hasActiveGame = false;
      this.mode = 'lobby';
      this._showLobby();
    });
  }

  _bindCustomizeControls() {
    const syncActive = () => {
      this.el.clothThemeGrid.querySelectorAll('.theme-card').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-cloth') === this.scene.clothThemeId);
      });
      this.el.cueStyleGrid.querySelectorAll('.cue-card').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-cue') === this.scene.cueStyleId);
      });
    };

    const openModal = () => {
      syncActive();
      this.el.customizeModal.classList.remove('hidden');
    };
    const closeModal = () => this.el.customizeModal.classList.add('hidden');

    this.el.btnOpenCustomize.addEventListener('click', openModal);
    this.el.btnCustomizeHud.addEventListener('click', openModal);
    this.el.btnCustomizeClose.addEventListener('click', closeModal);
    this.el.btnCustomizeDone.addEventListener('click', closeModal);

    this.el.clothThemeGrid.querySelectorAll('.theme-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.scene.setClothTheme(btn.getAttribute('data-cloth'));
        syncActive();
      });
    });

    this.el.cueStyleGrid.querySelectorAll('.cue-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.scene.setCueStyle(btn.getAttribute('data-cue'));
        syncActive();
      });
    });
  }

  _bindFullscreen() {
    const syncFsIcons = () => {
      const isFs = !!(
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement
      );
      this.el.iconFsEnter.classList.toggle('hidden', isFs);
      this.el.iconFsExit.classList.toggle('hidden', !isFs);
      this.el.btnLobbyFullscreen.textContent = isFs ? '⛶ 退出全屏' : '⛶ 网页全屏';
      setTimeout(() => this.scene.resize(), 120);
    };

    document.addEventListener('fullscreenchange', syncFsIcons);
    document.addEventListener('webkitfullscreenchange', syncFsIcons);
    this.el.btnFullscreen.addEventListener('click', () => this._toggleFullscreen());
    this.el.btnLobbyFullscreen.addEventListener('click', () => this._toggleFullscreen());
  }

  async _toggleFullscreen() {
    const doc = document;
    const root = doc.documentElement;
    const isFs = !!(doc.fullscreenElement || doc.webkitFullscreenElement);

    try {
      if (!isFs) {
        if (root.requestFullscreen) {
          await root.requestFullscreen({ navigationUI: 'hide' }).catch(() => root.requestFullscreen());
        } else if (root.webkitRequestFullscreen) {
          root.webkitRequestFullscreen();
        } else {
          this.showToast('iOS Safari 请点底部「分享」→「添加到主屏幕」开启真全屏');
          return;
        }
        if (screen.orientation?.lock) {
          screen.orientation.lock('landscape').catch(() => {});
        }
      } else {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen();
        if (screen.orientation?.unlock) {
          try { screen.orientation.unlock(); } catch {}
        }
      }
    } catch {
      this.showToast('浏览器限制了全屏，请点击地址栏全屏或添加到主屏幕');
    }
  }

  _toggleCamera() {
    const mode = this.scene.toggleCameraMode();
    this.el.cameraLabel.textContent = mode === 'cue' ? '球杆视角' : '俯视全桌';
    this._updateCueHeightVisibility();
    this.showToast(mode === 'cue' ? '已切换：球杆视角（右上角或上下滑可调高度）' : '已切换：俯视全桌（轻点球可直接锁瞄）');
  }

  _setCueCameraHeight(factor) {
    const clamped = this.scene.setCueCameraHeight(factor);
    const pct = Math.round(clamped * 100);
    this.el.cueHeightSlider.value = String(pct);
    this.el.cueHeightVal.textContent = pct <= 18 ? '低' : pct >= 78 ? '高' : `${pct}%`;
  }

  _updateCueHeightVisibility() {
    const show = this.mode !== 'lobby' && this.scene.cameraMode === 'cue' && !this.ballInHand;
    this.el.cueHeightWrap.classList.toggle('hidden', !show);
  }

  _applyChalk() {
    this.audio.unlock();
    this.chalkLevel = 1.0;
    this.audio.play({ type: 'chalk' });
    haptic([8, 45, 8]);
    this._refreshChalkUI();
    this.showToast('皮头已均匀擦满 Master 巧克粉 (100%)');
  }

  _refreshChalkUI() {
    const pct = Math.round(this.chalkLevel * 100);
    const text = `🟦 巧克 ${pct}%`;
    const isLow = pct < 45;
    for (const btn of [this.el.btnChalkPractice, this.el.btnChalkMatch]) {
      btn.textContent = text;
      btn.classList.toggle('low', isLow);
    }
  }

  _startSlowMoReplay() {
    if (!this.lastShotRecord || this.physics.isMoving || this.isReplaying) {
      this.showToast('还没有可回放的击球记录');
      return;
    }
    this.isReplaying = true;
    this.el.replayBanner.classList.remove('hidden');
    this.physics.loadSnapshot(this.lastShotRecord.preSnap);
    this.aimAngle = this.lastShotRecord.shotPayload.angle;
    this.scene.triggerStrikeAnimation(this.lastShotRecord.shotPayload.power);
    this.physics.strikeCueBall(this.lastShotRecord.shotPayload);
    this._updateControlVisibility();
  }

  _finishReplay() {
    if (!this.isReplaying) return;
    this.isReplaying = false;
    this.el.replayBanner.classList.add('hidden');
    if (this.lastShotRecord?.postSnap) {
      this.physics.loadSnapshot(this.lastShotRecord.postSnap);
    }
    this.physics.isMoving = false;
    this.wasMoving = false;
    this._updateControlVisibility();
  }

  _saveNickname() {
    const val = this.el.inputNickname.value.trim();
    if (val) {
      this.localName = val.slice(0, 14);
      localStorage.setItem('realpool_name', this.localName);
    }
  }

  _checkUrlRoomInvite() {
    const params = new URLSearchParams(window.location.search);
    const room = params.get('room');
    if (room) {
      this.el.inputRoomCode.value = room.toUpperCase();
      this.el.onlineStatusText.textContent = `检测到好友房间 ${room.toUpperCase()}，点击「加入」立即开战！`;
    }
  }

  /* ======================== GAME MODE LIFECYCLE ======================== */

  _showLobby() {
    this._finishReplay();
    this.el.hudTop.classList.add('hidden');
    this.el.powerWrap.classList.add('hidden');
    this.el.rightWrap.classList.add('hidden');
    this.el.practiceTools.classList.add('hidden');
    this.el.onlineChatBar.classList.add('hidden');
    this.el.telemetryBar.classList.add('hidden');
    this.el.bihBanner.classList.add('hidden');
    this.el.cueHeightWrap.classList.add('hidden');
    this.el.lobbyOverlay.classList.remove('hidden');
    this.el.btnResumeGame.classList.toggle('hidden', !this.hasActiveGame);
  }

  _enterGameUI() {
    this.hasActiveGame = true;
    this.el.lobbyOverlay.classList.add('hidden');
    this.el.waitingOverlay.classList.add('hidden');
    this.el.gameoverOverlay.classList.add('hidden');
    this.el.hudTop.classList.remove('hidden');
    this.el.practiceTools.classList.toggle('hidden', this.mode !== 'practice');
    this.el.onlineChatBar.classList.toggle('hidden', this.mode === 'practice');
    this.el.btnReplayAi.classList.toggle('hidden', this.mode !== 'ai');
    this.el.onlineChatBar.querySelectorAll('.online-only').forEach((el) => {
      el.classList.toggle('hidden', this.mode !== 'online');
    });
    this.el.roomCodePill.classList.toggle('hidden', this.mode !== 'online');
    this.el.playerBCard.classList.toggle('hidden', this.mode === 'practice');
    this.el.telemetryBar.classList.toggle('hidden', !this.showTelemetry);
    this._refreshSpinUI();
    this._refreshChalkUI();
    this._setCueCameraHeight(this.scene.cueHeightFactor);
    this._updateCueHeightVisibility();
    this._updateMatchHUD();
    this._updateControlVisibility();
  }

  startPractice(drill = 'full8') {
    if (this.mode === 'online') this.online.leaveRoom();
    this._saveNickname();
    this.mode = 'practice';
    this.currentDrill = drill;
    this.undoStack = [];
    this.lastShotRecord = null;
    this.streakCount = 0;
    this.chalkLevel = 1.0;
    this.ballInHand = false;
    this.pendingAI = false;

    this.physics.resetRack(getDrillRack(drill));
    this.tipX = 0;
    this.tipY = 0;
    this.elevation = 0;
    this.el.elevSlider.value = '0';
    this._autoAimAtNearestTarget();

    this.playerNames = [this.localName, ''];
    this._enterGameUI();
    this.el.matchStatus.textContent =
      drill === 'masse'
        ? '弧线球练习 · 抬高杆尾+强加塞'
        : drill === 'full9'
        ? '9 球自由练习'
        : '单人自由练习';
    this.showToast(
      drill === 'masse'
        ? '打开右侧「加塞」抬高扎杆角，桌面会实时画出蓝色弧线轨迹！'
        : '左右滑动瞄准，上下滑调视高，左侧下拉蓄力击球'
    );
  }

  startAIMatch() {
    if (this.mode === 'online') this.online.leaveRoom();
    this._saveNickname();
    this.mode = 'ai';
    this.localPlayerIdx = 0;
    this.ai.setDifficulty(this.aiDifficulty);
    const diffLabel = { easy: '新手 AI', medium: '俱乐部 AI', pro: '职业 AI' }[this.aiDifficulty];
    this.playerNames = [this.localName, diffLabel];
    this.ballInHand = false;
    this.pendingAI = false;
    this.lastShotRecord = null;
    this.streakCount = 0;
    this.chalkLevel = 1.0;
    this.guideMode = 'short';

    this.rules = this.gameType === '9ball' ? new Rules9Ball() : new Rules8Ball();
    this.physics.resetRack(this.gameType === '9ball' ? getStandard9BallRack() : getStandard8BallRack());
    this.rules.reset(0);
    this.tipX = 0;
    this.tipY = 0;
    this.elevation = 0;
    this.el.elevSlider.value = '0';
    this._autoAimAtNearestTarget();

    this._enterGameUI();
    this.showToast(`${this.gameType === '9ball' ? '美式 9 球' : '标准 8 球'}对战开始！你先开球`);
  }

  _startOnlineMatch(msg) {
    this.mode = 'online';
    this.gameType = msg.gameType === '9ball' ? '9ball' : '8ball';
    this.localPlayerIdx = msg.playerIndex;
    this.playerNames = msg.players;
    this.ballInHand = false;
    this.remoteShotInFlight = false;
    this.lastShotRecord = null;
    this.streakCount = 0;
    this.chalkLevel = 1.0;
    this.guideMode = 'short';

    this.rules = this.gameType === '9ball' ? new Rules9Ball() : new Rules8Ball();
    this.physics.resetRack(this.gameType === '9ball' ? getStandard9BallRack() : getStandard8BallRack());
    this.rules.reset(msg.firstTurn);
    this.tipX = 0;
    this.tipY = 0;
    this.elevation = 0;
    this.el.elevSlider.value = '0';
    this._autoAimAtNearestTarget();

    this.el.hudRoomCode.textContent = msg.roomCode;
    this._enterGameUI();
    const myTurn = this.rules.turn === this.localPlayerIdx;
    const ruleTag = this.gameType === '9ball' ? '9 球' : '8 球';
    this.showToast(
      myTurn
        ? `${ruleTag}联机开始！由你先开球`
        : `${ruleTag}联机开始！等待 ${this.playerNames[1 - this.localPlayerIdx]} 开球`
    );
  }

  /* ======================== SHOT EXECUTION & RULES ======================== */

  _executeLocalShot(power) {
    const cue = this.physics.getCueBall();
    if (!cue || cue.pocketed) return;

    const preSnap = this.physics.getSnapshot();
    if (this.mode === 'practice') {
      this.undoStack.push({
        snap: preSnap,
        aimAngle: this.aimAngle,
        tipX: this.tipX,
        tipY: this.tipY,
        elevation: this.elevation,
      });
      if (this.undoStack.length > 20) this.undoStack.shift();
    }

    const shotPayload = {
      angle: this.aimAngle,
      power,
      tipX: this.tipX,
      tipY: this.tipY,
      elevation: this.elevation,
      chalkLevel: this.chalkLevel,
    };

    // Save for Slow-Mo Replay!
    this.lastShotRecord = { preSnap, postSnap: null, shotPayload };

    if (this.mode === 'online') {
      this.online.sendShot({ ...shotPayload, snapshot: preSnap });
    }

    // Consume chalk realistically (stronger spin uses slightly more chalk)
    const spinUse = Math.hypot(this.tipX, this.tipY) / PHYSICS.MAX_TIP_OFFSET;
    this.chalkLevel = Math.max(0.15, this.chalkLevel - (0.06 + spinUse * 0.14));
    this._refreshChalkUI();

    this.scene.triggerStrikeAnimation(power);
    const res = this.physics.strikeCueBall(shotPayload);
    if (res?.miscue) {
      this.showCallout('💥 滑杆 (Miscue)！记得擦巧克');
    }

    this.wasMoving = true;
    this._updateControlVisibility();
  }

  _onBallsSettled() {
    this.wasMoving = false;

    if (this.isReplaying) {
      this._finishReplay();
      return;
    }

    // Save post-shot resting snapshot for Slow-Mo Replay restore
    if (this.lastShotRecord && !this.lastShotRecord.postSnap) {
      this.lastShotRecord.postSnap = this.physics.getSnapshot();
    }

    // Broadcast Shot Callouts (Bank Shot / Combo / Double Pocket / Streak!)
    const feats = this.physics.detectShotFeats();
    const objPocketedCount = this.physics.shotEvents.filter((e) => e.type === 'pocket' && e.ballId !== 0).length;
    const scratched = this.physics.shotEvents.some((e) => e.type === 'pocket' && e.ballId === 0);

    if (objPocketedCount > 0 && !scratched) {
      haptic([10, 40, 12]);
      this.streakCount++;
      if (feats.length > 0) {
        this.showCallout(feats[0]);
      } else if (this.streakCount >= 2) {
        this.showCallout(`🔥 连进 ×${this.streakCount}！手感火热`);
      }
    } else {
      this.streakCount = 0;
    }

    if (this.mode === 'practice') {
      const cue = this.physics.getCueBall();
      if (cue && cue.pocketed) {
        this.physics.respawnCueBall(false);
        this.showToast('母球落袋，已自动复位');
      }
      const remaining = this.physics.balls.filter((b) => b.id !== 0 && !b.pocketed).length;
      if (remaining === 0) {
        this.showCallout('🏆 完美清台！');
        this.physics.resetRack(getDrillRack(this.currentDrill));
      }
      this._autoAimAtNearestTarget();
      this._updateMatchHUD();
      this._updateControlVisibility();
      return;
    }

    if (this.mode === 'online' && this.remoteShotInFlight) {
      this.remoteShotInFlight = false;
      return;
    }

    const state = this.rules.evaluateShot(this.physics.balls, this.physics.shotEvents);
    const cue = this.physics.getCueBall();
    if (cue && cue.pocketed) {
      this.physics.respawnCueBall(state.kitchenOnly);
    }
    if (this.lastShotRecord) {
      this.lastShotRecord.postSnap = this.physics.getSnapshot();
    }

    if (this.mode === 'online') {
      this.online.sendTurnSync(this.physics.getSnapshot(), state);
    }

    this._applyTurnAfterSync(state);
  }

  _applyTurnAfterSync(state) {
    this.rules.importState(state);
    this._updateMatchHUD();

    if (state.winner !== null) {
      this._showGameOver(state.winner, state.winReason);
      return;
    }

    this.showToast(state.lastSummary);

    this.tipX = 0;
    this.tipY = 0;
    this.elevation = 0;
    this.el.elevSlider.value = '0';
    this._refreshSpinUI();

    const isMyTurn =
      (this.mode === 'ai' && state.turn === 0) ||
      (this.mode === 'online' && state.turn === this.localPlayerIdx);

    if (isMyTurn) {
      this.ballInHand = !!state.ballInHand;
      this.bihKitchenOnly = !!state.kitchenOnly;
      this.bihValid = true;
      if (this.ballInHand) {
        this.el.bihBanner.classList.remove('hidden');
        this.el.bihText.textContent = this.bihKitchenOnly
          ? '开球区自由球：拖动母球至开球线左侧并确认'
          : '全场自由球：拖动母球至任意合法位置并确认';
      } else {
        this.el.bihBanner.classList.add('hidden');
      }
      this._autoAimAtNearestTarget();
      this._updateControlVisibility();
    } else {
      this.ballInHand = false;
      this.el.bihBanner.classList.add('hidden');
      this._updateControlVisibility();

      if (this.mode === 'ai' && state.turn === 1) {
        this._scheduleAITurn();
      }
    }
  }

  _scheduleAITurn() {
    if (this.pendingAI) return;
    this.pendingAI = true;
    setTimeout(() => {
      this.pendingAI = false;
      if (this.mode !== 'ai' || this.rules.winner !== null || this.rules.turn !== 1) return;

      if (this.rules.ballInHand) {
        const pos = this.ai.chooseCuePlacement(this.physics.balls, this.rules, 1);
        const cue = this.physics.getCueBall();
        if (cue) {
          cue.pocketed = false;
          cue.falling = false;
          cue.x = pos.x;
          cue.y = PHYSICS.R;
          cue.z = pos.z;
        }
        this.rules.ballInHand = false;
      }

      const shot = this.ai.computeShot(this.physics.balls, this.rules, 1);
      this.aimAngle = shot.angle;
      this.tipX = shot.tipX;
      this.tipY = shot.tipY;
      this.elevation = shot.elevation;

      setTimeout(() => {
        if (this.mode !== 'ai' || this.rules.winner !== null) return;
        const preSnap = this.physics.getSnapshot();
        this.lastShotRecord = { preSnap, postSnap: null, shotPayload: shot };
        this.scene.triggerStrikeAnimation(shot.power);
        this.physics.strikeCueBall(shot);
        this.wasMoving = true;
      }, 650);
    }, 850);
  }

  /* ======================== ONLINE HANDLERS ======================== */

  _handleOnlineMessage(msg) {
    switch (msg.type) {
      case 'room_created':
        this.el.lobbyOverlay.classList.add('hidden');
        this.el.waitingOverlay.classList.remove('hidden');
        this.el.waitingTitle.textContent = `${msg.gameType === '9ball' ? '9 球' : '8 球'}房间已创建，等待好友加入...`;
        this.el.waitingRoomBox.classList.remove('hidden');
        this.el.waitingCodeDisplay.textContent = msg.roomCode;
        break;

      case 'queued':
        this.el.lobbyOverlay.classList.add('hidden');
        this.el.waitingOverlay.classList.remove('hidden');
        this.el.waitingTitle.textContent = '正在匹配全球在线球手...';
        this.el.waitingRoomBox.classList.add('hidden');
        break;

      case 'match_start':
        this._startOnlineMatch(msg);
        break;

      case 'aim_update':
        if (this.mode !== 'online' || this.rules.turn === this.localPlayerIdx) return;
        this.aimAngle = msg.angle;
        this.power = msg.power || 0;
        this.tipX = msg.tipX || 0;
        this.tipY = msg.tipY || 0;
        this.elevation = msg.elevation || 0;
        break;

      case 'cue_place': {
        if (this.mode !== 'online') return;
        const cue = this.physics.getCueBall();
        if (cue) {
          cue.pocketed = false;
          cue.falling = false;
          cue.x = msg.x;
          cue.y = PHYSICS.R;
          cue.z = msg.z;
        }
        if (msg.confirmed) this.rules.ballInHand = false;
        break;
      }

      case 'shoot': {
        if (this.mode !== 'online') return;
        if (msg.snapshot) this.physics.loadSnapshot(msg.snapshot);
        this.aimAngle = msg.angle;
        this.tipX = msg.tipX || 0;
        this.tipY = msg.tipY || 0;
        this.elevation = msg.elevation || 0;
        this.power = 0;
        this.remoteShotInFlight = true;
        this.scene.triggerStrikeAnimation(msg.power);
        this.physics.strikeCueBall(msg);
        this.wasMoving = true;
        this._updateControlVisibility();
        break;
      }

      case 'turn_sync': {
        if (this.mode !== 'online') return;
        this.remoteShotInFlight = false;
        if (msg.snapshot) this.physics.loadSnapshot(msg.snapshot);
        this.wasMoving = false;
        this._applyTurnAfterSync(msg.ruleState);
        break;
      }

      case 'chat': {
        const oppName = this.playerNames[1 - this.localPlayerIdx] || '对手';
        this.showToast(`${oppName}: ${msg.text}`);
        break;
      }

      case 'rematch_offered':
        this.showToast('对手发起了「再来一局」邀请，点击按钮立即开战！');
        break;

      case 'opponent_left':
        this.showToast('对手已离开房间');
        this.hasActiveGame = false;
        this.mode = 'lobby';
        this.el.gameoverOverlay.classList.add('hidden');
        this.el.waitingOverlay.classList.add('hidden');
        this._showLobby();
        break;

      case 'error':
        this.el.onlineStatusText.textContent = msg.message || '联机错误';
        this.showToast(msg.message || '联机错误');
        break;
    }
  }

  _emitOnlineAim() {
    if (this.mode !== 'online' || this.rules.turn !== this.localPlayerIdx) return;
    this.online.sendAimUpdate({
      angle: this.aimAngle,
      power: this.power,
      tipX: this.tipX,
      tipY: this.tipY,
      elevation: this.elevation,
    });
  }

  /* ======================== HELPERS & UI UPDATES ======================== */

  _moveCueBallInHand(x, z) {
    const cue = this.physics.getCueBall();
    if (!cue) return;
    cue.pocketed = false;
    cue.falling = false;
    cue.x = x;
    cue.y = PHYSICS.R;
    cue.z = z;
    this.bihValid = this.physics.isValidCuePosition(x, z, this.bihKitchenOnly);
    if (this.mode === 'online' && this.bihValid) {
      this.online.sendCuePlace(x, z, false);
    }
  }

  _autoAimAtNearestTarget() {
    const cue = this.physics.getCueBall();
    if (!cue || cue.pocketed) return;
    let best = null;
    let bestDist = Infinity;
    for (const b of this.physics.balls) {
      if (b.id === 0 || b.pocketed) continue;
      if (this.mode !== 'practice' && !this.rules.isTargetLegal(this.localPlayerIdx, b.id, this.physics.balls)) {
        continue;
      }
      const d = Math.hypot(b.x - cue.x, b.z - cue.z);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    if (best) {
      this.aimAngle = Math.atan2(best.z - cue.z, best.x - cue.x);
    }
  }

  _refreshSpinUI() {
    const pctX = Math.round((this.tipX / PHYSICS.MAX_TIP_OFFSET) * 100);
    const pctY = Math.round((this.tipY / PHYSICS.MAX_TIP_OFFSET) * 100);
    const leftPct = 50 + this.tipX * 50;
    const topPct = 50 - this.tipY * 50;
    this.el.spinDot.style.left = `${leftPct}%`;
    this.el.spinDot.style.top = `${topPct}%`;
    this.el.spinDotPreview.style.left = `${leftPct}%`;
    this.el.spinDotPreview.style.top = `${topPct}%`;

    const yText = pctY > 8 ? `高杆 (+${pctY}%)` : pctY < -8 ? `低杆 (${pctY}%)` : '中杆 (0%)';
    const xText = pctX > 8 ? `右塞 (+${pctX}%)` : pctX < -8 ? `左塞 (${pctX}%)` : '无塞 (0%)';
    this.el.spinValY.textContent = yText;
    this.el.spinValX.textContent = xText;
    this.el.elevVal.textContent = `${this.elevation}°`;
    this.el.spinBtnLabel.textContent = this.elevation > 0 ? `扎杆 ${this.elevation}°` : '加塞/高低';
    this.el.telElev.textContent = `${this.elevation}°`;
  }

  _updateControlVisibility() {
    const showControls = this._canControlNow() && !this.ballInHand;
    this.el.powerWrap.classList.toggle('hidden', !showControls);
    this.el.rightWrap.classList.toggle('hidden', !showControls);
    this._updateCueHeightVisibility();
  }

  _updateMatchHUD() {
    if (this.mode === 'practice') {
      this.el.playerACard.classList.add('active');
      this.el.playerAName.textContent = this.localName;
      this.el.playerAGroup.textContent = this.currentDrill === 'full9' ? '9球练习' : '自由练习';
      const rem = this.physics.balls.filter((b) => b.id !== 0 && !b.pocketed).length;
      this.el.playerABalls.innerHTML = `<span style="font-size:11px;color:#93a7b8">剩余目标球: ${rem}</span>`;
      return;
    }

    const p0Idx = this.mode === 'online' ? this.localPlayerIdx : 0;
    const p1Idx = 1 - p0Idx;

    this.el.playerAName.textContent = this.playerNames[p0Idx] || '我方';
    this.el.playerBName.textContent = this.playerNames[p1Idx] || '对手';

    this.el.playerACard.classList.toggle('active', this.rules.turn === p0Idx);
    this.el.playerBCard.classList.toggle('active', this.rules.turn === p1Idx);

    if (this.gameType === '9ball') {
      const lowId = this.rules.getLowestBallId(this.physics.balls);
      this.el.playerAGroup.textContent = lowId ? `目标: ${lowId}号` : '9球';
      this.el.playerBGroup.textContent = '美式9球';
      this._render9BallSequence(this.el.playerABalls, lowId);
      this.el.playerBBalls.innerHTML = '';
    } else {
      const groupLabel = (g) => (g === 'solid' ? '全色 1-7' : g === 'stripe' ? '花色 9-15' : '开放球局');
      this.el.playerAGroup.textContent = groupLabel(this.rules.groups[p0Idx]);
      this.el.playerBGroup.textContent = groupLabel(this.rules.groups[p1Idx]);
      this._renderMiniBalls(this.el.playerABalls, this.rules.groups[p0Idx]);
      this._renderMiniBalls(this.el.playerBBalls, this.rules.groups[p1Idx]);
    }

    const turnName = this.rules.turn === p0Idx ? '轮到你击球' : `等待 ${this.playerNames[p1Idx]} 击球`;
    this.el.matchStatus.textContent = this.rules.isBreakShot ? `${turnName} (开球)` : turnName;
  }

  _render9BallSequence(container, lowId) {
    container.innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9]
      .map((id) => {
        const spec = BALL_SPECS[id];
        const b = this.physics.getBall(id);
        const pocketed = b?.pocketed ? 'pocketed' : '';
        const stripeCls = spec.stripe ? 'stripe' : '';
        const targetCls = id === lowId ? 'target-now' : '';
        const textCol = id === 8 ? '#fff' : '#111';
        return `<span class="mini-ball ${stripeCls} ${pocketed} ${targetCls}" style="background:${spec.color};--ball-c:${spec.color};color:${textCol}">${id}</span>`;
      })
      .join('');
  }

  _renderMiniBalls(container, group) {
    if (!group) {
      container.innerHTML = '';
      return;
    }
    const ids = group === 'solid' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15];
    const allCleared = ids.every((id) => this.physics.getBall(id)?.pocketed);
    const list = allCleared ? [8] : ids;

    container.innerHTML = list
      .map((id) => {
        const spec = BALL_SPECS[id];
        const b = this.physics.getBall(id);
        const pocketed = b?.pocketed ? 'pocketed' : '';
        const stripeCls = spec.stripe ? 'stripe' : '';
        const textCol = id === 8 ? '#fff' : '#111';
        return `<span class="mini-ball ${stripeCls} ${pocketed}" style="background:${spec.color};--ball-c:${spec.color};color:${textCol}">${id}</span>`;
      })
      .join('');
  }

  _showGameOver(winnerIdx, reason) {
    const myIdx = this.mode === 'online' ? this.localPlayerIdx : 0;
    const won = winnerIdx === myIdx;
    this.el.gameoverIcon.textContent = won ? '🏆' : '🎱';
    this.el.gameoverTitle.textContent = won ? '恭喜获胜！' : '惜败对手';
    this.el.gameoverReason.textContent = reason;
    this.el.gameoverOverlay.classList.remove('hidden');

    if (this.auth.user && (this.mode === 'ai' || this.mode === 'online')) {
      const oppName = this.playerNames[1 - myIdx] || (this.mode === 'ai' ? '智能 AI' : '对手');
      this.auth.recordMatch({
        mode: this.mode,
        opponentName: oppName,
        won,
        reason,
      });
    }
  }

  /* ======================== EMAIL AUTH & CLOUD PROFILE UI ======================== */

  _bindAuthControls() {
    this.el.btnOpenAuth.addEventListener('click', () => this._openAuthModal('login'));
    this.el.btnAuthClose.addEventListener('click', () => this.el.authModal.classList.add('hidden'));

    this.el.authTabs.querySelectorAll('.auth-tab').forEach((tab) => {
      tab.addEventListener('click', () => this._openAuthModal(tab.getAttribute('data-tab')));
    });

    this.el.btnGoForgot.addEventListener('click', () => this._openAuthModal('forgot'));
    this.el.btnBackLogin.addEventListener('click', () => this._openAuthModal('login'));

    this.el.formAuthLogin.addEventListener('submit', async (e) => {
      e.preventDefault();
      this._setAuthFeedback('');
      this.el.btnLoginSubmit.disabled = true;
      this.el.btnLoginSubmit.textContent = '登录中...';
      try {
        await this.auth.signInWithPassword(this.el.loginEmail.value, this.el.loginPassword.value);
        this.el.authModal.classList.add('hidden');
        this.showToast('邮箱登录成功！');
      } catch (err) {
        this._setAuthFeedback(err.message, 'error');
        if (err.message.includes('尚未验证')) this.el.btnResendConfirm.classList.remove('hidden');
      } finally {
        this.el.btnLoginSubmit.disabled = false;
        this.el.btnLoginSubmit.textContent = '立即登录';
      }
    });

    this.el.btnResendConfirm.addEventListener('click', async () => {
      const email = this.el.loginEmail.value.trim();
      if (!email) {
        this._setAuthFeedback('请先填写你的注册邮箱', 'error');
        return;
      }
      try {
        await this.auth.resendConfirmationEmail(email);
        this._setAuthFeedback('验证邮件已重新发送，请检查收件箱或垃圾邮件文件夹！', 'success');
      } catch (err) {
        this._setAuthFeedback(err.message, 'error');
      }
    });

    this.el.formAuthRegister.addEventListener('submit', async (e) => {
      e.preventDefault();
      this._setAuthFeedback('');
      this.el.btnRegisterSubmit.disabled = true;
      this.el.btnRegisterSubmit.textContent = '注册中...';
      try {
        const res = await this.auth.signUpWithEmail(
          this.el.regEmail.value,
          this.el.regPassword.value,
          this.el.regNickname.value
        );
        if (res.needsConfirmation) {
          this._setAuthFeedback(
            '注册成功！验证邮件已发送至你的邮箱，请点击邮件里的确认链接后即可登录。',
            'success'
          );
        } else {
          this.el.authModal.classList.add('hidden');
          this.showToast('邮箱注册并登录成功！');
        }
      } catch (err) {
        this._setAuthFeedback(err.message, 'error');
      } finally {
        this.el.btnRegisterSubmit.disabled = false;
        this.el.btnRegisterSubmit.textContent = '注册邮箱账号';
      }
    });

    let otpCooldown = null;
    this.el.btnSendOtp.addEventListener('click', async () => {
      const email = this.el.otpEmail.value.trim();
      if (!email || !email.includes('@')) {
        this._setAuthFeedback('请先输入正确的邮箱地址', 'error');
        return;
      }
      this._setAuthFeedback('');
      this.el.btnSendOtp.disabled = true;
      try {
        await this.auth.sendEmailOtp(email);
        this._setAuthFeedback('验证码已发送至邮箱，请查收并输入（或直接点击邮件链接登录）', 'success');
        let left = 60;
        this.el.btnSendOtp.textContent = `${left}s`;
        clearInterval(otpCooldown);
        otpCooldown = setInterval(() => {
          left--;
          if (left <= 0) {
            clearInterval(otpCooldown);
            this.el.btnSendOtp.disabled = false;
            this.el.btnSendOtp.textContent = '重新发送';
          } else {
            this.el.btnSendOtp.textContent = `${left}s`;
          }
        }, 1000);
      } catch (err) {
        this.el.btnSendOtp.disabled = false;
        this._setAuthFeedback(err.message, 'error');
      }
    });

    this.el.formAuthOtp.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = this.el.otpEmail.value.trim();
      const code = this.el.otpCode.value.trim();
      if (!email || !code) {
        this._setAuthFeedback('请输入邮箱和收到的验证码', 'error');
        return;
      }
      this._setAuthFeedback('');
      this.el.btnOtpSubmit.disabled = true;
      this.el.btnOtpSubmit.textContent = '验证中...';
      try {
        await this.auth.verifyEmailOtp(email, code);
        this.el.authModal.classList.add('hidden');
        this.showToast('邮箱验证码登录成功！');
      } catch (err) {
        this._setAuthFeedback(err.message, 'error');
      } finally {
        this.el.btnOtpSubmit.disabled = false;
        this.el.btnOtpSubmit.textContent = '验证并登录';
      }
    });

    this.el.formAuthForgot.addEventListener('submit', async (e) => {
      e.preventDefault();
      this._setAuthFeedback('');
      this.el.btnForgotSubmit.disabled = true;
      try {
        await this.auth.sendPasswordReset(this.el.forgotEmail.value);
        this._setAuthFeedback('密码重置邮件已发送，请打开邮箱点击重置链接返回此页面设置新密码。', 'success');
      } catch (err) {
        this._setAuthFeedback(err.message, 'error');
      } finally {
        this.el.btnForgotSubmit.disabled = false;
      }
    });

    this.el.formAuthRecovery.addEventListener('submit', async (e) => {
      e.preventDefault();
      this._setAuthFeedback('');
      this.el.btnRecoverySubmit.disabled = true;
      try {
        await this.auth.updatePassword(this.el.recoveryPassword.value);
        this.el.authModal.classList.add('hidden');
        this.showToast('密码已更新，欢迎回来！');
      } catch (err) {
        this._setAuthFeedback(err.message, 'error');
      } finally {
        this.el.btnRecoverySubmit.disabled = false;
      }
    });

    this.el.btnOpenProfile.addEventListener('click', () => this._openProfileModal());
    const closeProfile = () => this.el.profileModal.classList.add('hidden');
    this.el.btnProfileClose.addEventListener('click', closeProfile);
    this.el.btnProfileDone.addEventListener('click', closeProfile);

    this.el.btnProfileSaveNick.addEventListener('click', async () => {
      const nick = this.el.profileNickInput.value.trim();
      if (!nick) return;
      this.el.btnProfileSaveNick.disabled = true;
      try {
        await this.auth.updateNickname(nick);
        this.showToast('昵称已云端保存！');
      } catch (err) {
        this.showToast(err.message);
      } finally {
        this.el.btnProfileSaveNick.disabled = false;
      }
    });

    const handleLogout = async () => {
      await this.auth.signOut();
      this.el.profileModal.classList.add('hidden');
      this.showToast('已退出登录');
    };
    this.el.btnQuickLogout.addEventListener('click', handleLogout);
    this.el.btnProfileLogout.addEventListener('click', handleLogout);
  }

  _openAuthModal(view = 'login') {
    this._setAuthFeedback('');
    this.el.btnResendConfirm.classList.add('hidden');
    const isTabbed = view === 'login' || view === 'register' || view === 'otp';
    this.el.authTabs.classList.toggle('hidden', !isTabbed);

    this.el.authTabs.querySelectorAll('.auth-tab').forEach((t) => {
      t.classList.toggle('active', t.getAttribute('data-tab') === view);
    });

    this.el.formAuthLogin.classList.toggle('hidden', view !== 'login');
    this.el.formAuthRegister.classList.toggle('hidden', view !== 'register');
    this.el.formAuthOtp.classList.toggle('hidden', view !== 'otp');
    this.el.formAuthForgot.classList.toggle('hidden', view !== 'forgot');
    this.el.formAuthRecovery.classList.toggle('hidden', view !== 'recovery');

    const titles = {
      login: '邮箱密码登录',
      register: '注册新邮箱账号',
      otp: '邮箱验证码快捷登录',
      forgot: '找回登录密码',
      recovery: '设置新密码',
    };
    this.el.authModalTitle.textContent = titles[view] || '邮箱登录';
    this.el.authModal.classList.remove('hidden');
  }

  _setAuthFeedback(text, kind = 'error') {
    if (!text) {
      this.el.authFeedback.classList.add('hidden');
      this.el.authFeedback.textContent = '';
      return;
    }
    this.el.authFeedback.textContent = text;
    this.el.authFeedback.className = `auth-feedback ${kind}`;
  }

  _syncAuthUI(user, profile) {
    const loggedIn = Boolean(user);
    this.el.accountGuestView.classList.toggle('hidden', loggedIn);
    this.el.accountUserView.classList.toggle('hidden', !loggedIn);

    if (loggedIn) {
      const nick = profile?.nickname || user.user_metadata?.nickname || (user.email || '球手').split('@')[0];
      const wins = profile?.wins || 0;
      const losses = profile?.losses || 0;

      this.localName = nick.slice(0, 14);
      localStorage.setItem('realpool_name', this.localName);
      this.el.inputNickname.value = this.localName;

      this.el.accountAvatarChar.textContent = nick.slice(0, 1).toUpperCase();
      this.el.accountDisplayName.textContent = this.localName;
      this.el.accountDisplayEmail.textContent = user.email || '';
      this.el.accountStatsBadge.textContent = `${wins}胜 ${losses}负`;
    }
  }

  async _openProfileModal() {
    if (!this.auth.user) return;
    const profile = (await this.auth.loadProfile()) || this.auth.profile;
    const nick = profile?.nickname || this.localName;
    const wins = profile?.wins || 0;
    const losses = profile?.losses || 0;
    const total = wins + losses;
    const rate = total > 0 ? Math.round((wins / total) * 100) : 0;

    this.el.profileAvatar.textContent = nick.slice(0, 1).toUpperCase();
    this.el.profileEmailText.textContent = this.auth.user.email || '';
    this.el.profileNickInput.value = nick;
    this.el.statTotal.textContent = String(total);
    this.el.statWins.textContent = String(wins);
    this.el.statLosses.textContent = String(losses);
    this.el.statRate.textContent = `${rate}%`;

    this.el.profileMatchList.innerHTML = '<div class="muted small-text">正在加载对战记录...</div>';
    this.el.profileModal.classList.remove('hidden');

    const matches = await this.auth.getRecentMatches(12);
    if (!matches.length) {
      this.el.profileMatchList.innerHTML = '<div class="muted small-text">暂无对战记录，快去打一局 AI 或联机对战吧！</div>';
      return;
    }
    this.el.profileMatchList.innerHTML = matches
      .map((m) => {
        const modeTag = m.mode === 'online' ? '🌐 联机' : '🤖 AI';
        const isWin = m.result === 'win';
        const dt = new Date(m.created_at);
        const timeStr = `${dt.getMonth() + 1}/${dt.getDate()} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
        return `<div class="match-item">
          <div>
            <strong>${modeTag} vs ${m.opponent_name}</strong>
            <div class="muted" style="font-size:11px">${timeStr}</div>
          </div>
          <span class="match-badge ${isWin ? 'win' : 'loss'}">${isWin ? '胜利' : '惜败'}</span>
        </div>`;
      })
      .join('');
  }

  showToast(text) {
    this.el.toast.textContent = text;
    this.el.toast.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.el.toast.classList.add('hidden');
    }, 3000);
  }

  showCallout(text) {
    this.el.calloutBanner.textContent = text;
    this.el.calloutBanner.classList.remove('hidden');
    clearTimeout(this._calloutTimer);
    this._calloutTimer = setTimeout(() => {
      this.el.calloutBanner.classList.add('hidden');
    }, 2200);
  }

  /* ======================== MAIN 60FPS ANIMATION LOOP ======================== */

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    // 1. Step 3D physics (0.45x slow-motion during replay!)
    if (this.physics.isMoving) {
      const simDt = this.isReplaying ? dt * 0.45 : dt;
      this.physics.step(simDt);

      while (this.physics.soundQueue.length > 0) {
        this.audio.play(this.physics.soundQueue.shift());
      }
      while (this.physics.vfxQueue.length > 0) {
        this.scene.spawnVfx(this.physics.vfxQueue.shift());
      }
      if (!this.physics.isMoving && (this.wasMoving || this.isReplaying)) {
        this._onBallsSettled();
      }
    }

    // 2. Step 3D VFX Particles
    this.scene.updateVfx(dt);

    // 3. Sync 3D Ball Meshes + Contact AO Shadows
    this.scene.syncBallMeshes(this.physics.balls);

    // 4. Update Cue Stick, 3D Ghost Ball, Legal/Illegal Color & Massé Curve Guide
    const cue = this.physics.getCueBall();
    const showCue =
      this.mode !== 'lobby' &&
      !this.isReplaying &&
      !this.physics.isMoving &&
      !this.ballInHand &&
      (this.mode === 'practice' || this.rules.winner === null);

    const isLocalAiming = this._canControlNow() && !this.ballInHand;
    const guideData =
      showCue && isLocalAiming && this.guideMode !== 'off'
        ? this.physics.computeAimGuide(
            this.aimAngle,
            this.tipX,
            this.tipY,
            this.elevation,
            Math.max(0.55, this.power)
          )
        : null;

    let targetLegal = true;
    if (guideData && guideData.hitType === 'ball' && this.mode !== 'practice') {
      targetLegal = this.rules.isTargetLegal(this.localPlayerIdx, guideData.hitBallId, this.physics.balls);
    }

    this.scene.updateCueAndGuides({
      cueBall: cue,
      aimAngle: this.aimAngle,
      power: this.power,
      tipX: this.tipX,
      tipY: this.tipY,
      elevation: this.elevation,
      visible: showCue,
      guideData,
      guideMode: isLocalAiming ? this.guideMode : 'off',
      targetLegal,
      ballInHand: this.ballInHand,
      bihValid: this.bihValid,
    });

    // 5. Update Dual Camera (Club Showcase Orbit in Lobby / Cue View / Auto-Fit Top-Down)
    if (this.mode === 'lobby') {
      if (this.scene.chandelier) this.scene.chandelier.visible = true;
      const t = now * 0.00018;
      this.scene.camera.fov = 40;
      this.scene.camera.updateProjectionMatrix();
      this.scene.camera.position.set(Math.cos(t) * 2.35, 1.28, Math.sin(t) * 1.95);
      this.scene.camera.up.set(0, 1, 0);
      this.scene.camera.lookAt(0, 0.03, 0);
    } else {
      this.scene.updateCamera({
        cueBall: cue,
        aimAngle: this.aimAngle,
        elevation: this.elevation,
        isMoving: this.physics.isMoving,
        ballInHand: this.ballInHand,
        dt,
      });
    }

    // 6. Live Physics Telemetry HUD
    if (this.showTelemetry) {
      const tel = this.physics.getCueTelemetry();
      this.el.telSpeed.textContent = tel.speed.toFixed(2);
      this.el.telSpin.textContent = String(tel.spinRpm);
      this.el.telState.textContent = tel.state;
    }

    this.scene.render();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__realPool = new RealPoolApp();
});
