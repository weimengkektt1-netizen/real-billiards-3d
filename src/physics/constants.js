// Tournament 9-Foot Regulation Pool Table & Physics Constants (SI Units: m, kg, s)

export const TABLE = {
  LENGTH: 2.54,           // 100 inches playing surface (X axis)
  WIDTH: 1.27,            // 50 inches playing surface (Z axis)
  HALF_L: 1.27,
  HALF_W: 0.635,
  RAIL_HEIGHT: 0.042,     // Cushion top height above slate
  RAIL_WIDTH: 0.135,      // Wood rail frame width
  CORNER_CUT: 0.088,      // Cushion stop distance from corner
  SIDE_CUT: 0.068,        // Cushion stop half-width at side pocket
  HEAD_STRING_X: -0.635,  // Kitchen line (quarter table from left)
  FOOT_SPOT_X: 0.635,     // Rack apex spot
};

export const PHYSICS = {
  R: 0.028575,            // Ball radius (2.25 in / 57.15 mm diameter)
  MASS: 0.170,            // Ball mass (kg)
  G: 9.81,                // Gravity (m/s^2)
  MU_SLIDE: 0.20,         // Sliding friction coefficient (ball-cloth)
  MU_ROLL: 0.0135,        // Rolling resistance coefficient (Simonis 860 cloth)
  MU_SPIN: 0.044,         // Vertical spin decay friction
  E_BB: 0.945,            // Ball-ball restitution (Aramith Tournament phenolic)
  MU_BB: 0.06,            // Ball-ball tangential friction (CIT & SIT throw!)
  E_CUSHION_BASE: 0.83,   // Cushion restitution at low speed
  E_CUSHION_MIN: 0.68,    // Cushion restitution floor at break speed
  MU_CUSHION: 0.18,       // Cushion tangential friction (running/check English!)
  CUSHION_CONTACT_H: 0.27,// Height offset above ball center (1.27R total height)
  CUE_MASS: 0.54,         // Cue mass (19 oz)
  CUE_E: 0.78,            // Cue tip-ball restitution
  MAX_TIP_OFFSET: 0.62,   // Max normalized tip offset before miscue
  MIN_SHOT_SPEED: 0.18,   // Minimum soft touch speed (m/s)
  MAX_SHOT_SPEED: 7.8,    // Monster pro break speed (m/s)
  SUBSTEP_DT: 1 / 480,    // Deterministic fixed physics substep (480 Hz)
  STOP_V: 0.0045,         // Linear velocity stop threshold (m/s)
  STOP_W: 0.06,           // Angular velocity stop threshold (rad/s)
  SLIP_EPS: 0.008,        // Sliding -> pure rolling transition threshold
};

// Authentic Tournament Cloth Themes
export const CLOTH_THEMES = {
  simonis_blue: {
    id: 'simonis_blue',
    name: '赛事电光蓝',
    desc: 'Matchroom / 莫斯考尼杯标准',
    center: '#1767a8',
    mid: '#115187',
    edge: '#0c3c66',
    dark: '#072847',
    cushion: '#125994',
    jaw: '#0d4473',
    bounce: '#12538a',
  },
  tournament_teal: {
    id: 'tournament_teal',
    name: '赛级翠绿',
    desc: 'Simonis 860 经典赛事绿',
    center: '#137c5c',
    mid: '#0e664b',
    edge: '#0a503b',
    dark: '#073c2c',
    cushion: '#0e6c50',
    jaw: '#0b563f',
    bounce: '#0f6148',
  },
  emerald_club: {
    id: 'emerald_club',
    name: '英伦墨绿',
    desc: '传统高端绅士球房',
    center: '#156e3d',
    mid: '#105730',
    edge: '#0b4224',
    dark: '#072f19',
    cushion: '#115e34',
    jaw: '#0c4727',
    bounce: '#115931',
  },
  burgundy_vip: {
    id: 'burgundy_vip',
    name: '酒红爵士',
    desc: '复古美式 VIP 会所',
    center: '#7f1f2d',
    mid: '#631622',
    edge: '#4a1019',
    dark: '#330a10',
    cushion: '#6d1926',
    jaw: '#52121c',
    bounce: '#661824',
  },
};

