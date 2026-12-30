import * as THREE from 'three';
import { TABLE, PHYSICS, POCKETS, CUSHION_SEGMENTS } from '../physics/constants.js';
import {
  createFeltTexture,
  createWoodTexture,
  createProCueTexture,
  createNameplateTexture,
  createBallTexture,
  createPoolHallEnvMap,
} from './textures.js';

/**
 * Tournament 3D Billiards Scene — Real-World Brunswick Gold Crown / Rasson Prototype
 * Features:
 *  - True K-66 triangular-beveled undercut rubber cushions
 *  - Chamfered hand-rubbed walnut rails with flush brushed-metal corner/side pocket castings
 *  - Molded dark rubber/leather pocket liners & under-table drop baskets
 *  - Inlaid pearl aiming diamonds, brushed-metal head rail nameplate, and rail chalk cube
 *  - Single-piece Lathe-turned handcrafted 4-point spliced maple & ebony cue stick with
 *    domed chalked Kamui leather tip, Juma ferrule, Irish linen wrap, and ringwork
 *  - Dual Camera Controller: 'cue' (low player eye) & 'top' (portrait/landscape auto-fit)
 */
export class BilliardsScene {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#090e13');
    this.scene.fog = new THREE.Fog('#090e13', 6.5, 16.0);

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
    this.renderer.toneMappingExposure = 1.14;
    this.container.appendChild(this.renderer.domElement);

    this.envMap = createPoolHallEnvMap(this.renderer);
    this.scene.environment = this.envMap;

    // Camera state
    this.cameraMode = 'cue'; // 'cue' | 'top'
    this.cueHeightFactor = 0.1; // [0..1] user-adjustable Cue-View camera height (0=low chin stance, 1=high overlook)
    this.isPortrait = false;
    this.camPos = new THREE.Vector3(-1.8, 0.65, 0);
    this.camTarget = new THREE.Vector3(0, 0.03, 0);
    this.camUp = new THREE.Vector3(0, 1, 0);
    this.desiredPos = this.camPos.clone();
    this.desiredTarget = this.camTarget.clone();
    this.desiredUp = this.camUp.clone();
    this.desiredFov = 42;

    this.ballMeshes = new Map();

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
    const hemi = new THREE.HemisphereLight('#dcecf7', '#16221d', 0.5);
    this.scene.add(hemi);

    // Primary overhead tournament shadow-casting spotlight
    const mainLight = new THREE.SpotLight('#fff6e6', 5.2, 13, Math.PI * 0.46, 0.55, 1.0);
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

