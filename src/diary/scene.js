// Core Three.js scene for Palimpsest:
// - Loads deeply aged palimpsest_scene.glb with unruled 1024x1024 rag parchment & cracked leather
// - Procedural PMREM dark-room environment reflections for brass, inkwell glass & liquid ink
// - Soft additive candle flame halation glow sprite + organic multi-sine flicker & dip beat
// - Flexible vertex-curling cascading multi-page flip engine (chronological jump!) + micro screenshake
// - Live 3D feather quill writing rig tracking every typed/replied character on the curved right page!

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createParchmentInkMaterial } from './inkFadeMaterial.js';

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function buildCandleGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 2, 128, 128, 126);
  g.addColorStop(0.0, 'rgba(255, 240, 195, 0.92)');
  g.addColorStop(0.18, 'rgba(255, 178, 78, 0.52)');
  g.addColorStop(0.45, 'rgba(220, 102, 24, 0.16)');
  g.addColorStop(1.0, 'rgba(180, 60, 8, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Fast exact UV -> world 3D surface sampler on arched page mesh
function buildUvSurfaceSampler(mesh) {
  const posAttr = mesh.geometry.getAttribute('position');
  const uvAttr = mesh.geometry.getAttribute('uv');
  const indexAttr = mesh.geometry.getIndex();
  const tris = [];

  const getVert = (idx) => ({
    u: uvAttr.getX(idx),
    v: uvAttr.getY(idx),
    x: posAttr.getX(idx),
    y: posAttr.getY(idx),
    z: posAttr.getZ(idx),
  });

  if (indexAttr) {
    for (let i = 0; i < indexAttr.count; i += 3) {
      tris.push([getVert(indexAttr.getX(i)), getVert(indexAttr.getX(i + 1)), getVert(indexAttr.getX(i + 2))]);
    }
  } else {
    for (let i = 0; i < posAttr.count; i += 3) {
      tris.push([getVert(i), getVert(i + 1), getVert(i + 2)]);
    }
  }

  return function sampleUvToWorld(u, v, outVec = new THREE.Vector3()) {
    const cu = clamp(u, 0.02, 0.98);
    const cv = clamp(v, 0.02, 0.98);
    for (let i = 0; i < tris.length; i++) {
      const [a, b, c] = tris[i];
      const v0x = b.u - a.u;
      const v0y = b.v - a.v;
      const v1x = c.u - a.u;
      const v1y = c.v - a.v;
      const v2x = cu - a.u;
      const v2y = cv - a.v;
      const denom = v0x * v1y - v1x * v0y;
      if (Math.abs(denom) < 1e-9) continue;
      const inv = 1 / denom;
      const wB = (v2x * v1y - v1x * v2y) * inv;
      const wC = (v0x * v2y - v2x * v0y) * inv;
      const wA = 1 - wB - wC;
      if (wA >= -0.02 && wB >= -0.02 && wC >= -0.02) {
        outVec.set(
          wA * a.x + wB * b.x + wC * c.x,
          wA * a.y + wB * b.y + wC * c.y,
          wA * a.z + wB * b.z + wC * c.z
        );
        mesh.localToWorld(outVec);
        return outVec;
      }
    }
    outVec.set(0.11, 0.028, 0.0);
    return outVec;
  };
}

// Create a flexible subdivided parchment sheet anchored along its spine (local X in [0.005..0.207])
function buildFlexibleSheetGeometry(segX = 22, segZ = 10) {
  const geo = new THREE.BufferGeometry();
  const innerX = 0.005;
  const pageW = 0.202;
  const pageHz = 0.135;

  const positions = [];
  const baseMeta = []; // [u, v]
  const uvs = [];
  const indices = [];

  for (let iz = 0; iz <= segZ; iz++) {
    const v = iz / segZ; // 0 = far top (-Z), 1 = near bottom (+Z)
    const z = -pageHz + pageHz * 2 * v;
    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX; // 0 = gutter, 1 = outer edge
      const x = innerX + pageW * u;
      positions.push(x, 0, z);
      baseMeta.push(u, v);
      uvs.push(u, v);
    }
  }

  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * (segX + 1) + ix;
      const b = a + 1;
      const c = a + (segX + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.userData.baseMeta = new Float32Array(baseMeta);
  geo.userData.innerX = innerX;
  geo.userData.pageW = pageW;
  geo.userData.pageHz = pageHz;
  return geo;
}

// Deform a flexible sheet cleanly across flip progress p in [0..1] (right->left when dir=+1, left->right when dir=-1)
function updateFlexibleSheetVertices(mesh, progress, dir, curlAmp, flutterSeed) {
  const geo = mesh.geometry;
  const pos = geo.getAttribute('position');
  const meta = geo.userData.baseMeta;
  const innerX = geo.userData.innerX;
  const pageW = geo.userData.pageW;
  const pageHz = geo.userData.pageHz;

  const p = dir > 0 ? progress : 1 - progress; // 0 = resting flat right (+X), 1 = resting flat left (-X)
  const baseAngle = easeInOutCubic(clamp(p, 0, 1)) * Math.PI;
  const midWave = Math.sin(clamp(p, 0, 1) * Math.PI);

  for (let i = 0; i < pos.count; i++) {
    const u = meta[i * 2 + 0];
    const v = meta[i * 2 + 1];
    const r = innerX + pageW * u;
    const zBase = -pageHz + pageHz * 2 * v;

    // Lag outer edge behind spine rotation & ripple gently from candlelight draft!
    const lag = curlAmp * 0.42 * midWave * Math.pow(u, 1.45);
    const cornerLead = 0.08 * midWave * (v - 0.35) * u; // bottom/outer corner leads subtly like real hand-flipped paper
    const flutter = 0.055 * midWave * Math.sin(p * Math.PI * 3.0 + u * 4.5 + flutterSeed) * u;
    const theta = clamp(baseAngle - (dir > 0 ? lag : -lag) + cornerLead + flutter, 0, Math.PI);

    // Subtle arched folio bow + paper lift above stack so sheets NEVER clip into page block
    const archBow = Math.sin(u * Math.PI) * (0.0085 + 0.011 * midWave);
    const flutterY = 0.0028 * midWave * Math.sin(v * Math.PI * 2.0 + flutterSeed + p * 6.0) * u;
    const stackLift = 0.0038 + 0.007 * midWave;

    const x = Math.cos(theta) * r;
    const y = Math.sin(theta) * r + archBow + stackLift + flutterY;
    pos.setXYZ(i, x, y, zBase);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

export class PalimpsestScene {
  constructor(canvas, pageCanvasRig, { onProgress, onClickBook, onClickRightPage } = {}) {
    this.canvas = canvas;
    this.pages = pageCanvasRig;
    this.onProgress = onProgress;
    this.onClickBook = onClickBook;
    this.onClickRightPage = onClickRightPage;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#040405');
    this.scene.fog = new THREE.FogExp2('#040405', 0.44);

    this.camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.02, 12);
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    // Cap DPR at 1.25 for crisp visuals + buttery 60 FPS on integrated laptop GPUs
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Scene handles
    this.diaryRoot = null;
    this.frontHinge = null;
    this.leftPageHinge = null;
    this.spineHinge = null;
    this.turnHinge = null;
    this.rightPageMesh = null;
    this.leftPageMesh = null;
    this.rightPageMat = null;
    this.leftPageMat = null;
    this.candleFlame = null;
    this.candleGlowSprite = null;
    this.candleWaxPillar = null;
    this.candleWaxDrips = null;
    this.candleWick = null;
    this.waxBasePosY = 0;
    this.waxBaseScaleY = 1;
    this.wickBasePosY = 0;
    this.dripsBasePosY = 0;
    this.dripsBaseScale = new THREE.Vector3(1, 1, 1);
    this.meltProgress = 0; // 0 = fresh candle, 1 = melted down to 56% height
    this.quillRoot = null;
    this.sampleRightPageUv = null;

    // Cascading flexible sheet pool
    this.flipPool = [];
    this.cascade = {
      active: false,
      dir: 1,
      sheets: [], // { mesh, delay, duration, curl, seed, firedSound }
      elapsed: 0,
      onComplete: null,
      onSheetFlip: null,
    };

    // Lighting
    this.candleLight = null;
    this.candleGlowLight = null;
    this.rimLight = null;
    this.ambientLight = null;
    this.pageFill = null;
    this.dustPoints = null;
    this.flameBaseScale = new THREE.Vector3(1, 1, 1);
    this.flameBasePos = new THREE.Vector3();

    // Animation state
    this.openProgress = 0;
    this.openTarget = 0;
    this.candleDip = 0;
    this.candleDipTarget = 0;

    // Camera state + micro screenshake!
    this.camMode = 'DESK_IDLE';
    this.camPos = new THREE.Vector3(0.015, 0.52, 0.82);
    this.camLook = new THREE.Vector3(0.005, 0.055, -0.02);
    this.lookOffset = { x: 0, y: 0 };
    this.lookInput = { x: 0, y: 0 };
    this.shakeEnergy = 0;
    this.shakeDir = 1;

    // Live 3D quill writing rig
    this.quillRestPos = new THREE.Vector3();
    this.quillRestQuat = new THREE.Quaternion();
    this.quillWritePos = new THREE.Vector3();
    this.quillWriteQuat = new THREE.Quaternion();
    this.quillTargetPos = new THREE.Vector3();
    this.quillTargetQuat = new THREE.Quaternion();
    this.quillMode = 'rest';
    this.quillStrokeEnergy = 0;
    this.quillDipTimer = 0;
    this.quillCursorUv = { u: 0.14, v: 0.16 };
    this.quillWorldNib = new THREE.Vector3();
    this.quillWriteEuler = new THREE.Euler(-0.26, -0.25, -0.58, 'YXZ');

    // Picking
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.bookPickTargets = [];

    // Clock & loop
    this.clock = new THREE.Clock();
    this.rafId = null;
    this.elapsed = 0;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.externalTick = null;

    this._bindEvents();
  }

  _bindEvents() {
    this._onResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h, false);
    };
    window.addEventListener('resize', this._onResize);

    this._onPointerDown = (ev) => {
      if (ev.target !== this.canvas) return;
      const rect = this.canvas.getBoundingClientRect();
      this.pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);

      if (this.openTarget > 0.5 && this.rightPageMesh) {
        const hitsPage = this.raycaster.intersectObject(this.rightPageMesh, true);
        if (hitsPage.length > 0) {
          this.onClickRightPage?.();
          return;
        }
      }
      if (this.openTarget < 0.5 && this.bookPickTargets.length > 0) {
        const hitsBook = this.raycaster.intersectObjects(this.bookPickTargets, true);
        if (hitsBook.length > 0) {
          this.onClickBook?.();
        }
      }
    };
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
  }

  _setupEnvironmentReflections() {
    // Procedural dark study PMREM environment so brass, inkwell glass & liquid ink catch real highlights!
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color('#06070a');

    // Warm candle hotspot on the upper-left wall
    const candlePatch = new THREE.Mesh(
      new THREE.SphereGeometry(0.45, 12, 12),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb868').multiplyScalar(3.2) })
    );
    candlePatch.position.set(-2.4, 0.9, -1.0);
    envScene.add(candlePatch);

    // Subtle cold moonlit window sliver on upper-right
    const coolPatch = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, 2.2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#3b5172').multiplyScalar(0.95), side: THREE.DoubleSide })
    );
    coolPatch.position.set(3.2, 1.4, 0.4);
    coolPatch.lookAt(0, 0, 0);
    envScene.add(coolPatch);

    // Warm oak bounce below
    const floorPatch = new THREE.Mesh(
      new THREE.PlaneGeometry(6, 6),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#28190e'), side: THREE.DoubleSide })
    );
    floorPatch.position.set(0, -1.8, 0);
    floorPatch.rotation.x = -Math.PI / 2;
    envScene.add(floorPatch);

    const rt = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = rt.texture;
    pmrem.dispose();
  }

  async load() {
    this._setupEnvironmentReflections();

    const loader = new GLTFLoader();
    const texLoader = new THREE.TextureLoader();

    const loadTex = (url, isColor = true) =>
      new Promise((resolve) => {
        texLoader.load(
          url,
          (t) => {
            t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
            t.flipY = false;
            t.anisotropy = 4;
            resolve(t);
          },
          undefined,
          () => resolve(null)
        );
      });

    const [gltf, parchBase, parchRough, parchNorm] = await Promise.all([
      new Promise((resolve, reject) => {
        loader.load(
          './assets/models/palimpsest_scene.glb?v=5',
          resolve,
          (xhr) => {
            if (xhr.total > 0) {
              this.onProgress?.(Math.min(92, (xhr.loaded / xhr.total) * 90));
            }
          },
          reject
        );
      }),
      loadTex('./assets/textures/parchment_albedo.png?v=5', true),
      loadTex('./assets/textures/parchment_rough.png?v=5', false),
      loadTex('./assets/textures/parchment_normal.png?v=5', false),
    ]);

    const root = gltf.scene;
    this.scene.add(root);

    root.traverse((obj) => {
      if (obj.isMesh) {
        const name = obj.name || '';
        const isRoom = name.startsWith('Room_');
        const isFlame = name === 'Candle_Flame';
        const isGlass = name === 'Inkwell_Glass';
        const isBrass = name.includes('Brass') || name.includes('Medallion');
        const isWax = name.startsWith('Candle_Wax');
        const isLiquid = name === 'Inkwell_Liquid';

        obj.castShadow = !isRoom && !isFlame && !isGlass;
        obj.receiveShadow = !isFlame;

        if (obj.material?.isMeshStandardMaterial) {
          obj.material.envMapIntensity = isBrass ? 1.15 : isLiquid ? 1.4 : 0.45;
        }

        if (isFlame) {
          obj.material = new THREE.MeshBasicMaterial({
            color: new THREE.Color('#ffd68a'),
            transparent: true,
            opacity: 0.96,
            depthWrite: false,
          });
          obj.castShadow = false;
          obj.receiveShadow = false;
          this.candleFlame = obj;
          this.flameBaseScale.copy(obj.scale);
          this.flameBasePos.copy(obj.position);
        }

        if (isGlass) {
          obj.material = new THREE.MeshPhysicalMaterial({
            color: new THREE.Color('#cdd8d1'),
            roughness: 0.09,
            metalness: 0.0,
            ior: 1.52,
            transparent: true,
            opacity: 0.36,
            envMapIntensity: 1.65,
            clearcoat: 1.0,
            clearcoatRoughness: 0.05,
            depthWrite: false,
          });
          obj.renderOrder = 3;
        }

        if (isWax && obj.material?.isMeshStandardMaterial) {
          obj.material.emissive = new THREE.Color('#70360c');
          obj.material.emissiveIntensity = 0.25;
          obj.material.roughness = 0.50;
        }

        if (name.startsWith('Diary_') && !name.includes('Page_Active')) {
          this.bookPickTargets.push(obj);
        }
      }
    });

    // Grab Blender rig nodes
    this.diaryRoot = root.getObjectByName('Diary_Root');
    this.frontHinge = root.getObjectByName('Diary_FrontCover_Hinge');
    this.leftPageHinge = root.getObjectByName('Diary_LeftPage_Hinge');
    this.spineHinge = root.getObjectByName('Diary_Spine_Hinge');
    this.turnHinge = root.getObjectByName('Diary_TurningPage_Hinge');
    const oldTurnPage = root.getObjectByName('Diary_TurningPage');
    if (oldTurnPage) oldTurnPage.visible = false;

    this.rightPageMesh = root.getObjectByName('Diary_RightPage_Active');
    this.leftPageMesh = root.getObjectByName('Diary_LeftPage_Active');
    this.quillRoot = root.getObjectByName('Quill_Root');
    this.candleWaxPillar = root.getObjectByName('Candle_WaxPillar');
    this.candleWaxDrips = root.getObjectByName('Candle_WaxDrips');
    this.candleWick = root.getObjectByName('Candle_Wick');
    if (this.candleWaxPillar) {
      this.waxBasePosY = this.candleWaxPillar.position.y;
      this.waxBaseScaleY = this.candleWaxPillar.scale.y;
    }
    if (this.candleWick) {
      this.wickBasePosY = this.candleWick.position.y;
    }
    if (this.candleWaxDrips) {
      this.dripsBasePosY = this.candleWaxDrips.position.y;
      this.dripsBaseScale.copy(this.candleWaxDrips.scale);
    }

    // Mount GPU capillary ink-fade shader onto BOTH unruled ancient arched pages
    const finalParchBase = this.rightPageMesh?.material?.map || parchBase;
    const finalParchRough = this.rightPageMesh?.material?.roughnessMap || parchRough;
    const finalParchNorm = this.rightPageMesh?.material?.normalMap || parchNorm;

    if (this.rightPageMesh) {
      this.rightPageMat = createParchmentInkMaterial({
        baseMap: finalParchBase,
        roughMap: finalParchRough,
        normalMap: finalParchNorm,
        userInkTex: this.pages.rightUserTex,
        replyInkTex: this.pages.rightReplyTex,
      });
      this.rightPageMat.envMapIntensity = 0.15;
      this.rightPageMesh.material = this.rightPageMat;
      this.rightPageMesh.receiveShadow = true;
      this.rightPageMesh.castShadow = false;
    }

    if (this.leftPageMesh) {
      const blankTex = new THREE.CanvasTexture(document.createElement('canvas'));
      this.leftPageMat = createParchmentInkMaterial({
        baseMap: finalParchBase,
        roughMap: finalParchRough,
        normalMap: finalParchNorm,
        userInkTex: blankTex,
        replyInkTex: this.pages.leftTex,
      });
      this.leftPageMat.envMapIntensity = 0.15;
      this.leftPageMat.userData.palUniforms.uFade.value = 1.0;
      this.leftPageMat.userData.palUniforms.uReplyReveal.value = 0.0;
      this.leftPageMesh.material = this.leftPageMat;
      this.leftPageMesh.receiveShadow = true;
      this.leftPageMesh.castShadow = false;
    }

    // Build reusable pool of 10 flexible curling aged parchment sheets for cascading date jumps!
    if (this.turnHinge) {
      const sheetMat = new THREE.MeshStandardMaterial({
        map: finalParchBase,
        roughnessMap: finalParchRough,
        normalMap: finalParchNorm,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.16,
        side: THREE.DoubleSide,
      });
      for (let i = 0; i < 10; i++) {
        const geo = buildFlexibleSheetGeometry(22, 10);
        const mesh = new THREE.Mesh(geo, sheetMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.visible = false;
        this.turnHinge.add(mesh);
        this.flipPool.push(mesh);
      }
    }

    // Lights, soft flame halation glow, dust motes
    this._setupLighting();
    this._setupDustMotes();

    // Start CLOSED at Desk Idle
    this.openProgress = 0;
    this.openTarget = 0;
    this._applyDiaryHingePose(0);
    this.scene.updateMatrixWorld(true);

    if (this.rightPageMesh) {
      this.sampleRightPageUv = buildUvSurfaceSampler(this.rightPageMesh);
    }
    this.quillCursorUv = { u: 0.14, v: 0.16 };

    if (this.quillRoot) {
      this.scene.updateMatrixWorld(true);
      this.scene.attach(this.quillRoot);
      this.quillRestPos.copy(this.quillRoot.position);
      this.quillRestQuat.copy(this.quillRoot.quaternion);
      this.quillWritePos.copy(this.quillRestPos);
      this.quillWriteQuat.copy(this.quillRestQuat);
      this.quillTargetPos.copy(this.quillRestPos);
      this.quillTargetQuat.copy(this.quillRestQuat);
      this.quillRoot.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = false;
        }
      });
    }

    const idlePose = this._getCameraTarget('DESK_IDLE');
    this.camPos.copy(idlePose.pos);
    this.camLook.copy(idlePose.look);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    this.onProgress?.(100);
    this.start();
  }

  _setupLighting() {
    this.scene.updateMatrixWorld(true);
    const flamePos = new THREE.Vector3(-0.345, 0.195, -0.165);
    if (this.candleFlame) {
      this.candleFlame.getWorldPosition(flamePos);
      flamePos.y += 0.022;
    }

    // Soft additive luminous flame halo sprite (radiant real candle halation!)
    const glowMat = new THREE.SpriteMaterial({
      map: buildCandleGlowTexture(),
      color: new THREE.Color('#ffaa55'),
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.candleGlowSprite = new THREE.Sprite(glowMat);
    this.candleGlowSprite.position.set(flamePos.x, flamePos.y - 0.004, flamePos.z);
    this.candleGlowSprite.scale.set(0.24, 0.24, 1);
    this.scene.add(this.candleGlowSprite);

    this.candleLight = new THREE.PointLight('#ff9b46', 1.78, 3.8, 1.52);
    this.candleLight.position.copy(flamePos);
    this.candleLight.castShadow = true;
    // 512 shadow map with soft radius keeps iGPU frame times fast while shadows stay silky
    this.candleLight.shadow.mapSize.set(512, 512);
    this.candleLight.shadow.bias = -0.0006;
    this.candleLight.shadow.normalBias = 0.008;
    this.candleLight.shadow.radius = 2.8;
    this.candleLight.shadow.camera.near = 0.04;
    this.candleLight.shadow.camera.far = 2.6;
    this.scene.add(this.candleLight);

    this.candleGlowLight = new THREE.PointLight('#ff842e', 0.26, 0.58, 2.0);
    this.candleGlowLight.position.set(flamePos.x, flamePos.y - 0.04, flamePos.z);
    this.scene.add(this.candleGlowLight);

    // Subtle real-clock time-of-day mood (P3): deeper warm amber late at night,
    // slightly cooler faint blue twilight edge during daytime!
    const hour = new Date().getHours();
    const isDay = hour >= 7 && hour < 17;
    const isDusk = (hour >= 17 && hour < 20) || (hour >= 5 && hour < 7);

    this.rimLight = new THREE.DirectionalLight(isDay ? '#88aee0' : isDusk ? '#6b86bf' : '#587ec0', isDay ? 0.36 : 0.28);
    this.rimLight.position.set(1.25, 0.55, 0.3);
    this.scene.add(this.rimLight);

    this.ambientLight = new THREE.HemisphereLight(isDay ? '#222b3e' : '#182030', '#0a0705', isDay ? 0.24 : 0.19);
    this.scene.add(this.ambientLight);

    // Subtle warm bounce purely so iron-gall calligraphy on the far edge stays legible
    this.pageFill = new THREE.PointLight('#ffd29e', 0.24, 1.6, 1.6);
    this.pageFill.position.set(0.06, 0.42, 0.14);
    this.scene.add(this.pageFill);
  }

  _setupDustMotes() {
    // Whisper-subtle soft circular dust specks strictly near the candle glow (no hard squares!)
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
    g.addColorStop(0.0, 'rgba(255, 224, 172, 0.72)');
    g.addColorStop(0.45, 'rgba(255, 198, 128, 0.24)');
    g.addColorStop(1.0, 'rgba(255, 180, 96, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const speckTex = new THREE.CanvasTexture(c);
    speckTex.colorSpace = THREE.SRGBColorSpace;

    const count = 28;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      // Cluster naturally inside the warm candle cone on the left side
      positions[i * 3 + 0] = -0.52 + Math.random() * 0.42;
      positions[i * 3 + 1] = 0.09 + Math.random() * 0.34;
      positions[i * 3 + 2] = -0.28 + Math.random() * 0.32;
      phases[i] = Math.random() * Math.PI * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: speckTex,
      color: '#ffdcb0',
      size: 0.0085,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dustPoints = new THREE.Points(geo, mat);
    this.dustPoints.userData.phases = phases;
    this.dustPoints.userData.basePos = positions.slice();
    this.scene.add(this.dustPoints);
  }

  _applyDiaryHingePose(openP) {
    const e = easeInOutCubic(clamp(openP, 0, 1));
    if (this.diaryRoot) this.diaryRoot.position.x = lerp(-0.105, 0.0, e);
    if (this.frontHinge) this.frontHinge.rotation.z = lerp(-Math.PI, 0.0, e);
    if (this.leftPageHinge) this.leftPageHinge.rotation.z = lerp(-Math.PI, 0.0, e);
    if (this.spineHinge) this.spineHinge.rotation.z = lerp(-Math.PI * 0.5, 0.0, e);
  }

  _getCameraTarget(mode) {
    const ox = this.lookOffset.x;
    const oy = this.lookOffset.y;
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const narrowPull = aspect < 0.9 ? 0.22 : aspect < 1.25 ? 0.09 : 0;

    if (mode === 'DESK_IDLE') {
      return {
        pos: new THREE.Vector3(0.015 + ox * 0.09, 0.52 + oy * 0.06, 0.81 + narrowPull),
        look: new THREE.Vector3(0.005 + ox * 0.04, 0.055 + oy * 0.025, -0.02),
      };
    }
    if (mode === 'READING') {
      return {
        pos: new THREE.Vector3(0.01 + ox * 0.075, 0.44 + oy * 0.05, 0.45 + narrowPull),
        look: new THREE.Vector3(0.0 + ox * 0.04, 0.02 + oy * 0.025, 0.01),
      };
    }
    return {
      pos: new THREE.Vector3(0.078 + ox * 0.04, 0.365 + oy * 0.03, 0.32 + narrowPull * 0.8),
      look: new THREE.Vector3(0.088 + ox * 0.025, 0.026 + oy * 0.018, 0.005),
    };
  }

  setMode(mode) {
    this.camMode = mode;
    this.openTarget = mode === 'DESK_IDLE' ? 0 : 1;
  }

  setLookInput(x, y) {
    this.lookInput.x = clamp(x, -1, 1);
    this.lookInput.y = clamp(y, -1, 1);
  }

  setCandleDip(amount) {
    this.candleDipTarget = clamp(amount, 0, 1);
  }

  setFadeProgress(value, seed = null) {
    if (!this.rightPageMat) return;
    const u = this.rightPageMat.userData.palUniforms;
    u.uFade.value = clamp(value, 0, 1);
    if (seed !== null) u.uSeed.value = seed;
  }

  setReplyReveal(value, seed = null) {
    if (!this.rightPageMat) return;
    const u = this.rightPageMat.userData.palUniforms;
    u.uReplyReveal.value = clamp(value, 0, 1);
    if (seed !== null) u.uSeed.value = seed;
  }

  setThinkPulse(amount) {
    if (!this.rightPageMat) return;
    this.rightPageMat.userData.palUniforms.uThinkPulse.value = clamp(amount, 0, 1);
  }

  setQuillState(mode, cursorUv = null, pulseStroke = false) {
    this.quillMode = mode;
    if (cursorUv) this.quillCursorUv = cursorUv;
    if (pulseStroke) this.quillStrokeEnergy = 1.0;
    if (mode === 'dipping') this.quillDipTimer = 0.0;
  }

  addCameraShake(amount, dir = 1) {
    if (this.reducedMotion) return;
    this.shakeEnergy = Math.min(1.0, this.shakeEnergy + amount);
    this.shakeDir = dir;
  }

  /**
   * Flip `count` flexible curling antique parchment sheets in a realistic cascading burst.
   * Calls `onSheetFlip(index, total, isFinal)` for synced foley & shake, then `onComplete()`.
   */
  triggerPageCascade(count = 1, dir = 1, { onSheetFlip, onComplete } = {}) {
    const safeCount = clamp(Math.round(count), 1, this.flipPool.length);
    if (this.flipPool.length === 0) {
      onComplete?.();
      return;
    }

    // Hide any leftover active sheets cleanly
    for (const m of this.flipPool) m.visible = false;

    const sheets = [];
    // Accelerate slightly through mid-burst like a hand riffling through diary pages!
    let delayAcc = 0;
    for (let i = 0; i < safeCount; i++) {
      const tNorm = safeCount > 1 ? i / (safeCount - 1) : 0.5;
      const speedFactor = safeCount >= 4 ? 0.72 + Math.sin(tNorm * Math.PI) * 0.45 : 1.0;
      const duration = safeCount === 1 ? 0.56 : 0.42 / speedFactor;
      const gap = safeCount === 1 ? 0 : 0.135 / speedFactor;

      sheets.push({
        mesh: this.flipPool[i],
        delay: delayAcc,
        duration,
        curl: 0.92 + (i % 3) * 0.12,
        seed: i * 1.9 + 0.4,
        started: false,
        finished: false,
        isFinal: i === safeCount - 1,
      });
      delayAcc += gap;
    }

    this.cascade = {
      active: true,
      dir,
      sheets,
      elapsed: 0,
      onComplete: onComplete || null,
      onSheetFlip: onSheetFlip || null,
    };
  }

  triggerPageTurn(dir = 1) {
    this.triggerPageCascade(1, dir, {
      onSheetFlip: () => this.addCameraShake(0.28, dir),
    });
  }

  _updateCascade(dt) {
    if (!this.cascade.active) return;
    this.cascade.elapsed += dt;
    let allDone = true;

    for (let i = 0; i < this.cascade.sheets.length; i++) {
      const s = this.cascade.sheets[i];
      const localT = this.cascade.elapsed - s.delay;
      if (localT < 0) {
        s.mesh.visible = false;
        allDone = false;
        continue;
      }

      if (!s.started) {
        s.started = true;
        s.mesh.visible = true;
        this.addCameraShake(s.isFinal ? 0.48 : 0.30, this.cascade.dir);
        this.cascade.onSheetFlip?.(i, this.cascade.sheets.length, s.isFinal);
      }

      const p = clamp(localT / s.duration, 0, 1);
      updateFlexibleSheetVertices(s.mesh, p, this.cascade.dir, s.curl, s.seed);

      if (p >= 1) {
        if (!s.finished) {
          s.finished = true;
          s.mesh.visible = false;
          if (s.isFinal) {
            this.addCameraShake(0.36, -this.cascade.dir);
          }
        }
      } else {
        allDone = false;
      }
    }

    if (allDone) {
      const cb = this.cascade.onComplete;
      this.cascade.active = false;
      this.cascade.onComplete = null;
      this.cascade.onSheetFlip = null;
      cb?.();
    }
  }

  _updateQuill(dt) {
    if (!this.quillRoot || !this.sampleRightPageUv) return;

    this.quillStrokeEnergy = Math.max(0, this.quillStrokeEnergy - dt * 5.2);

    if (this.quillMode === 'rest' || this.openProgress < 0.72) {
      this.quillTargetPos.copy(this.quillRestPos);
      this.quillTargetQuat.copy(this.quillRestQuat);
    } else if (this.quillMode === 'dipping') {
      this.quillDipTimer += dt;
      const dipWave = Math.sin(clamp(this.quillDipTimer / 0.75, 0, 1) * Math.PI);
      this.quillTargetPos.copy(this.quillRestPos);
      this.quillTargetPos.y -= 0.015 * dipWave;
      this.quillTargetQuat.copy(this.quillRestQuat);
    } else {
      this.sampleRightPageUv(this.quillCursorUv.u, this.quillCursorUv.v, this.quillWorldNib);

      // Move/wobble STRICTLY while actively typing (quillStrokeEnergy > 0).
      // The moment the user stops typing, hold DEAD STILL with zero bobbing or drift!
      const isActiveStroke = this.quillStrokeEnergy > 0.02;
      const hoverLift = isActiveStroke ? 0.0012 : 0.006;
      const strokeX = isActiveStroke ? Math.sin(this.elapsed * 32.0) * 0.0020 * this.quillStrokeEnergy : 0;
      const strokeZ = isActiveStroke ? Math.cos(this.elapsed * 26.0) * 0.0016 * this.quillStrokeEnergy : 0;
      const strokeBounce = isActiveStroke ? Math.abs(Math.sin(this.elapsed * 19.0)) * 0.0014 * this.quillStrokeEnergy : 0;

      this.quillTargetPos.set(
        this.quillWorldNib.x + strokeX,
        this.quillWorldNib.y + hoverLift + strokeBounce,
        this.quillWorldNib.z + strokeZ
      );

      const wobble = isActiveStroke ? Math.sin(this.elapsed * 24.0) * 0.03 * this.quillStrokeEnergy : 0;
      this.quillWriteEuler.set(-0.26 + wobble * 0.45, -0.25, -0.58 + wobble, 'YXZ');
      this.quillTargetQuat.setFromEuler(this.quillWriteEuler);
    }

    const followSpeed = this.quillMode === 'writing' ? 18.0 : this.quillMode === 'hover' ? 8.5 : 4.2;
    const alpha = 1 - Math.exp(-followSpeed * dt);
    this.quillWritePos.lerp(this.quillTargetPos, alpha);

    const dist = this.quillWritePos.distanceTo(this.quillTargetPos);
    const arcLift = this.quillMode === 'dipping' || this.quillMode === 'rest'
      ? Math.min(0.085, dist * 0.45)
      : Math.min(0.055, dist * 0.35);

    this.quillWriteQuat.slerp(this.quillTargetQuat, alpha);

    this.quillRoot.position.set(
      this.quillWritePos.x,
      this.quillWritePos.y + arcLift * 0.35,
      this.quillWritePos.z
    );
    this.quillRoot.quaternion.copy(this.quillWriteQuat);
  }

  _updateLighting(dt) {
    this.candleDip = lerp(this.candleDip, this.candleDipTarget, 1 - Math.exp(-4.5 * dt));

    // Real-time slow beeswax melting (shrinks gracefully down to ~56% height over ~16 min, base pinned inside brass socket!)
    if (!this.reducedMotion && this.meltProgress < 1) {
      this.meltProgress = Math.min(1, this.meltProgress + dt * 0.00105);
    }
    const scaleY = 1.0 - this.meltProgress * 0.44;
    const socketFloorY = 0.039; // bottom of wax pillar seated inside brass holder socket (glTF Y-up)
    const meltDropY = (1.0 - scaleY) * (0.166 - socketFloorY);

    if (this.candleWaxPillar) {
      this.candleWaxPillar.scale.y = this.waxBaseScaleY * scaleY;
      // Keep bottom pinned flush inside brass socket as pillar shrinks!
      this.candleWaxPillar.position.y = this.waxBasePosY + socketFloorY * (1.0 - scaleY);
    }
    if (this.candleWaxDrips) {
      // Drips settle gently downward and bulge slightly wider as wax pools
      this.candleWaxDrips.scale.set(
        this.dripsBaseScale.x * (1.0 + this.meltProgress * 0.08),
        this.dripsBaseScale.y * (1.0 - this.meltProgress * 0.34),
        this.dripsBaseScale.z * (1.0 + this.meltProgress * 0.08)
      );
      this.candleWaxDrips.position.y = this.dripsBasePosY;
    }
    if (this.candleWick) {
      this.candleWick.position.y = this.wickBasePosY - meltDropY;
    }

    const t = this.elapsed;
    // Also subtly puff the flame when pages flutter rapidly nearby!
    const draftBoost = this.cascade.active ? 0.16 * Math.sin(t * 28.0) : 0;
    const flicker = this.reducedMotion
      ? 1.0
      : 1.0 +
        Math.sin(t * 7.3) * 0.045 +
        Math.sin(t * 17.9 + 1.2) * 0.026 +
        Math.sin(t * 31.4 + 2.8) * 0.015 +
        Math.sin(t * 2.1) * Math.sin(t * 5.7) * 0.04 +
        draftBoost;

    const dipScale = 1.0 - this.candleDip * 0.42;

    if (this.candleLight) {
      this.candleLight.intensity = 1.78 * flicker * dipScale;
      this.candleLight.color.setRGB(
        1.0,
        lerp(0.61, 0.43, this.candleDip),
        lerp(0.28, 0.14, this.candleDip)
      );
      if (this.candleFlame) {
        const base = new THREE.Vector3();
        this.candleFlame.getWorldPosition(base);
        this.candleLight.position.set(
          base.x + Math.sin(t * 5.1) * 0.0025 + (this.cascade.active ? this.shakeDir * -0.004 : 0),
          base.y + 0.022 - this.candleDip * 0.009,
          base.z + Math.cos(t * 4.3) * 0.002
        );
      }
    }

    if (this.candleGlowLight) {
      this.candleGlowLight.intensity = 0.26 * flicker * dipScale;
      if (this.candleFlame) {
        const base = new THREE.Vector3();
        this.candleFlame.getWorldPosition(base);
        this.candleGlowLight.position.set(base.x, base.y - 0.02, base.z);
      }
    }

    if (this.candleGlowSprite) {
      if (this.candleFlame) {
        const base = new THREE.Vector3();
        this.candleFlame.getWorldPosition(base);
        this.candleGlowSprite.position.set(base.x, base.y + 0.018, base.z);
      }
      const s = 0.23 * (0.94 + flicker * 0.08) * (1.0 - this.candleDip * 0.28);
      this.candleGlowSprite.scale.set(s, s * 1.12, 1);
      this.candleGlowSprite.material.opacity = clamp(0.46 * flicker * dipScale, 0.12, 0.66);
    }

    if (this.candleFlame) {
      const draftLean = this.cascade.active ? -this.cascade.dir * 0.003 : 0;
      const swayX = this.reducedMotion ? 0 : Math.sin(t * 4.7) * 0.0012 + draftLean;
      const swayZ = this.reducedMotion ? 0 : Math.cos(t * 3.9) * 0.001;
      const sy = (0.94 + flicker * 0.09) * (1.0 - this.candleDip * 0.34);
      const sx = (0.96 + (2 - flicker) * 0.04) * (1.0 - this.candleDip * 0.16);
      this.candleFlame.position.set(
        this.flameBasePos.x + swayX,
        this.flameBasePos.y - meltDropY,
        this.flameBasePos.z + swayZ
      );
      this.candleFlame.scale.set(
        this.flameBaseScale.x * sx,
        this.flameBaseScale.y * sy,
        this.flameBaseScale.z * sx
      );
    }

    if (this.dustPoints && !this.reducedMotion) {
      const attr = this.dustPoints.geometry.getAttribute('position');
      const base = this.dustPoints.userData.basePos;
      const phases = this.dustPoints.userData.phases;
      for (let i = 0; i < phases.length; i++) {
        const ph = phases[i];
        attr.array[i * 3 + 0] = base[i * 3 + 0] + Math.sin(t * 0.25 + ph) * 0.018;
        attr.array[i * 3 + 1] = base[i * 3 + 1] + ((t * 0.008 + ph * 0.1) % 0.42) - 0.18;
        attr.array[i * 3 + 2] = base[i * 3 + 2] + Math.cos(t * 0.21 + ph * 1.3) * 0.015;
      }
      attr.needsUpdate = true;
    }
  }

  start() {
    if (this.rafId !== null) return;
    this.clock.start();
    const tick = () => {
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(this.clock.getDelta(), 0.05);
      this.elapsed += dt;

      if (this.rightPageMat) {
        this.rightPageMat.userData.palUniforms.uTime.value = this.elapsed;
      }

      // Rare quiet tallow crackle hook tied to candle flicker
      if (!this.reducedMotion && Math.random() < dt * 0.18) {
        this.onCandleCrackle?.();
      }

      this.externalTick?.(dt, this.elapsed);

      if (Math.abs(this.openProgress - this.openTarget) > 0.0005) {
        this.openProgress = lerp(this.openProgress, this.openTarget, 1 - Math.exp(-3.6 * dt));
        this._applyDiaryHingePose(this.openProgress);
      }

      this._updateCascade(dt);

      // Camera smooth follow + damped tactile micro screenshake on page flips!
      this.lookOffset.x = lerp(this.lookOffset.x, this.lookInput.x, 1 - Math.exp(-5.0 * dt));
      this.lookOffset.y = lerp(this.lookOffset.y, this.lookInput.y, 1 - Math.exp(-5.0 * dt));
      const target = this._getCameraTarget(this.camMode);
      const camAlpha = 1 - Math.exp(-3.4 * dt);
      this.camPos.lerp(target.pos, camAlpha);
      this.camLook.lerp(target.look, camAlpha);

      this.shakeEnergy *= Math.exp(-9.5 * dt);
      if (this.shakeEnergy > 0.004 && !this.reducedMotion) {
        const amp = this.shakeEnergy * 0.0048;
        const sx = (Math.sin(this.elapsed * 54.0) * 0.7 + Math.cos(this.elapsed * 83.0) * 0.3) * amp * this.shakeDir;
        const sy = Math.sin(this.elapsed * 67.0) * amp * 0.65;
        this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
        this.camera.lookAt(this.camLook.x + sx * 0.35, this.camLook.y + sy * 0.25, this.camLook.z);
      } else {
        this.camera.position.copy(this.camPos);
        this.camera.lookAt(this.camLook);
      }

      this._updateQuill(dt);
      this._updateLighting(dt);

      this.renderer.render(this.scene, this.camera);
    };
    tick();
  }

  dispose() {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this._onResize);
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.renderer.dispose();
  }
}