// Authentic Handcrafted Cue Styles
export const CUE_STYLES = {
  ebony_turquoise: {
    id: 'ebony_turquoise',
    name: '黑檀松石手工杆',
    desc: '经典四尖插角 · 爱尔兰亚麻',
  },
  carbon_pro: {
    id: 'carbon_pro',
    name: '黑科技碳纤维杆',
    desc: '哑光碳纤低偏移前肢 · 竞技红垫',
  },
  rosewood_vintage: {
    id: 'rosewood_vintage',
    name: '红木卷纹古典杆',
    desc: '珍稀红木镶金 · 皮革缠把',
  },
};

// Pockets: 4 corners + 2 sides
export const POCKETS = [
  { id: 0, name: '左上角袋', x: -(TABLE.HALF_L + 0.022), z: -(TABLE.HALF_W + 0.022), r: 0.067, type: 'corner' },
  { id: 1, name: '中上袋',   x: 0,                       z: -(TABLE.HALF_W + 0.042), r: 0.064, type: 'side' },
  { id: 2, name: '右上角袋', x: +(TABLE.HALF_L + 0.022), z: -(TABLE.HALF_W + 0.022), r: 0.067, type: 'corner' },
  { id: 3, name: '左下角袋', x: -(TABLE.HALF_L + 0.022), z: +(TABLE.HALF_W + 0.022), r: 0.067, type: 'corner' },
  { id: 4, name: '中下袋',   x: 0,                       z: +(TABLE.HALF_W + 0.042), r: 0.064, type: 'side' },
  { id: 5, name: '右下角袋', x: +(TABLE.HALF_L + 0.022), z: +(TABLE.HALF_W + 0.022), r: 0.067, type: 'corner' },
];

function makeSegment(ax, az, bx, bz, inwardX, inwardZ, kind = 'rail') {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  let nx = -dz / len;
  let nz = dx / len;
  if (nx * inwardX + nz * inwardZ < 0) {
    nx = -nx;
    nz = -nz;
  }
  return { ax, az, bx, bz, dx, dz, len, nx, nz, kind };
}

export function buildCushionSegments() {
  const HL = TABLE.HALF_L;
  const HW = TABLE.HALF_W;
  const CC = TABLE.CORNER_CUT;
  const SC = TABLE.SIDE_CUT;
  const segs = [];

  // 6 Main Cushion Rails
  segs.push(makeSegment(-HL + CC, -HW, -SC, -HW, 0, 1, 'rail'));
  segs.push(makeSegment(SC, -HW, HL - CC, -HW, 0, 1, 'rail'));
  segs.push(makeSegment(-HL + CC, HW, -SC, HW, 0, -1, 'rail'));
  segs.push(makeSegment(SC, HW, HL - CC, HW, 0, -1, 'rail'));
  segs.push(makeSegment(-HL, -HW + CC, -HL, HW - CC, 1, 0, 'rail'));
  segs.push(makeSegment(HL, -HW + CC, HL, HW - CC, -1, 0, 'rail'));

  // 4 Corner Pocket Jaw Pairs
  const jawExtA = 0.082;
  const jawExtB = 0.095;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const kx1 = sx * (HL - CC);
      const kz1 = sz * HW;
      segs.push(makeSegment(kx1, kz1, sx * (HL - CC + jawExtA), sz * (HW + jawExtB), sx, -sz, 'jaw'));

      const kx2 = sx * HL;
      const kz2 = sz * (HW - CC);
      segs.push(makeSegment(kx2, kz2, sx * (HL + jawExtB), sz * (HW - CC + jawExtA), -sx, sz, 'jaw'));
    }
  }

  // 2 Side Pocket Jaw Pairs
  for (const sz of [-1, 1]) {
    segs.push(makeSegment(-SC, sz * HW, -SC + 0.015, sz * (HW + 0.095), 1, 0, 'jaw'));
    segs.push(makeSegment(SC, sz * HW, SC - 0.015, sz * (HW + 0.095), -1, 0, 'jaw'));
  }

  return segs;
}

export const CUSHION_SEGMENTS = buildCushionSegments();