    // Three-lamp pool chandelier point fills (matches real 9ft table illumination)
    for (const lx of [-0.88, 0, 0.88]) {
      const lamp = new THREE.PointLight('#fff1d8', lx === 0 ? 1.2 : 1.75, 6.8, 1.4);
      lamp.position.set(lx, 1.85, 0);
      this.scene.add(lamp);
    }
  }

  _buildRoom() {
    // Subtle dark pool hall hardwood/carpet floor
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#10151c',
      roughness: 0.88,
      metalness: 0.05,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.78;
    this.scene.add(floor);
  }

  /**
   * Build a true K-66 triangular-beveled undercut cushion mesh along a segment!
   */
  _makeK66CushionMesh(seg, thickness, height, material) {
    // Cross-section in local (Y = height, Z = outward away from table)
    // Contact nose sits right at z = 0, y = 0.0365m (63.5% of 57.15mm ball height)
    const noseY = PHYSICS.R * 1.27;
    const shape = new THREE.Shape();
    shape.moveTo(0, noseY);               // Sharp rubber nose facing playing surface
    shape.lineTo(0.014, 0.002);           // Real undercut beneath nose (ball tucks slightly under!)
    shape.lineTo(thickness, 0.002);       // Back bottom seam against sub-rail
    shape.lineTo(thickness, height);      // Back top seam against wood rail
    shape.lineTo(0.004, height - 0.003);  // Gentle beveled top apron slope
    shape.closePath();

    const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
      depth: seg.len,
      bevelEnabled: true,
      bevelThickness: 0.002,
      bevelSize: 0.0015,
      bevelSegments: 2,
    });
    // Center extrusion along Z, then map: local +X -> outward (-normal), local +Y -> up, local +Z -> along segment
    extrudeGeo.translate(0, 0, -seg.len * 0.5);

    const mesh = new THREE.Mesh(extrudeGeo, material);
    const midX = (seg.ax + seg.bx) * 0.5;
    const midZ = (seg.az + seg.bz) * 0.5;

    // Build exact orthonormal basis:
    // +X = outward away from table (-seg.nx, 0, -seg.nz)
    // +Y = (0, 1, 0)
    // +Z = (+X) x (+Y) = (seg.nz, 0, -seg.nx)  (aligned along segment!)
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

  /**
   * Build a chamfered, beveled hardwood top rail section with rounded edges (Gold Crown VI style)
   */
  _makeChamferedWoodRail(length, width, height, material, rotate90 = false) {
    // Profile in XY: width along X, height along Y, extruded along Z (length)
    const hw = width * 0.5;
    const ch = 0.008; // 8mm realistic wood edge chamfer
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
    // By default extrusion runs along Z; rotate so long axis aligns with X unless rotate90=true
    if (!rotate90) {
      mesh.rotation.y = Math.PI / 2;
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  _buildTable() {
    const HL = TABLE.HALF_L;
    const HW = TABLE.HALF_W;
    const RW = TABLE.RAIL_WIDTH;
    const RH = TABLE.RAIL_HEIGHT;

    const feltTex = createFeltTexture();
    const woodTex = createWoodTexture();
    const woodTexShort = woodTex.clone();
    woodTexShort.needsUpdate = true;

    const tableGroup = new THREE.Group();

    // Materials
    const feltMat = new THREE.MeshStandardMaterial({
      map: feltTex,
      roughness: 0.9,
      metalness: 0.0,
    });
    const cushionMat = new THREE.MeshStandardMaterial({
      color: '#0e6c50',
      roughness: 0.84,
      metalness: 0.0,
    });
    const jawMat = new THREE.MeshStandardMaterial({
      color: '#0b563f',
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
    // Brushed champagne-nickel / brushed steel tournament pocket casting (Gold Crown VI prototype!)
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
      feltMat
    );
    feltMesh.rotation.x = -Math.PI / 2;
    feltMesh.position.y = 0;
    feltMesh.receiveShadow = true;
    tableGroup.add(feltMesh);

    // 2. Real K-66 Profile Beveled Cushions & Pocket Jaw Facings
    const cushionThickness = 0.046;
    for (const seg of CUSHION_SEGMENTS) {
      if (seg.kind === 'rail') {
        tableGroup.add(this._makeK66CushionMesh(seg, cushionThickness, RH, cushionMat));
      } else {
        tableGroup.add(this._makeK66CushionMesh(seg, 0.022, RH, jawMat));
      }
    }

    // 3. Flush-Mounted Realistic Drop Pockets, Molded Liners & Brushed Metal Castings
    const railTopY = RH + 0.006;
    const frameH = 0.056;
    const frameBottomY = railTopY - frameH;

    for (const p of POCKETS) {
      // Deep dark circular pit & drop pocket basket underneath
      const pit = new THREE.Mesh(new THREE.CylinderGeometry(p.r * 1.01, p.r * 0.86, 0.18, 32), holeMat);
      pit.position.set(p.x, -0.088, p.z);
      tableGroup.add(pit);

      // Visible exterior black molded drop pocket cup hanging under table apron
      const dropCup = new THREE.Mesh(
        new THREE.CylinderGeometry(p.r * 1.15, p.r * 0.88, 0.17, 24),
        darkRubberMat
      );
      dropCup.position.set(p.x, -0.105, p.z);
      tableGroup.add(dropCup);

      // Flush dark aperture disk right at slate level
      const disk = new THREE.Mesh(new THREE.CircleGeometry(p.r * 1.01, 32), holeMat);
      disk.rotation.x = -Math.PI / 2;
      disk.position.set(p.x, 0.001, p.z);
      tableGroup.add(disk);

      // Molded matte black rubber pocket liner wall
      const liner = new THREE.Mesh(
        new THREE.CylinderGeometry(p.r * 1.02, p.r * 1.02, RH + 0.01, 32, 1, true),
        pocketWallMat
      );
      liner.position.set(p.x, RH * 0.5, p.z);
      tableGroup.add(liner);

      // Sleek flush-mounted molded black rubber pocket lip (sits cleanly flush with rail top!)
      const lipTorus = new THREE.Mesh(
        new THREE.TorusGeometry(p.r + 0.007, 0.0085, 10, 32),
        darkRubberMat
      );
      lipTorus.rotation.x = Math.PI / 2;
      lipTorus.position.set(p.x, railTopY - 0.001, p.z);
      tableGroup.add(lipTorus);

      // Flush-mounted Brunswick Gold Crown style curved brushed-nickel outer casting
      // Spans only the OUTER arc behind the pocket so the table-facing throat stays crisp & open!
      let arcStart = 0;
      let arcLen = Math.PI * 1.45;
      if (p.type === 'corner') {
        // Point arc around the outside diagonal corner of the table
        const outAngle = Math.atan2(p.z, p.x);
        arcStart = outAngle - arcLen * 0.5;
      } else {
        // Side pocket: wrap around the outer edge (+Z or -Z)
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
      // Rotate from XY plane into XZ plane (shape +X -> +X, +Y -> +Z, extrusion -> -Y downward!)
      castGeo.rotateX(Math.PI / 2);

      const casting = new THREE.Mesh(castGeo, brushedMetalMat);
      casting.position.set(p.x, railTopY + 0.001, p.z);
      casting.castShadow = true;
      casting.receiveShadow = true;
      tableGroup.add(casting);
    }

    // 4. Chamfered Hand-Rubbed Walnut Top Rails (exact mitered lengths!)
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

    // 5. Authentic Inlaid Pearl Lozenge/Diamond Sights (exact 8x4 tournament diamond grid!)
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

    // Inlaid Brushed Metallic Nameplate on Head Rail (-X rail center)
    const plateMat = new THREE.MeshStandardMaterial({
      map: createNameplateTexture(),
      roughness: 0.3,
      metalness: 0.78,
    });
    const nameplate = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.002, 0.036), plateMat);
    nameplate.rotation.y = Math.PI / 2;
    nameplate.position.set(-shortX, dY + 0.0005, 0);
    tableGroup.add(nameplate);

    // 6. Iconic Real-World Detail: Master Blue Chalk Cube resting on top-right wood rail!
    const chalkGroup = new THREE.Group();
    const chalkPaperMat = new THREE.MeshStandardMaterial({ color: '#1b4f8c', roughness: 0.85 });
    const chalkPowderMat = new THREE.MeshStandardMaterial({ color: '#3980cf', roughness: 0.96 });
    const chalkBody = new THREE.Mesh(new THREE.BoxGeometry(0.023, 0.022, 0.023), chalkPaperMat);
    chalkBody.castShadow = true;
    chalkGroup.add(chalkBody);
    const chalkTop = new THREE.Mesh(new THREE.BoxGeometry(0.021, 0.002, 0.021), chalkPowderMat);
    chalkTop.position.y = 0.011;
    chalkGroup.add(chalkTop);
    // Concave worn chalk center impression
    const chalkHollow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.007, 0.005, 0.0025, 16),
      new THREE.MeshStandardMaterial({ color: '#2664ab', roughness: 0.98 })
    );
    chalkHollow.position.y = 0.0112;
    chalkGroup.add(chalkHollow);
    chalkGroup.position.set(0.84, railTopY + 0.014, -(longZ + 0.005));
    chalkGroup.rotation.y = 0.38;
    tableGroup.add(chalkGroup);

    // 7. Tournament Cabinet Apron, Metallic Trim Molding & Tapered Pedestal Legs
    const cabinetMat = new THREE.MeshPhysicalMaterial({
      color: '#191311',
      roughness: 0.36,
      metalness: 0.08,
      clearcoat: 0.35,
    });
    const apronL = TABLE.LENGTH + RW * 1.72;
    const apronW = TABLE.WIDTH + RW * 1.72;

    // Upper apron
    const apron = new THREE.Mesh(new THREE.BoxGeometry(apronL, 0.21, apronW), cabinetMat);
    apron.position.y = frameBottomY - 0.105;
    apron.receiveShadow = true;
    tableGroup.add(apron);

    // Sleek brushed metallic accent strip wrapping around cabinet perimeter
    const trimStrip = new THREE.Mesh(
      new THREE.BoxGeometry(apronL + 0.012, 0.018, apronW + 0.012),
      brushedMetalMat
    );
    trimStrip.position.y = frameBottomY - 0.016;
    tableGroup.add(trimStrip);

    // Lower beveled plinth frame
    const lowerApron = new THREE.Mesh(new THREE.BoxGeometry(apronL - 0.08, 0.06, apronW - 0.08), cabinetMat);
    lowerApron.position.y = frameBottomY - 0.235;
    tableGroup.add(lowerApron);

    // 2 Heavy Architectural Tournament Pedestal Legs (Gold Crown / Rasson Twin-Pedestal style)
    for (const sx of [-1, 1]) {
      const pedGroup = new THREE.Group();
      const legBody = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.50, 0.92), cabinetMat);
      legBody.position.y = -0.50;
      pedGroup.add(legBody);

      // Brushed metal vertical inlay strip on pedestal leg
      const legTrim = new THREE.Mesh(new THREE.BoxGeometry(0.246, 0.44, 0.06), brushedMetalMat);
      legTrim.position.y = -0.50;
      pedGroup.add(legTrim);

      // Heavy chrome adjustable leveling feet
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
   * Build a continuous Lathe-turned Handcrafted Pro Billiard Cue Stick (1.47m / 58 in)
   * with domed Kamui leather tip, white Juma ferrule, pro-taper maple shaft,
   * stainless joint collar, 4-point ebony/turquoise spliced forearm, Irish linen grip,
   * inlaid ebony butt sleeve, ivory Delrin cap, and black rubber bumper!
   */
  _buildCueStick() {
    this.cuePivot = new THREE.Group();
    this.cueElevGroup = new THREE.Group();
    this.cueStickMeshGroup = new THREE.Group();

    const L = 1.47;
    // LatheGeometry profile: Vector2(radius, y) where y=0 is tip crown -> y=L is butt bumper end
    // Real pro-taper dimensions: 12.5mm tip (R=0.00625m) -> 21.2mm joint (R=0.0106m) -> 31.4mm butt (R=0.0157m)
    const profile = [
      new THREE.Vector2(0.0001, 0.0),      // Domed leather tip apex
      new THREE.Vector2(0.0032, 0.0008),
      new THREE.Vector2(0.0054, 0.0024),
      new THREE.Vector2(0.00625, 0.0046),  // Tip shoulder (12.5mm)
      new THREE.Vector2(0.00625, 0.0085),  // Base of leather tip
      new THREE.Vector2(0.00632, 0.027),   // End of Juma ferrule
      new THREE.Vector2(0.00655, 0.28),    // Pro-taper stays slender through bridge zone!
      new THREE.Vector2(0.0082, 0.50),     // Mid-shaft gradual taper
      new THREE.Vector2(0.0106, 0.735),    // Joint collar start (21.2mm)
      new THREE.Vector2(0.0109, 0.772),    // Joint collar end
      new THREE.Vector2(0.0127, 1.005),    // Top of Irish linen wrap
      new THREE.Vector2(0.0148, 1.325),    // Bottom of Irish linen wrap
      new THREE.Vector2(0.0157, 1.430),    // Butt sleeve -> Delrin cap (31.4mm)
      new THREE.Vector2(0.0157, 1.454),    // End of Delrin butt cap
      new THREE.Vector2(0.0138, 1.455),    // Recessed rubber bumper collar
      new THREE.Vector2(0.0122, 1.468),    // Rounded rubber bumper end
      new THREE.Vector2(0.0001, 1.470),    // Center of bumper bottom
    ];

    const cueGeo = new THREE.LatheGeometry(profile, 32);
    // Align UVs linearly with physical distance along cue so texture sections match to the millimeter!
    const posAttr = cueGeo.attributes.position;
    const uvAttr = cueGeo.attributes.uv;
    for (let i = 0; i < posAttr.count; i++) {
      const py = posAttr.getY(i);
      // In canvas texture: y=0 (tip) is top of image -> WebGL flipY=true means V=1 is top, V=0 is bottom!
      uvAttr.setY(i, 1 - py / L);
    }
    uvAttr.needsUpdate = true;

    const cueTex = createProCueTexture();
    const cueMat = new THREE.MeshPhysicalMaterial({
      map: cueTex,
      roughness: 0.28,
      metalness: 0.08,
      clearcoat: 0.62,
      clearcoatRoughness: 0.18,
    });

    const cueMesh = new THREE.Mesh(cueGeo, cueMat);
    // Rotate so y=0 (tip) sits at x=0 and y=+L (butt) extends along -X!
    // Check: rotating +Y by +PI/2 around Z maps (0, +y, 0) -> (-y, 0, 0)! YES!
    cueMesh.rotation.z = Math.PI / 2;
    cueMesh.castShadow = true;
    this.cueStickMeshGroup.add(cueMesh);

    this.cueElevGroup.add(this.cueStickMeshGroup);
    this.cuePivot.add(this.cueElevGroup);
    this.scene.add(this.cuePivot);
  }

  _buildAimGuides() {
    this.guideGroup = new THREE.Group();
    const y = 0.0025;

    const aimGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, y, 0),
      new THREE.Vector3(1, y, 0),
    ]);
    const aimMat = new THREE.LineBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.72,
    });
    this.aimLine = new THREE.Line(aimGeo, aimMat);
    this.guideGroup.add(this.aimLine);

    const ringGeo = new THREE.RingGeometry(PHYSICS.R * 0.86, PHYSICS.R * 1.0, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    });
    this.ghostRing = new THREE.Mesh(ringGeo, ringMat);
    this.ghostRing.rotation.x = -Math.PI / 2;
    this.ghostRing.position.y = y + 0.001;
    this.guideGroup.add(this.ghostRing);

    const objGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, y, 0),
      new THREE.Vector3(1, y, 0),
    ]);
    const objMat = new THREE.LineBasicMaterial({
      color: '#5bf5b8',
      transparent: true,
      opacity: 0.88,
    });
    this.objectLine = new THREE.Line(objGeo, objMat);
    this.guideGroup.add(this.objectLine);

    const defGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, y, 0),
      new THREE.Vector3(1, y, 0),
    ]);
    const defMat = new THREE.LineBasicMaterial({
      color: '#ffcf5c',
      transparent: true,
      opacity: 0.68,
    });
    this.deflectLine = new THREE.Line(defGeo, defMat);
    this.guideGroup.add(this.deflectLine);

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

  syncBallMeshes(balls) {
    const presentIds = new Set(balls.map((b) => b.id));

    for (const [id, mesh] of this.ballMeshes.entries()) {
      if (!presentIds.has(id)) {
        this.scene.remove(mesh);
        this.ballMeshes.delete(id);
      }
    }

    const sphereGeo = new THREE.SphereGeometry(PHYSICS.R, 36, 26);
    for (const b of balls) {
      let mesh = this.ballMeshes.get(b.id);
      if (!mesh) {
        const tex = createBallTexture(b.id);
        const mat = new THREE.MeshPhysicalMaterial({
          map: tex,
          roughness: 0.08,
          metalness: 0.02,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          reflectivity: 0.96,
          envMapIntensity: 1.2,
        });
        mesh = new THREE.Mesh(sphereGeo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.scene.add(mesh);
        this.ballMeshes.set(b.id, mesh);
      }

      mesh.visible = !(b.pocketed && !b.falling);
      mesh.position.set(b.x, b.y, b.z);
      mesh.quaternion.set(b.qx, b.qy, b.qz, b.qw);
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

    // Slight natural minimum cue angle (~2.5 deg) so butt clears rail realistically like a real player!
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

    if (guideMode === 'off' || !guideData) {
      this.guideGroup.visible = false;
      return;
    }

    this.guideGroup.visible = true;
    const y = 0.0028;
    const { start, ghost, objectLine, cueDeflectLine, railBounceLine } = guideData;

    const maxRayLen = guideMode === 'short' ? 0.55 : 4.0;
    const dx = ghost.x - start.x;
    const dz = ghost.z - start.z;
    const fullDist = Math.hypot(dx, dz) || 0.001;
    const drawDist = Math.min(fullDist, maxRayLen);
    const endX = start.x + (dx / fullDist) * drawDist;
    const endZ = start.z + (dz / fullDist) * drawDist;

    this._setLine(this.aimLine, start.x, y, start.z, endX, y, endZ);

    const showImpact = guideMode === 'full' || fullDist <= maxRayLen + 0.35;
    this.ghostRing.visible = showImpact && guideData.hitType !== 'none';
    if (this.ghostRing.visible) {
      this.ghostRing.position.set(ghost.x, y + 0.001, ghost.z);
    }

    if (showImpact && objectLine) {
      this.objectLine.visible = true;
      const scale = guideMode === 'short' ? 0.42 : 1.0;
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

    if (this.cameraMode === 'top' || ballInHand) {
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
        // Raise camera smoothly from low chin-on-cue stance (~0.23m) up to high standing overlook (~1.22m)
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
