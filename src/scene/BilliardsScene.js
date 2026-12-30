import * as THREE from 'three';
import { TABLE, PHYSICS, POCKETS, CUSHION_SEGMENTS, CLOTH_THEMES } from '../physics/constants.js';
import {
  createFeltTexture,
  createWoodTexture,
  createParquetFloorTexture,
  createBallShadowTexture,
  createChalkParticleTexture,
  createProCueTexture,
  createNameplateTexture,
  createBallTexture,
  createPoolHallEnvMap,
} from './textures.js';

/**
 * AAA Tournament 3D Billiards Scene (v2 — ShootersPool / Gold Crown VI Realism)
 * Enhancements:
 *  - Full Atmospheric Luxury Billiards Club Room: oak parquet floor, wainscoted wood walls,
 *    warm brass wall sconces, wall-mounted spare cue rack, and suspended 3-lamp chandelier
 *    (auto-hides in Top-Down view so overhead view is 100% unobstructed!)
 *  - Live Cloth Theme switching (4 tournament cloths) & Pro Cue Style switching (3 pro cues)
 *  - Contact Ambient-Occlusion shadow disk beneath every ball for photorealistic felt grounding
 *  - 3D Translucent Ghost Ball + Legal/Illegal color-coded aim line + Curved Massé Swerve arc
 *    + 3D Tip Hit-Point reticle on the cue ball
 *  - Lightweight 3D VFX system: Blue Master chalk dust puffs, break spark rings, pocket halos
 */