// Official Aramith Tournament Ball Colors & Types
export const BALL_SPECS = [
  { id: 0,  color: '#f5f2e8', stripe: false, group: 'cue',    name: '母球' },
  { id: 1,  color: '#f5c211', stripe: false, group: 'solid',  name: '1号黄球' },
  { id: 2,  color: '#1854b8', stripe: false, group: 'solid',  name: '2号蓝球' },
  { id: 3,  color: '#d92626', stripe: false, group: 'solid',  name: '3号红球' },
  { id: 4,  color: '#5b2896', stripe: false, group: 'solid',  name: '4号紫球' },
  { id: 5,  color: '#ef6c19', stripe: false, group: 'solid',  name: '5号橙球' },
  { id: 6,  color: '#147a3f', stripe: false, group: 'solid',  name: '6号绿球' },
  { id: 7,  color: '#7d1c24', stripe: false, group: 'solid',  name: '7号棕球' },
  { id: 8,  color: '#14161a', stripe: false, group: 'eight',  name: '8号黑球' },
  { id: 9,  color: '#f5c211', stripe: true,  group: 'stripe', name: '9号花黄' },
  { id: 10, color: '#1854b8', stripe: true,  group: 'stripe', name: '10号花蓝' },
  { id: 11, color: '#d92626', stripe: true,  group: 'stripe', name: '11号花红' },
  { id: 12, color: '#5b2896', stripe: true,  group: 'stripe', name: '12号花紫' },
  { id: 13, color: '#ef6c19', stripe: true,  group: 'stripe', name: '13号花橙' },
  { id: 14, color: '#147a3f', stripe: true,  group: 'stripe', name: '14号花绿' },
  { id: 15, color: '#7d1c24', stripe: true,  group: 'stripe', name: '15号花棕' },
];

// Standard 8-Ball Triangle Rack (8 in center, solid & stripe in back corners)
export function getStandard8BallRack() {
  const R = PHYSICS.R;
  const gap = 0.00025;
  const d = 2 * R + gap;
  const dx = (d * Math.sqrt(3)) / 2;
  const apexX = TABLE.FOOT_SPOT_X;

  const rows = [
    [1],
    [9, 2],
    [3, 8, 10],
    [11, 4, 12, 5],
    [6, 13, 7, 14, 15],
  ];

  const placements = [{ id: 0, x: TABLE.HEAD_STRING_X, z: 0 }];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      placements.push({
        id: row[c],
        x: apexX + r * dx,
        z: (c - (row.length - 1) / 2) * d,
      });
    }
  }
  return placements;
}

// Standard 9-Ball Diamond Rack (1 at apex on foot spot, 9 dead center!)
export function getStandard9BallRack() {
  const R = PHYSICS.R;
  const gap = 0.00025;
  const d = 2 * R + gap;
  const dx = (d * Math.sqrt(3)) / 2;
  const apexX = TABLE.FOOT_SPOT_X;

  const rows = [
    [1],
    [2, 3],
    [4, 9, 5],
    [6, 7],
    [8],
  ];

  const placements = [{ id: 0, x: TABLE.HEAD_STRING_X, z: 0.06 }];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      placements.push({
        id: row[c],
        x: apexX + r * dx,
        z: (c - (row.length - 1) / 2) * d,
      });
    }
  }
  return placements;
}

// Practice drill setups
export function getDrillRack(drillName) {
  switch (drillName) {
    case 'full9':
      return getStandard9BallRack();
    case 'straight':
      return [
        { id: 0, x: -0.45, z: 0.0 },
        { id: 1, x: 0.55, z: 0.0 },
        { id: 2, x: 0.85, z: -0.35 },
        { id: 3, x: 0.85, z: 0.35 },
      ];
    case 'cut':
      return [
        { id: 0, x: -0.55, z: 0.15 },
        { id: 3, x: 0.48, z: -0.18 },
        { id: 6, x: 0.85, z: 0.22 },
        { id: 9, x: 0.05, z: -0.32 },
        { id: 11, x: 0.95, z: -0.42 },
      ];
    case 'bank':
      return [
        { id: 0, x: -0.40, z: 0.25 },
        { id: 2, x: 0.20, z: -0.20 },
        { id: 5, x: 0.65, z: 0.30 },
        { id: 8, x: -0.15, z: -0.35 },
      ];
    case 'masse':
      return [
        { id: 0, x: -0.55, z: 0.05 },
        { id: 8, x: 0.05, z: 0.05 },
        { id: 1, x: 0.72, z: -0.22 },
        { id: 4, x: 0.78, z: 0.28 },
      ];
    case 'full8':
    default:
      return getStandard8BallRack();
  }
}