export class BilliardsScene {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0c1118');
    this.scene.fog = new THREE.Fog('#0c1118', 6.4, 16.0);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.04, 32);
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.container.appendChild(this.renderer.domElement);

    this.clothThemeId = localStorage.getItem('realpool_cloth') || 'tournament_teal';
    this.cueStyleId = localStorage.getItem('realpool_cue') || 'ebony_turquoise';

    const theme = CLOTH_THEMES[this.clothThemeId] || CLOTH_THEMES.tournament_teal;
    this.envMap = createPoolHallEnvMap(this.renderer, theme.bounce);
    this.scene.environment = this.envMap;

    // Camera state
    this.cameraMode = 'cue'; // 'cue' | 'top'
    this.cueHeightFactor = 0.1; // [0..1]
    this.isPortrait = false;
    this.camPos = new THREE.Vector3(-1.8, 0.65, 0);
    this.camTarget = new THREE.Vector3(0, 0.03, 0);
    this.camUp = new THREE.Vector3(0, 1, 0);
    this.desiredPos = this.camPos.clone();
    this.desiredTarget = this.camTarget.clone();
    this.desiredUp = this.camUp.clone();
    this.desiredFov = 42;

    this.ballMeshes = new Map();
    this.ballShadows = new Map();
    this.ballShadowTex = createBallShadowTexture();
    this.chalkParticleTex = createChalkParticleTexture();
    this.vfxItems = [];

    this.strikeAnim = {
      active: false,
      startTime: 0,
      pullback: 0,
      duration: 0.105,
      followThrough: 0.095,
    };

    this.raycaster = new THREE.Raycaster();
    this.tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -PHYSICS.R);

    this._setupLights();
    this._buildRoom();
    this._buildTable();
    this._buildCueStick();
    this._buildAimGuides();
    this._buildBallInHandIndicator();

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight('#dcecf7', '#1a1916', 0.52);
    this.scene.add(hemi);

    const mainLight = new THREE.SpotLight('#fff6e6', 5.4, 13, Math.PI * 0.48, 0.55, 1.0);
    mainLight.position.set(0, 2.55, 0);
    mainLight.castShadow = true;
    mainLight.shadow.mapSize.width = 2048;
    mainLight.shadow.mapSize.height = 1024;
    mainLight.shadow.camera.near = 1.0;
    mainLight.shadow.camera.far = 5.2;
    mainLight.shadow.bias = -0.00035;
    mainLight.shadow.radius = 2.4;
    this.scene.add(mainLight);
    this.scene.add(mainLight.target);

    for (const lx of [-0.88, 0, 0.88]) {
      const lamp = new THREE.PointLight('#fff1d8', lx === 0 ? 1.25 : 1.8, 7.2, 1.35);
      lamp.position.set(lx, 1.82, 0);
      this.scene.add(lamp);
    }
  }

  _buildRoom() {
    this.roomGroup = new THREE.Group();

    // 1. Dark Oak Parquet Club Floor
    const floorTex = createParquetFloorTexture();
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.72,
      metalness: 0.06,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 12), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.78;
    floor.receiveShadow = true;
    this.roomGroup.add(floor);

    // 2. Atmospheric Wainscoted Pool Hall Perimeter Walls
    const wallUpperMat = new THREE.MeshStandardMaterial({ color: '#1b232e', roughness: 0.9 });
    const wainscotMat = new THREE.MeshStandardMaterial({ color: '#331f16', roughness: 0.62 });
    const brassTrimMat = new THREE.MeshStandardMaterial({ color: '#b8944a', roughness: 0.32, metalness: 0.82 });
    const sconceGlowMat = new THREE.MeshBasicMaterial({ color: '#ffe5ad' });

    const roomW = 9.4;
    const roomD = 7.2;
    const walls = [
      { x: 0, z: -roomD / 2, ry: 0, len: roomW },
      { x: 0, z: roomD / 2, ry: Math.PI, len: roomW },
      { x: -roomW / 2, z: 0, ry: Math.PI / 2, len: roomD },
      { x: roomW / 2, z: 0, ry: -Math.PI / 2, len: roomD },
    ];

    for (const w of walls) {
      const wg = new THREE.Group();
      // Upper plaster wall
      const upper = new THREE.Mesh(new THREE.PlaneGeometry(w.len, 3.2), wallUpperMat);
      upper.position.y = 1.6;
      wg.add(upper);

      // Lower mahogany wood wainscot paneling
      const lower = new THREE.Mesh(new THREE.PlaneGeometry(w.len, 1.15), wainscotMat);
      lower.position.set(0, -0.22, 0.01);
      wg.add(lower);

      // Chair-rail molding
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w.len, 0.055, 0.04), wainscotMat);
      rail.position.set(0, 0.36, 0.02);
      wg.add(rail);

      // Warm Wall Sconces (elevated neatly above HUD sightline!)
      for (const sx of [-w.len * 0.28, w.len * 0.28]) {
        const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.06), brassTrimMat);
        bracket.position.set(sx, 1.38, 0.04);
        wg.add(bracket);
        const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.05, 0.16, 12), sconceGlowMat);
        shade.position.set(sx, 1.49, 0.07);
        wg.add(shade);
      }

      wg.position.set(w.x, 0, w.z);
      wg.rotation.y = w.ry;
      this.roomGroup.add(wg);
    }

    // 3. Wall-Mounted Spare Cue Rack on far wall (+X wall)
    const rackGroup = new THREE.Group();
    const rackBack = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.55, 0.04), wainscotMat);
    rackGroup.add(rackBack);
    const spareShaftMat = new THREE.MeshStandardMaterial({ color: '#dec08e', roughness: 0.4 });
    const spareButtMat = new THREE.MeshStandardMaterial({ color: '#1b1615', roughness: 0.35 });
    for (let i = 0; i < 5; i++) {
      const cx = (i - 2) * 0.16;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.01, 0.72, 8), spareShaftMat);
      shaft.position.set(cx, 0.32, 0.05);
      rackGroup.add(shaft);
      const butt = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.014, 0.68, 8), spareButtMat);
      butt.position.set(cx, -0.36, 0.05);
      rackGroup.add(butt);
    }
    rackGroup.position.set(roomW / 2 - 0.06, 0.48, 0);
    rackGroup.rotation.y = -Math.PI / 2;
    this.roomGroup.add(rackGroup);

    // 4. Suspended 3-Shade Tournament Linear Pool Chandelier (auto-hides in Top-Down mode!)
    this.chandelier = new THREE.Group();
    const barMat = new THREE.MeshStandardMaterial({ color: '#1b1d22', roughness: 0.35, metalness: 0.75 });
    const shadeOuterMat = new THREE.MeshStandardMaterial({ color: '#142d26', roughness: 0.3, metalness: 0.4 });
    const diffuserMat = new THREE.MeshBasicMaterial({ color: '#fff7e5' });

    // Main horizontal canopy bar
    const mainBar = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.045, 0.06), barMat);
    this.chandelier.add(mainBar);

    // Ceiling suspension rods
    for (const rx of [-0.72, 0.72]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.3, 10), brassTrimMat);
      rod.position.set(rx, 0.65, 0);
      this.chandelier.add(rod);
    }

    // 3 classic beveled tournament lamp shades
    for (const lx of [-0.74, 0, 0.74]) {
      const shade = new THREE.Mesh(
        new THREE.ConeGeometry(0.24, 0.16, 20, 1, true),
        shadeOuterMat
      );
      shade.position.set(lx, -0.09, 0);
      this.chandelier.add(shade);

      const trimRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.008, 8, 24), brassTrimMat);
      trimRing.rotation.x = Math.PI / 2;
      trimRing.position.set(lx, -0.17, 0);
      this.chandelier.add(trimRing);

      const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.22, 20), diffuserMat);
      bulb.rotation.x = Math.PI / 2;
      bulb.position.set(lx, -0.15, 0);
      this.chandelier.add(bulb);
    }

    this.chandelier.position.set(0, 1.82, 0);
    this.roomGroup.add(this.chandelier);

    this.scene.add(this.roomGroup);
  }

  _makeK66CushionMesh(seg, thickness, height, material) {
    const noseY = PHYSICS.R * 1.27;
    const shape = new THREE.Shape();
    shape.moveTo(0, noseY);
    shape.lineTo(0.014, 0.002);
    shape.lineTo(thickness, 0.002);
    shape.lineTo(thickness, height);
    shape.lineTo(0.004, height - 0.003);
    shape.closePath();

    const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
      depth: seg.len,
      bevelEnabled: true,
      bevelThickness: 0.002,
      bevelSize: 0.0015,
      bevelSegments: 2,
    });
    extrudeGeo.translate(0, 0, -seg.len * 0.5);

    const mesh = new THREE.Mesh(extrudeGeo, material);
    const midX = (seg.ax + seg.bx) * 0.5;
    const midZ = (seg.az + seg.bz) * 0.5;

    const outX = -seg.nx;
    const outZ = -seg.nz;
    const alongX = seg.nz;
    const alongZ = -seg.nx;

    const basis = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(outX, 0, outZ),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(alongX, 0, alongZ)
    );
    mesh.quaternion.setFromRotationMatrix(basis);
    mesh.position.set(midX, 0, midZ);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  _makeChamferedWoodRail(length, width, height, material, rotate90 = false) {
    const hw = width * 0.5;
    const ch = 0.008;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, 0);
    shape.lineTo(hw, 0);
    shape.lineTo(hw, height - ch);
    shape.lineTo(hw - ch, height);
    shape.lineTo(-hw + ch, height);
    shape.lineTo(-hw, height - ch);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: length,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.003,
      bevelSegments: 2,
    });
    geo.translate(0, 0, -length * 0.5);

    const mesh = new THREE.Mesh(geo, material);
    if (!rotate90) mesh.rotation.y = Math.PI / 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  _buildTable() {
    const HL = TABLE.HALF_L;
    const HW = TABLE.HALF_W;
    const RW = TABLE.RAIL_WIDTH;
    const RH = TABLE.RAIL_HEIGHT;

    const theme = CLOTH_THEMES[this.clothThemeId] || CLOTH_THEMES.tournament_teal;
    const feltTex = createFeltTexture(this.clothThemeId);
    const woodTex = createWoodTexture();

    const tableGroup = new THREE.Group();

    this.feltMat = new THREE.MeshStandardMaterial({
      map: feltTex,
      roughness: 0.9,
      metalness: 0.0,
    });
    this.cushionMat = new THREE.MeshStandardMaterial({
      color: theme.cushion,
      roughness: 0.84,
      metalness: 0.0,
    });
    this.jawMat = new THREE.MeshStandardMaterial({
      color: theme.jaw,
      roughness: 0.86,
      metalness: 0.0,
    });

    const woodMat = new THREE.MeshPhysicalMaterial({
      map: woodTex,
      roughness: 0.28,
      metalness: 0.04,
      clearcoat: 0.48,
      clearcoatRoughness: 0.22,
    });
    const brushedMetalMat = new THREE.MeshStandardMaterial({
      color: '#b8b2a6',
      roughness: 0.26,
      metalness: 0.88,
    });
    const darkRubberMat = new THREE.MeshStandardMaterial({
      color: '#171617',
      roughness: 0.82,
      metalness: 0.05,
    });
    const holeMat = new THREE.MeshBasicMaterial({ color: '#030506' });
    const pocketWallMat = new THREE.MeshStandardMaterial({
      color: '#0e0d0e',
      roughness: 0.92,
      side: THREE.BackSide,
    });

    // 1. Slate Bed Felt Playing Surface
    const feltMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(TABLE.LENGTH + 0.14, TABLE.WIDTH + 0.14),
      this.feltMat
    );
    feltMesh.rotation.x = -Math.PI / 2;
    feltMesh.position.y = 0;
    feltMesh.receiveShadow = true;
    tableGroup.add(feltMesh);

    // 2. Real K-66 Profile Beveled Cushions & Pocket Jaw Facings
    const cushionThickness = 0.046;
    for (const seg of CUSHION_SEGMENTS) {
      if (seg.kind === 'rail') {
        tableGroup.add(this._makeK66CushionMesh(seg, cushionThickness, RH, this.cushionMat));
      } else {
        tableGroup.add(this._makeK66CushionMesh(seg, 0.022, RH, this.jawMat));
      }
    }

    // 3. Flush-Mounted Gold Crown VI Pockets & Castings
    const railTopY = RH + 0.006;
    const frameH = 0.056;
    const frameBottomY = railTopY - frameH;

    for (const p of POCKETS) {
      const pit = new THREE.Mesh(new THREE.CylinderGeometry(p.r * 1.01, p.r * 0.86, 0.18, 32), holeMat);
      pit.position.set(p.x, -0.088, p.z);
      tableGroup.add(pit);

      const dropCup = new THREE.Mesh(
        new THREE.CylinderGeometry(p.r * 1.15, p.r * 0.88, 0.17, 24),
        darkRubberMat
      );
      dropCup.position.set(p.x, -0.105, p.z);
      tableGroup.add(dropCup);

      const disk = new THREE.Mesh(new THREE.CircleGeometry(p.r * 1.01, 32), holeMat);
      disk.rotation.x = -Math.PI / 2;
      disk.position.set(p.x, 0.001, p.z);
      tableGroup.add(disk);

      const liner = new THREE.Mesh(
        new THREE.CylinderGeometry(p.r * 1.02, p.r * 1.02, RH + 0.01, 32, 1, true),
        pocketWallMat
      );
      liner.position.set(p.x, RH * 0.5, p.z);
      tableGroup.add(liner);

      const lipTorus = new THREE.Mesh(
        new THREE.TorusGeometry(p.r + 0.007, 0.0085, 10, 32),
        darkRubberMat
      );
      lipTorus.rotation.x = Math.PI / 2;
      lipTorus.position.set(p.x, railTopY - 0.001, p.z);
      tableGroup.add(lipTorus);

      let arcStart = 0;
      let arcLen = Math.PI * 1.45;
      if (p.type === 'corner') {
        const outAngle = Math.atan2(p.z, p.x);
        arcStart = outAngle - arcLen * 0.5;
      } else {
        arcLen = Math.PI * 1.15;
        const outAngle = p.z > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        arcStart = outAngle - arcLen * 0.5;
      }

      const outerR = p.r + 0.048;
      const innerR = p.r + 0.012;
      const castShape = new THREE.Shape();
      castShape.absarc(0, 0, outerR, arcStart, arcStart + arcLen, false);
      castShape.absarc(0, 0, innerR, arcStart + arcLen, arcStart, true);
      castShape.closePath();

      const castGeo = new THREE.ExtrudeGeometry(castShape, {
        depth: frameH - 0.002,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.002,
        bevelSegments: 2,
      });
      castGeo.rotateX(Math.PI / 2);

      const casting = new THREE.Mesh(castGeo, brushedMetalMat);
      casting.position.set(p.x, railTopY + 0.001, p.z);
      casting.castShadow = true;
      casting.receiveShadow = true;
      tableGroup.add(casting);
    }

    // 4. Chamfered Hand-Rubbed Walnut Top Rails
    const outerOffset = cushionThickness - 0.004;
    const woodThick = RW - outerOffset;
    const longSpan = HL - TABLE.CORNER_CUT - TABLE.SIDE_CUT - 0.006;
    const longCenterX = TABLE.SIDE_CUT + longSpan * 0.5 + 0.003;
    const longZ = HW + outerOffset + woodThick * 0.5;

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const rail = this._makeChamferedWoodRail(longSpan, woodThick, frameH, woodMat, false);
        rail.position.set(sx * longCenterX, frameBottomY, sz * longZ);
        tableGroup.add(rail);
      }
    }

    const shortSpan = TABLE.WIDTH - 2 * TABLE.CORNER_CUT - 0.006;
    const shortX = HL + outerOffset + woodThick * 0.5;
    for (const sx of [-1, 1]) {
      const rail = this._makeChamferedWoodRail(shortSpan, woodThick, frameH, woodMat, true);
      rail.position.set(sx * shortX, frameBottomY, 0);
      tableGroup.add(rail);
    }

    // 5. Inlaid Pearl Lozenge Sights & Nameplate
    const diamondShape = new THREE.Shape();
    diamondShape.moveTo(0, 0.011);
    diamondShape.lineTo(0.0055, 0);
    diamondShape.lineTo(0, -0.011);
    diamondShape.lineTo(-0.0055, 0);
    diamondShape.closePath();
    const diamondGeo = new THREE.ExtrudeGeometry(diamondShape, { depth: 0.0015, bevelEnabled: false });
    diamondGeo.rotateX(-Math.PI / 2);

    const pearlMat = new THREE.MeshPhysicalMaterial({
      color: '#f4eedf',
      roughness: 0.14,
      metalness: 0.15,
      clearcoat: 1.0,
    });
    const dY = railTopY + 0.0032;

    for (let i = 1; i <= 7; i++) {
      if (i === 4) continue;
      const x = -HL + (i / 8) * TABLE.LENGTH;
      for (const sz of [-1, 1]) {
        const d = new THREE.Mesh(diamondGeo, pearlMat);
        d.position.set(x, dY, sz * longZ);
        tableGroup.add(d);
      }
    }
    for (let i = 1; i <= 3; i++) {
      const z = -HW + (i / 4) * TABLE.WIDTH;
      for (const sx of [-1, 1]) {
        const d = new THREE.Mesh(diamondGeo, pearlMat);
        d.rotation.y = Math.PI / 2;
        d.position.set(sx * shortX, dY, z);
        tableGroup.add(d);
      }
    }

    const plateMat = new THREE.MeshStandardMaterial({
      map: createNameplateTexture(),
      roughness: 0.3,
      metalness: 0.78,
    });
    const nameplate = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.002, 0.036), plateMat);
    nameplate.rotation.y = Math.PI / 2;
    nameplate.position.set(-shortX, dY + 0.0005, 0);
    tableGroup.add(nameplate);

    // 6. Master Blue Chalk Cube on Rail
    const chalkGroup = new THREE.Group();
    const chalkBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.023, 0.022, 0.023),
      new THREE.MeshStandardMaterial({ color: '#1b4f8c', roughness: 0.85 })
    );
    chalkBody.castShadow = true;
    chalkGroup.add(chalkBody);
    const chalkTop = new THREE.Mesh(
      new THREE.BoxGeometry(0.021, 0.002, 0.021),
      new THREE.MeshStandardMaterial({ color: '#3980cf', roughness: 0.96 })
    );
    chalkTop.position.y = 0.011;
    chalkGroup.add(chalkTop);
    const chalkHollow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.007, 0.005, 0.0025, 16),
      new THREE.MeshStandardMaterial({ color: '#2664ab', roughness: 0.98 })
    );
    chalkHollow.position.y = 0.0112;
    chalkGroup.add(chalkHollow);
    chalkGroup.position.set(0.84, railTopY + 0.014, -(longZ + 0.005));
    chalkGroup.rotation.y = 0.38;
    tableGroup.add(chalkGroup);

    // 7. Tournament Cabinet Apron & Pedestal Legs
    const cabinetMat = new THREE.MeshPhysicalMaterial({
      color: '#191311',
      roughness: 0.36,
      metalness: 0.08,
      clearcoat: 0.35,
    });
    const apronL = TABLE.LENGTH + RW * 1.72;
    const apronW = TABLE.WIDTH + RW * 1.72;

    const apron = new THREE.Mesh(new THREE.BoxGeometry(apronL, 0.21, apronW), cabinetMat);
    apron.position.y = frameBottomY - 0.105;
    apron.receiveShadow = true;
    tableGroup.add(apron);

    const trimStrip = new THREE.Mesh(
      new THREE.BoxGeometry(apronL + 0.012, 0.018, apronW + 0.012),
      brushedMetalMat
    );
    trimStrip.position.y = frameBottomY - 0.016;
    tableGroup.add(trimStrip);

    const lowerApron = new THREE.Mesh(new THREE.BoxGeometry(apronL - 0.08, 0.06, apronW - 0.08), cabinetMat);
    lowerApron.position.y = frameBottomY - 0.235;
    tableGroup.add(lowerApron);

    for (const sx of [-1, 1]) {
      const pedGroup = new THREE.Group();
      const legBody = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.50, 0.92), cabinetMat);
      legBody.position.y = -0.50;
      pedGroup.add(legBody);

      const legTrim = new THREE.Mesh(new THREE.BoxGeometry(0.246, 0.44, 0.06), brushedMetalMat);
      legTrim.position.y = -0.50;
      pedGroup.add(legTrim);

      for (const sz of [-0.34, 0.34]) {
        const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.072, 0.045, 20), brushedMetalMat);
        foot.position.set(0, -0.758, sz);
        pedGroup.add(foot);
      }

      pedGroup.position.x = sx * 0.78;
      tableGroup.add(pedGroup);
    }

    this.scene.add(tableGroup);
  }

  /**
   * Switch Cloth Theme Live (instant felt + cushion + reflection bounce update!)
   */
  setClothTheme(themeId) {
    const theme = CLOTH_THEMES[themeId];
    if (!theme) return;
    this.clothThemeId = themeId;
    localStorage.setItem('realpool_cloth', themeId);
    this.feltMat.map = createFeltTexture(themeId);
    this.feltMat.needsUpdate = true;
    this.cushionMat.color.set(theme.cushion);
    this.jawMat.color.set(theme.jaw);
    this.envMap = createPoolHallEnvMap(this.renderer, theme.bounce);
    this.scene.environment = this.envMap;
  }

  /**
   * Switch Pro Cue Style Live
   */
  setCueStyle(styleId) {
    this.cueStyleId = styleId;
    localStorage.setItem('realpool_cue', styleId);
    if (this.cueMat) {
      this.cueMat.map = createProCueTexture(styleId);
      this.cueMat.roughness = styleId === 'carbon_pro' ? 0.36 : 0.26;
      this.cueMat.needsUpdate = true;
    }
  }

  _buildCueStick() {
    this.cuePivot = new THREE.Group();
    this.cueElevGroup = new THREE.Group();
    this.cueStickMeshGroup = new THREE.Group();

    const L = 1.47;
    const profile = [
      new THREE.Vector2(0.0001, 0.0),
      new THREE.Vector2(0.0032, 0.0008),
      new THREE.Vector2(0.0054, 0.0024),
      new THREE.Vector2(0.00625, 0.0046),
      new THREE.Vector2(0.00625, 0.0085),
      new THREE.Vector2(0.00632, 0.027),
      new THREE.Vector2(0.00655, 0.28),
      new THREE.Vector2(0.0082, 0.50),
      new THREE.Vector2(0.0106, 0.735),
      new THREE.Vector2(0.0109, 0.772),
      new THREE.Vector2(0.0127, 1.005),
      new THREE.Vector2(0.0148, 1.325),
      new THREE.Vector2(0.0157, 1.430),
      new THREE.Vector2(0.0157, 1.454),
      new THREE.Vector2(0.0138, 1.455),
      new THREE.Vector2(0.0122, 1.468),
      new THREE.Vector2(0.0001, 1.470),
    ];

    const cueGeo = new THREE.LatheGeometry(profile, 32);
    const posAttr = cueGeo.attributes.position;
    const uvAttr = cueGeo.attributes.uv;
    for (let i = 0; i < posAttr.count; i++) {
      uvAttr.setY(i, 1 - posAttr.getY(i) / L);
    }
    uvAttr.needsUpdate = true;

    this.cueMat = new THREE.MeshPhysicalMaterial({
      map: createProCueTexture(this.cueStyleId),
      roughness: this.cueStyleId === 'carbon_pro' ? 0.36 : 0.26,
      metalness: 0.08,
      clearcoat: 0.62,
      clearcoatRoughness: 0.18,
    });

    const cueMesh = new THREE.Mesh(cueGeo, this.cueMat);
    cueMesh.rotation.z = Math.PI / 2;
    cueMesh.castShadow = true;
    this.cueStickMeshGroup.add(cueMesh);

    // 3D Tip Contact Crosshair Dot projected on the cue ball's striking face!
    this.cueTipReticle = new THREE.Mesh(
      new THREE.SphereGeometry(0.0038, 12, 12),
      new THREE.MeshBasicMaterial({ color: '#ff3b5c', transparent: true, opacity: 0.9 })
    );
    this.cueTipReticle.visible = false;
    this.cuePivot.add(this.cueTipReticle);

    this.cueElevGroup.add(this.cueStickMeshGroup);
    this.cuePivot.add(this.cueElevGroup);
    this.scene.add(this.cuePivot);
  }

  _buildAimGuides() {
    this.guideGroup = new THREE.Group();
    const y = 0.0028;

    // 1. Primary Aim Line
    this.aimMat = new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.78 });
    this.aimLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, y, 0), new THREE.Vector3(1, y, 0)]),
      this.aimMat
    );
    this.guideGroup.add(this.aimLine);

    // 2. Floor Ghost Ring + Translucent 3D Ghost Ball Sphere (huge visibility upgrade in Cue-Stick View!)
    this.ghostRingMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    });
    this.ghostRing = new THREE.Mesh(
      new THREE.RingGeometry(PHYSICS.R * 0.86, PHYSICS.R * 1.02, 32),
      this.ghostRingMat
    );
    this.ghostRing.rotation.x = -Math.PI / 2;
    this.ghostRing.position.y = y + 0.001;
    this.guideGroup.add(this.ghostRing);

    this.ghostSphereMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.22,
      roughness: 0.15,
      depthWrite: false,
    });
    this.ghostSphere = new THREE.Mesh(new THREE.SphereGeometry(PHYSICS.R * 0.99, 24, 18), this.ghostSphereMat);
    this.ghostSphere.position.y = PHYSICS.R;
    this.guideGroup.add(this.ghostSphere);

    // 3. Object-Ball Predicted Trajectory Line
    this.objectLineMat = new THREE.LineBasicMaterial({ color: '#45f5b0', transparent: true, opacity: 0.92 });
    this.objectLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, y, 0), new THREE.Vector3(1, y, 0)]),
      this.objectLineMat
    );
    this.guideGroup.add(this.objectLine);

    // 4. Cue-Ball Deflection / Tangent Line
    this.deflectLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, y, 0), new THREE.Vector3(1, y, 0)]),
      new THREE.LineBasicMaterial({ color: '#ffcf5c', transparent: true, opacity: 0.72 })
    );
    this.guideGroup.add(this.deflectLine);

    // 5. Real-Time Curved Massé / Swerve Preview Arc (Cyan!)
    const maxCurvePts = 64;
    const curvePositions = new Float32Array(maxCurvePts * 3);
    const curveGeo = new THREE.BufferGeometry();
    curveGeo.setAttribute('position', new THREE.BufferAttribute(curvePositions, 3));
    curveGeo.setDrawRange(0, 0);
    this.swerveLine = new THREE.Line(
      curveGeo,
      new THREE.LineBasicMaterial({ color: '#38e8ff', transparent: true, opacity: 0.9 })
    );
    this.swerveLine.visible = false;
    this.guideGroup.add(this.swerveLine);

    this.scene.add(this.guideGroup);
  }

  _buildBallInHandIndicator() {
    const geo = new THREE.RingGeometry(PHYSICS.R * 1.15, PHYSICS.R * 1.55, 32);
    const mat = new THREE.MeshBasicMaterial({
      color: '#38e89c',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    this.bihRing = new THREE.Mesh(geo, mat);
    this.bihRing.rotation.x = -Math.PI / 2;
    this.bihRing.position.y = 0.003;
    this.bihRing.visible = false;
    this.scene.add(this.bihRing);
  }

  /**
   * Spawn 3D Particle VFX (Chalk Dust Puff, Break Spark, Pocket Drop Halo)
   */
  spawnVfx(ev) {
    if (ev.type === 'chalk_puff') {
      const count = ev.miscue ? 18 : 12;
      const positions = new Float32Array(count * 3);
      const vels = [];
      for (let i = 0; i < count; i++) {
        positions[i * 3] = ev.x + (Math.random() - 0.5) * 0.012;
        positions[i * 3 + 1] = ev.y + (Math.random() - 0.5) * 0.01;
        positions[i * 3 + 2] = ev.z + (Math.random() - 0.5) * 0.012;
        vels.push({
          vx: ev.dirX * (0.12 + Math.random() * 0.25) + (Math.random() - 0.5) * 0.22,
          vy: 0.08 + Math.random() * 0.22,
          vz: ev.dirZ * (0.12 + Math.random() * 0.25) + (Math.random() - 0.5) * 0.22,
        });
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.PointsMaterial({
        map: this.chalkParticleTex,
        size: 0.022 + ev.intensity * 0.016,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.NormalBlending,
      });
      const pts = new THREE.Points(geo, mat);
      this.scene.add(pts);
      this.vfxItems.push({ kind: 'points', mesh: pts, vels, age: 0, life: 0.58 });
    } else if (ev.type === 'pocket_ring' || ev.type === 'impact_spark') {
      const isPocket = ev.type === 'pocket_ring';
      const geo = new THREE.RingGeometry(
        isPocket ? 0.035 : 0.008,
        isPocket ? 0.068 : 0.022,
        24
      );
      const mat = new THREE.MeshBasicMaterial({
        color: isPocket ? ev.color || '#22d39c' : '#fff4cf',
        transparent: true,
        opacity: isPocket ? 0.75 : 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(ev.x, isPocket ? 0.004 : PHYSICS.R, ev.z);
      this.scene.add(mesh);
      this.vfxItems.push({
        kind: 'ring',
        mesh,
        age: 0,
        life: isPocket ? 0.45 : 0.18,
        maxScale: isPocket ? 1.85 : 2.3,
      });
    }
  }

  updateVfx(dt) {
    for (let i = this.vfxItems.length - 1; i >= 0; i--) {
      const item = this.vfxItems[i];
      item.age += dt;
      const t = item.age / item.life;
      if (t >= 1) {
        this.scene.remove(item.mesh);
        item.mesh.geometry.dispose();
        item.mesh.material.dispose();
        this.vfxItems.splice(i, 1);
        continue;
      }

      if (item.kind === 'points') {
        const pos = item.mesh.geometry.attributes.position;
        for (let k = 0; k < item.vels.length; k++) {
          const v = item.vels[k];
          pos.setXYZ(
            k,
            pos.getX(k) + v.vx * dt,
            pos.getY(k) + v.vy * dt,
            pos.getZ(k) + v.vz * dt
          );
          v.vx *= 0.93;
          v.vy = v.vy * 0.93 - 0.12 * dt;
          v.vz *= 0.93;
        }
        pos.needsUpdate = true;
        item.mesh.material.opacity = (1 - t) * 0.72;
      } else if (item.kind === 'ring') {
        const s = 1 + (item.maxScale - 1) * (1 - (1 - t) * (1 - t));
        item.mesh.scale.set(s, s, 1);
        item.mesh.material.opacity = (1 - t) * 0.75;
      }
    }
  }

  syncBallMeshes(balls) {
    const presentIds = new Set(balls.map((b) => b.id));

    for (const [id, mesh] of this.ballMeshes.entries()) {
      if (!presentIds.has(id)) {
        this.scene.remove(mesh);
        this.ballMeshes.delete(id);
        const sh = this.ballShadows.get(id);
        if (sh) {
          this.scene.remove(sh);
          this.ballShadows.delete(id);
        }
      }
    }

    const sphereGeo = new THREE.SphereGeometry(PHYSICS.R, 36, 26);
    const shadowGeo = new THREE.PlaneGeometry(PHYSICS.R * 2.55, PHYSICS.R * 2.55);

    for (const b of balls) {
      let mesh = this.ballMeshes.get(b.id);
      let shadow = this.ballShadows.get(b.id);

      if (!mesh) {
        const tex = createBallTexture(b.id);
        const mat = new THREE.MeshPhysicalMaterial({
          map: tex,
          roughness: 0.075,
          metalness: 0.02,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          reflectivity: 0.96,
          envMapIntensity: 1.25,
        });
        mesh = new THREE.Mesh(sphereGeo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.scene.add(mesh);
        this.ballMeshes.set(b.id, mesh);

        const shMat = new THREE.MeshBasicMaterial({
          map: this.ballShadowTex,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        });
        shadow = new THREE.Mesh(shadowGeo, shMat);
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = 0.0009;
        this.scene.add(shadow);
        this.ballShadows.set(b.id, shadow);
      }

      const visible = !(b.pocketed && !b.falling);
      mesh.visible = visible;
      mesh.position.set(b.x, b.y, b.z);
      mesh.quaternion.set(b.qx, b.qy, b.qz, b.qw);

      if (shadow) {
        shadow.visible = !b.pocketed;
        shadow.position.set(b.x, 0.0009, b.z);
      }
    }
  }

  triggerStrikeAnimation(power) {
    this.strikeAnim.active = true;
    this.strikeAnim.startTime = performance.now() / 1000;
    this.strikeAnim.pullback = 0.05 + power * 0.34;
  }

  updateCueAndGuides({
    cueBall,
    aimAngle,
    power,
    tipX,
    tipY,
    elevation,
    visible,
    guideData,
    guideMode,
    targetLegal = true,
    ballInHand,
    bihValid,
  }) {
    if (ballInHand && cueBall && !cueBall.pocketed) {
      this.bihRing.visible = true;
      this.bihRing.position.set(cueBall.x, 0.003, cueBall.z);
      this.bihRing.material.color.set(bihValid ? '#38e89c' : '#ff4d4f');
    } else {
      this.bihRing.visible = false;
    }

    const now = performance.now() / 1000;
    if (this.strikeAnim.active) {
      const elapsed = now - this.strikeAnim.startTime;
      if (elapsed < this.strikeAnim.duration) {
        const t = elapsed / this.strikeAnim.duration;
        const ease = t * t;
        const offset = this.strikeAnim.pullback * (1 - ease) - this.strikeAnim.followThrough * ease;
        this.cuePivot.visible = true;
        this.cueStickMeshGroup.position.x = -(PHYSICS.R + 0.012 + offset);
      } else if (elapsed < this.strikeAnim.duration + 0.25) {
        this.cuePivot.visible = true;
        this.cueStickMeshGroup.position.x = -(PHYSICS.R - 0.04);
      } else {
        this.strikeAnim.active = false;
        this.cuePivot.visible = false;
      }
      this.cueTipReticle.visible = false;
      this.guideGroup.visible = false;
      return;
    }

    if (!visible || !cueBall || cueBall.pocketed || ballInHand) {
      this.cuePivot.visible = false;
      this.guideGroup.visible = false;
      return;
    }

    this.cuePivot.visible = true;
    this.cuePivot.position.set(cueBall.x, cueBall.y, cueBall.z);
    this.cuePivot.rotation.set(0, -aimAngle, 0);

    const effElev = Math.max(2.5, elevation);
    const elevRad = (effElev * Math.PI) / 180;
    this.cueElevGroup.rotation.set(0, 0, -elevRad);

    const R = PHYSICS.R;
    const pullbackDist = 0.016 + power * 0.34;
    this.cueStickMeshGroup.position.set(
      -(R + pullbackDist),
      tipY * R * 0.72,
      tipX * R * 0.72
    );

    // Show tiny red hit-point dot on back of cue ball when applying English / Follow / Draw
    const hasSpin = Math.hypot(tipX, tipY) > 0.05;
    this.cueTipReticle.visible = hasSpin;
    if (hasSpin) {
      const cBack = Math.sqrt(Math.max(0.1, 1 - tipX * tipX - tipY * tipY));
      this.cueTipReticle.position.set(-cBack * R * 1.01, tipY * R * 0.78, tipX * R * 0.78);
    }

    if (guideMode === 'off' || !guideData) {
      this.guideGroup.visible = false;
      return;
    }

    this.guideGroup.visible = true;
    const y = 0.0028;
    const { start, ghost, objectLine, cueDeflectLine, railBounceLine, swerveCurve } = guideData;

    // Color-code Legal vs Illegal Target Ball!
    const isIllegalHit = guideData.hitType === 'ball' && !targetLegal;
    this.aimMat.color.set(isIllegalHit ? '#ff5564' : '#ffffff');
    this.ghostRingMat.color.set(isIllegalHit ? '#ff4f5e' : '#ffffff');
    this.ghostSphereMat.color.set(isIllegalHit ? '#ff4f5e' : '#e8fff7');
    this.objectLineMat.color.set(isIllegalHit ? '#ff5564' : '#45f5b0');

    const maxRayLen = guideMode === 'short' ? 0.62 : 4.0;
    const dx = ghost.x - start.x;
    const dz = ghost.z - start.z;
    const fullDist = Math.hypot(dx, dz) || 0.001;
    const drawDist = Math.min(fullDist, maxRayLen);
    const endX = start.x + (dx / fullDist) * drawDist;
    const endZ = start.z + (dz / fullDist) * drawDist;

    this._setLine(this.aimLine, start.x, y, start.z, endX, y, endZ);

    const showImpact = guideMode === 'full' || fullDist <= maxRayLen + 0.42;
    const showGhost = showImpact && guideData.hitType !== 'none';
    this.ghostRing.visible = showGhost;
    this.ghostSphere.visible = showGhost && guideData.hitType === 'ball';
    if (showGhost) {
      this.ghostRing.position.set(ghost.x, y + 0.001, ghost.z);
      this.ghostSphere.position.set(ghost.x, PHYSICS.R, ghost.z);
    }

    if (showImpact && objectLine) {
      this.objectLine.visible = true;
      const scale = guideMode === 'short' ? 0.45 : 1.0;
      this._setLine(
        this.objectLine,
        objectLine.x1, y, objectLine.z1,
        objectLine.x1 + (objectLine.x2 - objectLine.x1) * scale,
        y,
        objectLine.z1 + (objectLine.z2 - objectLine.z1) * scale
      );
    } else if (showImpact && railBounceLine && guideMode === 'full') {
      this.objectLine.visible = true;
      this._setLine(
        this.objectLine,
        railBounceLine.x1, y, railBounceLine.z1,
        railBounceLine.x2, y, railBounceLine.z2
      );
    } else {
      this.objectLine.visible = false;
    }

    if (showImpact && cueDeflectLine && guideMode === 'full') {
      this.deflectLine.visible = true;
      this._setLine(
        this.deflectLine,
        cueDeflectLine.x1, y, cueDeflectLine.z1,
        cueDeflectLine.x2, y, cueDeflectLine.z2
      );
    } else {
      this.deflectLine.visible = false;
    }

    // Real-Time Curved Massé / Swerve Arc Preview!
    if (swerveCurve && swerveCurve.length >= 2) {
      const posAttr = this.swerveLine.geometry.attributes.position;
      const count = Math.min(swerveCurve.length, posAttr.count);
      for (let i = 0; i < count; i++) {
        posAttr.setXYZ(i, swerveCurve[i].x, y + 0.0015, swerveCurve[i].z);
      }
      posAttr.needsUpdate = true;
      this.swerveLine.geometry.setDrawRange(0, count);
      this.swerveLine.visible = true;
    } else {
      this.swerveLine.visible = false;
    }
  }

  _setLine(lineObj, x1, y1, z1, x2, y2, z2) {
    const pos = lineObj.geometry.attributes.position;
    pos.setXYZ(0, x1, y1, z1);
    pos.setXYZ(1, x2, y2, z2);
    pos.needsUpdate = true;
  }

  setCameraMode(mode) {
    this.cameraMode = mode;
  }

  setCueCameraHeight(factor) {
    this.cueHeightFactor = Math.max(0, Math.min(1, factor));
    return this.cueHeightFactor;
  }

  toggleCameraMode() {
    this.cameraMode = this.cameraMode === 'cue' ? 'top' : 'cue';
    return this.cameraMode;
  }

  updateCamera({ cueBall, aimAngle, elevation, isMoving, ballInHand, dt }) {
    const aspect = this.renderer.domElement.clientWidth / Math.max(1, this.renderer.domElement.clientHeight);
    this.isPortrait = aspect < 0.92;

    const inTop = this.cameraMode === 'top' || ballInHand;
    // Hide overhead chandelier when in Top-Down mode so overhead view is 100% unobstructed!
    if (this.chandelier) {
      this.chandelier.visible = !inTop;
    }

    if (inTop) {
      const tableTotalL = TABLE.LENGTH + TABLE.RAIL_WIDTH * 2.2 + 0.34;
      const tableTotalW = TABLE.WIDTH + TABLE.RAIL_WIDTH * 2.2 + 0.28;

      this.desiredFov = 36;
      const vFovRad = (this.desiredFov * Math.PI) / 180;
      const tanHalfV = Math.tan(vFovRad / 2);
      const tanHalfH = tanHalfV * aspect;

      let hReq;
      if (this.isPortrait) {
        const hForLength = (tableTotalL * 0.5) / tanHalfV;
        const hForWidth = (tableTotalW * 0.5) / tanHalfH;
        hReq = Math.max(hForLength, hForWidth) * 1.07;
        this.desiredPos.set(0, hReq, 0.001);
        this.desiredTarget.set(0, 0, 0);
        this.desiredUp.set(1, 0, 0);
      } else {
        const hForWidth = (tableTotalW * 0.5) / tanHalfV;
        const hForLength = (tableTotalL * 0.5) / tanHalfH;
        hReq = Math.max(hForWidth, hForLength) * 1.10;
        this.desiredPos.set(0, hReq, 0.001);
        this.desiredTarget.set(0, 0, 0);
        this.desiredUp.set(0, 0, -1);
      }
    } else {
      const cx = cueBall && !cueBall.pocketed ? cueBall.x : 0;
      const cz = cueBall && !cueBall.pocketed ? cueBall.z : 0;
      const dirX = Math.cos(aimAngle);
      const dirZ = Math.sin(aimAngle);

      if (isMoving) {
        this.desiredFov = 45;
        const backDist = this.isPortrait ? 1.55 : 1.35;
        const height = this.isPortrait ? 1.18 : 0.92;
        this.desiredPos.set(
          THREE.MathUtils.clamp(cx - dirX * backDist, -2.35, 2.35),
          height,
          THREE.MathUtils.clamp(cz - dirZ * backDist, -1.75, 1.75)
        );
        this.desiredTarget.set(cx * 0.35, 0.02, cz * 0.35);
        this.desiredUp.set(0, 1, 0);
      } else {
        this.desiredFov = this.isPortrait ? 48 : 40;
        const elevFactor = elevation / 60;
        const hFactor = this.cueHeightFactor;
        const baseBack = (this.isPortrait ? 1.02 : 0.88) - elevFactor * 0.12;
        const distBack = baseBack + hFactor * (this.isPortrait ? 0.56 : 0.46);
        const eyeHeight = 0.22 + elevFactor * 0.36 + hFactor * 0.98;
        const lookForward = 0.65 + hFactor * 0.22;

        this.desiredPos.set(cx - dirX * distBack, eyeHeight, cz - dirZ * distBack);
        this.desiredTarget.set(cx + dirX * lookForward, 0.025, cz + dirZ * lookForward);
        this.desiredUp.set(0, 1, 0);
      }
    }

    const smooth = 1 - Math.exp(-Math.min(dt, 0.05) * (isMoving ? 4.5 : 10.5));
    this.camPos.lerp(this.desiredPos, smooth);
    this.camTarget.lerp(this.desiredTarget, smooth);
    this.camUp.lerp(this.desiredUp, smooth).normalize();

    if (Math.abs(this.camera.fov - this.desiredFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, this.desiredFov, smooth);
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.copy(this.camPos);
    this.camera.up.copy(this.camUp);
    this.camera.lookAt(this.camTarget);
  }

  screenToTablePoint(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const pt = new THREE.Vector3();
    const hit = this.raycaster.ray.intersectPlane(this.tablePlane, pt);
    return hit ? { x: pt.x, z: pt.z } : null;
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
