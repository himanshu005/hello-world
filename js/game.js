import * as THREE from '../lib/three.module.min.js';
import { SoundEngine } from './audio.js';
import { DIRECTIONS, InputController } from './controls.js';

const GRID_SIZE = 20;
const TILE_SIZE = 1;
const BOARD_SPAN = GRID_SIZE * TILE_SIZE;
const HALF_OFFSET = (GRID_SIZE - 1) * 0.5;
const WALL_THICKNESS = 0.68;
const WALL_HEIGHT = 0.72;
const OUTER_HALF = BOARD_SPAN * 0.5 + WALL_THICKNESS + 0.14;

const HIGH_SCORE_KEY = 'snake3d_high_score';
const DPAD_PREF_KEY = 'snake3d_dpad_pref';

const POINTS_STANDARD = 10;
const POINTS_BONUS = 50;
const POINTS_PER_LEVEL = 50;
const MAX_LEVEL = 12;
const BASE_TICK_SEC = 0.172;
const MIN_TICK_SEC = 0.068;
const TICK_STEP_SEC = 0.0095;
const BONUS_EVERY_N_APPLES = 5;

const CAMERA_FOV = 42;
const CAMERA_PITCH_RAD = THREE.MathUtils.degToRad(56);

function readStorage(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage failures (e.g. private browsing restrictions).
  }
}

function gridToWorldX(gx) {
  return (gx - HALF_OFFSET) * TILE_SIZE;
}

function gridToWorldZ(gz) {
  return (gz - HALF_OFFSET) * TILE_SIZE;
}

function directionToYaw(dir) {
  // Local snake head snout faces +X (rotation.y = 0).
  return Math.atan2(-dir.z, dir.x);
}

function lerpAngle(current, target, t) {
  let delta = target - current;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return current + delta * t;
}

function createRoundedBoxGeometry(width, height, depth, radius = 0.1, bevel = 0.06) {
  const hw = width * 0.5 - bevel;
  const hd = depth * 0.5 - bevel;
  const r = Math.min(radius, hw * 0.8, hd * 0.8);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const extrudeDepth = Math.max(0.02, height - bevel * 2);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 5,
  });

  geometry.rotateX(-Math.PI / 2);
  geometry.center();
  return geometry;
}

function createBoardTexture() {
  const size = 1024;
  const tilePx = size / GRID_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  for (let gz = 0; gz < GRID_SIZE; gz += 1) {
    for (let gx = 0; gx < GRID_SIZE; gx += 1) {
      const isLight = (gx + gz) % 2 === 0;
      const x = gx * tilePx;
      const z = gz * tilePx;

      // Subtle warm-cool slate checkerboard with gentle inner shading
      const grad = ctx.createRadialGradient(
        x + tilePx * 0.45,
        z + tilePx * 0.42,
        tilePx * 0.08,
        x + tilePx * 0.5,
        z + tilePx * 0.5,
        tilePx * 0.72,
      );
      if (isLight) {
        grad.addColorStop(0, '#2b3340');
        grad.addColorStop(1, '#232a35');
      } else {
        grad.addColorStop(0, '#212832');
        grad.addColorStop(1, '#1b212a');
      }

      ctx.fillStyle = grad;
      ctx.fillRect(x, z, tilePx, tilePx);

      // Subtle recessed bevel rim per tile
      ctx.strokeStyle = 'rgba(10, 13, 18, 0.34)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 0.75, z + 0.75, tilePx - 1.5, tilePx - 1.5);
    }
  }

  // Fine mineral grain so the slate surface feels tactile rather than plastic.
  const imgData = ctx.getImageData(0, 0, size, size);
  const data = imgData.data;
  let seed = 1337;
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const grain = ((seed & 255) / 255 - 0.5) * 9;
    data[i] = Math.max(0, Math.min(255, data[i] + grain));
    data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + grain));
    data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + grain));
  }
  ctx.putImageData(imgData, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function createBrushedBronzeTexture() {
  const width = 256;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#8b8375';
  ctx.fillRect(0, 0, width, height);

  let seed = 4201;
  for (let y = 0; y < height; y += 1) {
    seed = (seed * 16807) % 2147483647;
    const shade = 112 + (seed % 34);
    const warm = shade + 12;
    ctx.fillStyle = `rgb(${warm}, ${shade + 4}, ${shade - 8})`;
    ctx.fillRect(0, y, width, 1);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function createCountdownRingMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uProgress: { value: 1.0 },
      uColor: { value: new THREE.Color(0xf6c453) },
      uOpacity: { value: 0.9 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uProgress;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;

      void main() {
        vec2 centered = vUv - vec2(0.5);
        float dist = length(centered);
        if (dist < 0.34 || dist > 0.48) discard;

        // Clockwise sweep starting from top (+Y in plane UV)
        float angle = atan(centered.x, centered.y);
        float normAngle = mod(angle + 6.2831853, 6.2831853) / 6.2831853;
        float track = 0.16;
        float filled = step(normAngle, uProgress);
        float edge = smoothstep(0.34, 0.36, dist) * smoothstep(0.48, 0.46, dist);
        float alpha = mix(track, uOpacity, filled) * edge;

        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}

class SnakeGame {
  constructor() {
    this.canvas = document.getElementById('gameCanvas');
    this.stage = document.querySelector('.stage');
    this.hudEl = document.getElementById('hud');
    this.dpadEl = document.getElementById('dpad');

    this.ui = {
      score: document.getElementById('scoreValue'),
      best: document.getElementById('bestValue'),
      level: document.getElementById('levelValue'),
      speedFill: document.getElementById('speedFill'),
      dpadToggleBtn: document.getElementById('dpadToggleBtn'),
      muteBtn: document.getElementById('muteBtn'),
      iconSoundOn: document.getElementById('iconSoundOn'),
      iconSoundOff: document.getElementById('iconSoundOff'),
      pauseBtn: document.getElementById('pauseBtn'),
      iconPause: document.getElementById('iconPause'),
      iconResume: document.getElementById('iconResume'),
      toast: document.getElementById('toast'),
      startOverlay: document.getElementById('startOverlay'),
      playBtn: document.getElementById('playBtn'),
      pauseOverlay: document.getElementById('pauseOverlay'),
      resumeBtn: document.getElementById('resumeBtn'),
      pauseRestartBtn: document.getElementById('pauseRestartBtn'),
      gameOverOverlay: document.getElementById('gameOverOverlay'),
      crashReason: document.getElementById('crashReason'),
      newBestFlag: document.getElementById('newBestFlag'),
      finalScore: document.getElementById('finalScore'),
      finalBest: document.getElementById('finalBest'),
      finalLength: document.getElementById('finalLength'),
      finalLevel: document.getElementById('finalLevel'),
      playAgainBtn: document.getElementById('playAgainBtn'),
      webglFallback: document.getElementById('webglFallback'),
    };

    this.audio = new SoundEngine();
    this.prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    this.state = 'menu';
    this.score = 0;
    this.highScore = Math.max(0, parseInt(readStorage(HIGH_SCORE_KEY) || '0', 10) || 0);
    this.level = 1;
    this.applesEaten = 0;
    this.isNewBest = false;
    this.tickInterval = BASE_TICK_SEC;
    this.accumulator = 0;
    this.elapsedTime = 0;
    this.lastFrameTime = 0;
    this.rafId = 0;
    this.toastTimer = 0;

    // Snake simulation state
    this.segments = [];
    this.direction = DIRECTIONS.right;
    this.headYaw = directionToYaw(this.direction);
    this.eatPulse = 0;
    this.shakeTimer = 0;
    this.shakeIntensity = 0;

    // Collectibles
    this.food = { x: 14, z: 10 };
    this.bonusFood = null; // { x, z, remaining, duration }

    // Camera framing target
    this.cameraBasePos = new THREE.Vector3(0, 26, 18);
    this.cameraTarget = new THREE.Vector3(0, 0, 0);

    // D-pad visibility (manual override persists in localStorage)
    const savedDpad = readStorage(DPAD_PREF_KEY);
    this.dpadUserOverride = savedDpad === '1' || savedDpad === '0';
    this.dpadVisible = this.dpadUserOverride
      ? savedDpad === '1'
      : this._shouldAutoShowDpad();

    // Pools for 3D objects
    this.segmentMeshes = [];
    this.segmentMaterials = [];
    this.jointMeshes = [];
    this.particles = [];
    this.particleGeometry = null;

    if (!this._initRenderer()) {
      this.ui.startOverlay.classList.add('is-hidden');
      this.ui.webglFallback.classList.remove('is-hidden');
      return;
    }

    this._buildScene();
    this._initControls();
    this._bindUIEvents();
    this._syncAudioUI();
    this._syncDpadUI();
    this._resetRoundState();
    this._setState('menu');
    this._updateCameraFraming();
    this._updateHUD();

    this.lastFrameTime = performance.now();
    this.rafId = window.requestAnimationFrame(this._loop.bind(this));
  }

  _shouldAutoShowDpad() {
    const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    return coarsePointer || window.innerWidth <= 768;
  }

  _initRenderer() {
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      return false;
    }

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (this.state === 'playing') {
        this._setState('paused');
      }
    });

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x13171e);
    this.scene.fog = new THREE.FogExp2(0x13171e, 0.011);

    this.camera = new THREE.PerspectiveCamera(
      CAMERA_FOV,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.1,
      160,
    );

    return true;
  }

  _buildScene() {
    // ===== Lighting =====
    const hemiLight = new THREE.HemisphereLight(0xd2e1ee, 0x2c2620, 0.92);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e4, 2.0);
    keyLight.position.set(11, 26, 13);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 6;
    keyLight.shadow.camera.far = 52;
    keyLight.shadow.camera.left = -13.5;
    keyLight.shadow.camera.right = 13.5;
    keyLight.shadow.camera.top = 13.5;
    keyLight.shadow.camera.bottom = -13.5;
    keyLight.shadow.bias = -0.00045;
    keyLight.shadow.normalBias = 0.025;
    keyLight.shadow.radius = 2.6;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x88b4d8, 0.65);
    rimLight.position.set(-16, 13, -15);
    this.scene.add(rimLight);

    // ===== Ground Studio Plane (catches faint board shadow) =====
    const studioFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 180),
      new THREE.MeshStandardMaterial({
        color: 0x10141a,
        roughness: 0.94,
        metalness: 0.08,
      }),
    );
    studioFloor.rotation.x = -Math.PI / 2;
    studioFloor.position.y = -1.62;
    studioFloor.receiveShadow = true;
    this.scene.add(studioFloor);

    // ===== 3D Arena Slab & Grid =====
    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);

    const boardTexture = createBoardTexture();
    const boardTopGeo = new THREE.BoxGeometry(BOARD_SPAN, 0.24, BOARD_SPAN);
    const boardTopMat = new THREE.MeshStandardMaterial({
      map: boardTexture,
      roughness: 0.78,
      metalness: 0.14,
    });
    const boardTop = new THREE.Mesh(boardTopGeo, boardTopMat);
    boardTop.position.y = -0.12;
    boardTop.receiveShadow = true;
    this.boardGroup.add(boardTop);

    // Heavy pedestal apron under the board for clean 3D depth
    const pedestalGeo = new THREE.BoxGeometry(BOARD_SPAN + WALL_THICKNESS * 2 + 0.16, 1.38, BOARD_SPAN + WALL_THICKNESS * 2 + 0.16);
    const pedestalMat = new THREE.MeshStandardMaterial({
      color: 0x191f27,
      roughness: 0.85,
      metalness: 0.24,
    });
    const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
    pedestal.position.y = -0.92;
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    this.boardGroup.add(pedestal);

    // Subtle crisp grid lines raised slightly to eliminate z-fighting
    const gridVerts = [];
    const halfSpan = BOARD_SPAN * 0.5;
    for (let i = 0; i <= GRID_SIZE; i += 1) {
      const p = -halfSpan + i * TILE_SIZE;
      gridVerts.push(p, 0.006, -halfSpan, p, 0.006, halfSpan);
      gridVerts.push(-halfSpan, 0.006, p, halfSpan, 0.006, p);
    }
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridVerts, 3));
    const gridMat = new THREE.LineBasicMaterial({
      color: 0x5c6e85,
      transparent: true,
      opacity: 0.22,
    });
    const gridLines = new THREE.LineSegments(gridGeo, gridMat);
    this.boardGroup.add(gridLines);

    // ===== Raised Architectural Border Walls & Corner Pillars =====
    const railTexture = createBrushedBronzeTexture();
    const wallMat = new THREE.MeshStandardMaterial({
      map: railTexture,
      color: 0xb7ab97,
      roughness: 0.44,
      metalness: 0.58,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xc9b38c,
      roughness: 0.34,
      metalness: 0.72,
    });

    const wallOffset = halfSpan + WALL_THICKNESS * 0.5;
    const longSpan = BOARD_SPAN + WALL_THICKNESS * 2;
    const horizWallGeo = createRoundedBoxGeometry(longSpan, WALL_HEIGHT, WALL_THICKNESS, 0.14, 0.06);
    const vertWallGeo = createRoundedBoxGeometry(WALL_THICKNESS, WALL_HEIGHT, BOARD_SPAN + 0.08, 0.14, 0.06);

    const wallConfigs = [
      { geo: horizWallGeo, x: 0, z: -wallOffset },
      { geo: horizWallGeo, x: 0, z: wallOffset },
      { geo: vertWallGeo, x: -wallOffset, z: 0 },
      { geo: vertWallGeo, x: wallOffset, z: 0 },
    ];

    for (const cfg of wallConfigs) {
      const wall = new THREE.Mesh(cfg.geo, wallMat);
      wall.position.set(cfg.x, WALL_HEIGHT * 0.5 - 0.04, cfg.z);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.boardGroup.add(wall);
    }

    // Subtle brass inner inlay strip around board perimeter
    const trimGeo = createRoundedBoxGeometry(BOARD_SPAN + 0.14, 0.08, 0.08, 0.03, 0.015);
    const trimOffset = halfSpan + 0.05;
    const trimPositions = [
      { x: 0, z: -trimOffset, ry: 0 },
      { x: 0, z: trimOffset, ry: 0 },
      { x: -trimOffset, z: 0, ry: Math.PI / 2 },
      { x: trimOffset, z: 0, ry: Math.PI / 2 },
    ];
    for (const tp of trimPositions) {
      const strip = new THREE.Mesh(trimGeo, capMat);
      strip.position.set(tp.x, 0.04, tp.z);
      strip.rotation.y = tp.ry;
      this.boardGroup.add(strip);
    }

    // Corner pillars
    const pillarGeo = createRoundedBoxGeometry(WALL_THICKNESS + 0.2, WALL_HEIGHT + 0.2, WALL_THICKNESS + 0.2, 0.16, 0.06);
    const corners = [
      [-wallOffset, -wallOffset],
      [wallOffset, -wallOffset],
      [-wallOffset, wallOffset],
      [wallOffset, wallOffset],
    ];
    for (const [cx, cz] of corners) {
      const pillar = new THREE.Mesh(pillarGeo, capMat);
      pillar.position.set(cx, (WALL_HEIGHT + 0.2) * 0.5 - 0.04, cz);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      this.boardGroup.add(pillar);
    }

    // ===== Snake Container & Shared Geometries =====
    this.snakeGroup = new THREE.Group();
    this.scene.add(this.snakeGroup);

    this.bodySegmentGeo = createRoundedBoxGeometry(0.8, 0.62, 0.8, 0.24, 0.09);
    this.jointGeo = new THREE.SphereGeometry(0.32, 16, 12);
    this.jointMat = new THREE.MeshStandardMaterial({
      color: 0x20956a,
      roughness: 0.34,
      metalness: 0.16,
    });

    this.headGroup = this._buildSnakeHead();
    this.snakeGroup.add(this.headGroup);

    // ===== Collectibles =====
    this._buildFoodObjects();

    // ===== Particle Pool =====
    this.particleGeometry = new THREE.OctahedronGeometry(0.11, 0);
    this.particleGroup = new THREE.Group();
    this.scene.add(this.particleGroup);
  }

  _buildSnakeHead() {
    const group = new THREE.Group();

    const headMat = new THREE.MeshStandardMaterial({
      color: 0x35d08e,
      roughness: 0.24,
      metalness: 0.18,
      emissive: 0x0a3826,
      emissiveIntensity: 0.32,
    });

    // Main sculpted cranium
    const skull = new THREE.Mesh(createRoundedBoxGeometry(0.92, 0.72, 0.88, 0.28, 0.1), headMat);
    skull.position.set(0.02, 0.38, 0);
    skull.castShadow = true;
    skull.receiveShadow = true;
    group.add(skull);

    // Tapered front snout facing +X
    const snout = new THREE.Mesh(createRoundedBoxGeometry(0.46, 0.44, 0.64, 0.2, 0.07), headMat);
    snout.position.set(0.38, 0.27, 0);
    snout.castShadow = true;
    group.add(snout);

    // Expressive obsidian eyes with crisp white catchlights
    const eyeSocketMat = new THREE.MeshStandardMaterial({
      color: 0x1a5a42,
      roughness: 0.45,
      metalness: 0.1,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0x0c1015,
      roughness: 0.08,
      metalness: 0.35,
    });
    const highlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    const socketGeo = new THREE.SphereGeometry(0.135, 14, 12);
    const eyeGeo = new THREE.SphereGeometry(0.108, 16, 14);
    const glintGeo = new THREE.SphereGeometry(0.036, 10, 8);

    for (const side of [-1, 1]) {
      const socket = new THREE.Mesh(socketGeo, eyeSocketMat);
      socket.position.set(0.21, 0.7, side * 0.3);
      group.add(socket);

      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(0.27, 0.73, side * 0.31);
      group.add(eye);

      const glint = new THREE.Mesh(glintGeo, highlightMat);
      glint.position.set(0.33, 0.785, side * 0.325);
      group.add(glint);
    }

    // Subtle forked tongue tucked inside snout
    this.tongueMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.035, 0.07),
      new THREE.MeshStandardMaterial({
        color: 0xe6534b,
        roughness: 0.35,
        emissive: 0x5c1410,
        emissiveIntensity: 0.4,
      }),
    );
    this.tongueMesh.position.set(0.56, 0.19, 0);
    this.tongueMesh.scale.x = 0.01;
    group.add(this.tongueMesh);

    return group;
  }

  _buildFoodObjects() {
    // Standard Coral-Ruby Collectible
    this.foodGroup = new THREE.Group();
    this.foodVisual = new THREE.Group();
    this.foodGroup.add(this.foodVisual);

    const gemMat = new THREE.MeshStandardMaterial({
      color: 0xf25f54,
      roughness: 0.18,
      metalness: 0.22,
      emissive: 0xa62018,
      emissiveIntensity: 0.65,
    });
    const gemCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 1), gemMat);
    gemCore.scale.set(0.95, 1.08, 0.95);
    gemCore.castShadow = true;
    this.foodVisual.add(gemCore);

    // Small jade stem & leaf accent on top
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.04, 0.2, 8),
      new THREE.MeshStandardMaterial({ color: 0x5d442d, roughness: 0.8 }),
    );
    stem.position.set(0, 0.38, 0);
    stem.rotation.z = 0.18;
    this.foodVisual.add(stem);

    const leaf = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 10, 8),
      new THREE.MeshStandardMaterial({
        color: 0x3ccf8f,
        roughness: 0.42,
        emissive: 0x10442d,
        emissiveIntensity: 0.3,
      }),
    );
    leaf.scale.set(1.5, 0.32, 0.72);
    leaf.position.set(0.11, 0.43, 0);
    leaf.rotation.z = 0.35;
    this.foodVisual.add(leaf);

    // Grounded target ring for instant grid-tile clarity
    const foodRing = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.42, 32),
      new THREE.MeshBasicMaterial({
        color: 0xff7766,
        transparent: true,
        opacity: 0.48,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    foodRing.rotation.x = -Math.PI / 2;
    foodRing.position.y = 0.024;
    this.foodGroup.add(foodRing);
    this.foodRing = foodRing;

    this.foodLight = new THREE.PointLight(0xff6b57, 4.2, 5.5, 2);
    this.foodLight.position.set(0, 0.85, 0);
    this.foodGroup.add(this.foodLight);
    this.scene.add(this.foodGroup);

    // Bonus Golden Collectible
    this.bonusGroup = new THREE.Group();
    this.bonusGroup.visible = false;
    this.bonusVisual = new THREE.Group();
    this.bonusGroup.add(this.bonusVisual);

    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xffcf54,
      roughness: 0.18,
      metalness: 0.84,
      emissive: 0xaa6f0e,
      emissiveIntensity: 0.65,
    });
    const bonusCore = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), goldMat);
    bonusCore.castShadow = true;
    this.bonusVisual.add(bonusCore);

    this.bonusHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.036, 10, 32),
      new THREE.MeshStandardMaterial({
        color: 0xffe49e,
        roughness: 0.22,
        metalness: 0.85,
        emissive: 0x996512,
        emissiveIntensity: 0.55,
      }),
    );
    this.bonusHalo.rotation.x = Math.PI / 3;
    this.bonusVisual.add(this.bonusHalo);

    this.bonusCountdownMat = createCountdownRingMaterial();
    const bonusRing = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.98), this.bonusCountdownMat);
    bonusRing.rotation.x = -Math.PI / 2;
    bonusRing.position.y = 0.028;
    this.bonusGroup.add(bonusRing);

    this.bonusLight = new THREE.PointLight(0xffd25b, 6.2, 7.2, 2);
    this.bonusLight.position.set(0, 0.95, 0);
    this.bonusGroup.add(this.bonusLight);
    this.scene.add(this.bonusGroup);
  }

  _initControls() {
    this.controls = new InputController({
      swipeTarget: this.stage,
      dpadElement: this.dpadEl,
      deadzone: 28,
      maxQueueLength: 2,
      onUnlockAudio: () => this.audio.unlock(),
      onPauseToggle: () => {
        if (this.state === 'playing' || this.state === 'paused') {
          this.togglePause();
        }
      },
      onConfirm: () => {
        if (this.state === 'menu' || this.state === 'gameover') {
          this.startNewGame();
        } else if (this.state === 'paused') {
          this.togglePause();
        }
      },
      onMuteToggle: () => this.toggleMute(),
      onTurnAccepted: () => this.audio.playTurn(),
      isPlaying: () => this.state === 'playing',
    });

    this.controls.onDirectionInput = (dirName) => {
      if (this.state !== 'playing') return;
      this.controls.enqueueDirection(dirName, this.direction);
    };
  }

  _bindUIEvents() {
    this.ui.playBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.startNewGame();
    });

    this.ui.playAgainBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.startNewGame();
    });

    this.ui.resumeBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.togglePause();
    });

    this.ui.pauseRestartBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.startNewGame();
    });

    this.ui.pauseBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.togglePause();
    });

    this.ui.muteBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.toggleMute();
    });

    this.ui.dpadToggleBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playClick();
      this.toggleDpad();
    });

    const handleResize = () => {
      if (!this.dpadUserOverride) {
        const autoShow = this._shouldAutoShowDpad();
        if (autoShow !== this.dpadVisible) {
          this.dpadVisible = autoShow;
          this._syncDpadUI();
        }
      }
      this._updateCameraFraming();
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', () => {
      window.setTimeout(handleResize, 120);
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') {
        this._setState('paused');
      }
    });
  }

  toggleMute() {
    const nextMuted = this.audio.toggleMute();
    this._syncAudioUI();
    if (!nextMuted) {
      this.audio.playClick();
    }
  }

  toggleDpad() {
    this.dpadUserOverride = true;
    this.dpadVisible = !this.dpadVisible;
    writeStorage(DPAD_PREF_KEY, this.dpadVisible ? '1' : '0');
    this._syncDpadUI();
    this._updateCameraFraming();
  }

  togglePause() {
    if (this.state === 'playing') {
      this._setState('paused');
    } else if (this.state === 'paused') {
      this.lastFrameTime = performance.now();
      this._setState('playing');
    }
  }

  startNewGame() {
    this.audio.unlock();
    this._resetRoundState();
    this._setState('playing');
    this.audio.playStart();
    this.lastFrameTime = performance.now();
  }

  _syncAudioUI() {
    const muted = this.audio.isMuted();
    this.ui.muteBtn.setAttribute('aria-pressed', String(muted));
    this.ui.muteBtn.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
    this.ui.iconSoundOn.classList.toggle('is-hidden', muted);
    this.ui.iconSoundOff.classList.toggle('is-hidden', !muted);
  }

  _syncDpadUI() {
    this.ui.dpadToggleBtn.setAttribute('aria-pressed', String(this.dpadVisible));
    const showDuringState = this.dpadVisible && (this.state === 'playing' || this.state === 'paused');
    this.dpadEl.classList.toggle('is-hidden', !showDuringState);
  }

  _setState(nextState) {
    this.state = nextState;
    document.documentElement.dataset.gameState = nextState;

    this.ui.startOverlay.classList.toggle('is-hidden', nextState !== 'menu');
    this.ui.pauseOverlay.classList.toggle('is-hidden', nextState !== 'paused');
    this.ui.gameOverOverlay.classList.toggle('is-hidden', nextState !== 'gameover');

    const canPause = nextState === 'playing' || nextState === 'paused';
    this.ui.pauseBtn.disabled = !canPause;
    this.ui.pauseBtn.setAttribute('aria-pressed', String(nextState === 'paused'));
    this.ui.pauseBtn.setAttribute('aria-label', nextState === 'paused' ? 'Resume game' : 'Pause game');
    this.ui.iconPause.classList.toggle('is-hidden', nextState === 'paused');
    this.ui.iconResume.classList.toggle('is-hidden', nextState !== 'paused');

    this._syncDpadUI();
    this._updateCameraFraming();
  }

  _showToast(message, variant = '') {
    this.ui.toast.textContent = message;
    this.ui.toast.className = 'toast is-visible';
    if (variant) {
      this.ui.toast.classList.add(`toast--${variant}`);
    }
    this.toastTimer = 1.6;
  }

  _resetRoundState() {
    this.score = 0;
    this.level = 1;
    this.applesEaten = 0;
    this.isNewBest = false;
    this.tickInterval = BASE_TICK_SEC;
    this.accumulator = 0;
    this.eatPulse = 0;
    this.shakeTimer = 0;
    this.bonusFood = null;
    this.bonusGroup.visible = false;

    this.direction = DIRECTIONS.right;
    this.headYaw = directionToYaw(this.direction);
    this.controls.clearQueue();

    // Start centered facing +X with plenty of reaction distance
    this.segments = [
      { x: 8, z: 10, prevX: 8, prevZ: 10 },
      { x: 7, z: 10, prevX: 7, prevZ: 10 },
      { x: 6, z: 10, prevX: 6, prevZ: 10 },
      { x: 5, z: 10, prevX: 5, prevZ: 10 },
    ];

    this._syncSnakeMeshesCount();
    this._spawnFood();
    this._updateFoodVisuals(0);
    this._updateSnakeVisuals(1, 0);
    this._clearParticles();
    this._updateHUD();
  }

  _getTickIntervalForLevel(level) {
    return Math.max(MIN_TICK_SEC, BASE_TICK_SEC - (level - 1) * TICK_STEP_SEC);
  }

  _updateHUD() {
    this.ui.score.textContent = String(this.score);
    this.ui.best.textContent = String(this.highScore);
    this.ui.level.textContent = String(this.level);

    const speedPct = Math.round(12 + ((this.level - 1) / (MAX_LEVEL - 1)) * 88);
    this.ui.speedFill.style.width = `${Math.min(100, Math.max(12, speedPct))}%`;
  }

  _getFreeCells(extraBlocked = []) {
    const occupied = new Set();
    for (const seg of this.segments) {
      occupied.add(`${seg.x},${seg.z}`);
    }
    for (const cell of extraBlocked) {
      if (cell) occupied.add(`${cell.x},${cell.z}`);
    }

    const free = [];
    for (let z = 0; z < GRID_SIZE; z += 1) {
      for (let x = 0; x < GRID_SIZE; x += 1) {
        if (!occupied.has(`${x},${z}`)) {
          free.push({ x, z });
        }
      }
    }
    return free;
  }

  _spawnFood() {
    const free = this._getFreeCells([this.bonusFood]);
    if (free.length === 0) return;
    const pick = free[Math.floor(Math.random() * free.length)];
    this.food = { x: pick.x, z: pick.z };
    this.foodGroup.position.set(gridToWorldX(pick.x), 0, gridToWorldZ(pick.z));
  }

  _spawnBonusFood() {
    if (this.bonusFood) return;
    const free = this._getFreeCells([this.food]);
    if (free.length === 0) return;
    const pick = free[Math.floor(Math.random() * free.length)];
    const duration = Math.max(6.2, 9.2 - (this.level - 1) * 0.25);
    this.bonusFood = {
      x: pick.x,
      z: pick.z,
      remaining: duration,
      duration,
    };
    this.bonusGroup.position.set(gridToWorldX(pick.x), 0, gridToWorldZ(pick.z));
    this.bonusGroup.visible = true;
    this.bonusCountdownMat.uniforms.uProgress.value = 1.0;
  }

  _syncSnakeMeshesCount() {
    const neededBody = Math.max(0, this.segments.length - 1);
    while (this.segmentMeshes.length < neededBody) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x26b27b,
        roughness: 0.3,
        metalness: 0.16,
        emissive: 0x07261a,
        emissiveIntensity: 0.22,
      });
      const mesh = new THREE.Mesh(this.bodySegmentGeo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.snakeGroup.add(mesh);
      this.segmentMeshes.push(mesh);
      this.segmentMaterials.push(mat);
    }

    for (let i = 0; i < this.segmentMeshes.length; i += 1) {
      this.segmentMeshes[i].visible = i < neededBody;
    }

    // Joint spheres smooth out 90-degree corners mid-interpolation
    while (this.jointMeshes.length < neededBody) {
      const joint = new THREE.Mesh(this.jointGeo, this.jointMat);
      joint.castShadow = true;
      joint.receiveShadow = true;
      joint.visible = false;
      this.snakeGroup.add(joint);
      this.jointMeshes.push(joint);
    }
    for (let i = neededBody; i < this.jointMeshes.length; i += 1) {
      this.jointMeshes[i].visible = false;
    }

    this._applyBodyGradient();
  }

  _applyBodyGradient() {
    const count = this.segmentMaterials.length;
    const headColor = new THREE.Color(0x2dc886);
    const tailColor = new THREE.Color(0x136e50);
    const temp = new THREE.Color();

    for (let i = 0; i < count; i += 1) {
      const frac = count <= 1 ? 0 : Math.min(1, i / Math.max(1, this.segments.length - 2));
      temp.copy(headColor).lerp(tailColor, frac);
      this.segmentMaterials[i].color.copy(temp);
    }
  }

  _spawnBurst(worldX, worldY, worldZ, colorHex, count = 12, speed = 4.6) {
    if (this.prefersReducedMotion) return;

    if (!this.particleMaterials) {
      this.particleMaterials = new Map();
    }
    let mat = this.particleMaterials.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.25,
        metalness: 0.2,
        emissive: colorHex,
        emissiveIntensity: 0.45,
      });
      this.particleMaterials.set(colorHex, mat);
    }

    for (let i = 0; i < count; i += 1) {
      const mesh = new THREE.Mesh(this.particleGeometry, mat);
      mesh.position.set(worldX, worldY, worldZ);
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const spd = speed * (0.55 + Math.random() * 0.65);
      const vy = 2.0 + Math.random() * 2.8;
      this.particleGroup.add(mesh);

      this.particles.push({
        mesh,
        mat,
        vx: Math.cos(angle) * spd,
        vy,
        vz: Math.sin(angle) * spd,
        rx: (Math.random() - 0.5) * 8,
        ry: (Math.random() - 0.5) * 8,
        life: 0.52 + Math.random() * 0.22,
        age: 0,
      });
    }
  }

  _updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.particleGroup.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }

      p.vy -= 11.5 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.08, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += p.rx * dt;
      p.mesh.rotation.y += p.ry * dt;

      const s = 1 - p.age / p.life;
      p.mesh.scale.setScalar(Math.max(0.01, s));
    }
  }

  _clearParticles() {
    for (const p of this.particles) {
      this.particleGroup.remove(p.mesh);
    }
    this.particles.length = 0;
  }

  _addScore(points) {
    this.score += points;
    if (this.score > this.highScore) {
      this.highScore = this.score;
      this.isNewBest = true;
      writeStorage(HIGH_SCORE_KEY, String(this.highScore));
    }

    const nextLevel = Math.min(MAX_LEVEL, 1 + Math.floor(this.score / POINTS_PER_LEVEL));
    if (nextLevel > this.level) {
      this.level = nextLevel;
      this.tickInterval = this._getTickIntervalForLevel(this.level);
      this.audio.playLevelUp();
      this._showToast(`Level ${this.level}`, 'level');
    }

    this._updateHUD();
  }

  _triggerGameOver(reason) {
    this.audio.playCrash();
    this.shakeTimer = 0.34;
    this.shakeIntensity = 0.32;

    const head = this.segments[0];
    this._spawnBurst(gridToWorldX(head.x), 0.55, gridToWorldZ(head.z), 0xf25f54, 18, 5.4);

    this.ui.crashReason.textContent = reason;
    this.ui.finalScore.textContent = String(this.score);
    this.ui.finalBest.textContent = String(this.highScore);
    this.ui.finalLength.textContent = String(this.segments.length);
    this.ui.finalLevel.textContent = String(this.level);
    this.ui.newBestFlag.classList.toggle('is-hidden', !this.isNewBest);

    this._setState('gameover');
  }

  _stepSimulation() {
    const queuedDir = this.controls.consumeNextDirection();
    if (queuedDir) {
      this.direction = queuedDir;
    }

    const head = this.segments[0];
    const nextX = head.x + this.direction.x;
    const nextZ = head.z + this.direction.z;

    // Wall collision
    if (nextX < 0 || nextX >= GRID_SIZE || nextZ < 0 || nextZ >= GRID_SIZE) {
      this._triggerGameOver('You hit the border wall.');
      return;
    }

    const eatingFood = nextX === this.food.x && nextZ === this.food.z;
    const eatingBonus = Boolean(this.bonusFood && nextX === this.bonusFood.x && nextZ === this.bonusFood.z);
    const growing = eatingFood || eatingBonus;

    // Self collision (moving into the vacating tail tip on a non-growth tick is valid)
    const checkLength = growing ? this.segments.length : this.segments.length - 1;
    for (let i = 0; i < checkLength; i += 1) {
      const seg = this.segments[i];
      if (seg.x === nextX && seg.z === nextZ) {
        this._triggerGameOver('You ran into your own tail.');
        return;
      }
    }

    // Advance segments preserving previous coordinates for smooth interpolation
    const oldTail = this.segments[this.segments.length - 1];
    const tailSnapshot = { x: oldTail.x, z: oldTail.z };

    for (let i = this.segments.length - 1; i > 0; i -= 1) {
      const curr = this.segments[i];
      const ahead = this.segments[i - 1];
      curr.prevX = curr.x;
      curr.prevZ = curr.z;
      curr.x = ahead.x;
      curr.z = ahead.z;
    }

    head.prevX = head.x;
    head.prevZ = head.z;
    head.x = nextX;
    head.z = nextZ;

    if (growing) {
      this.segments.push({
        x: tailSnapshot.x,
        z: tailSnapshot.z,
        prevX: tailSnapshot.x,
        prevZ: tailSnapshot.z,
      });
      this._syncSnakeMeshesCount();
      this.eatPulse = 1.0;
    }

    if (eatingFood) {
      this.applesEaten += 1;
      const worldX = gridToWorldX(this.food.x);
      const worldZ = gridToWorldZ(this.food.z);
      this._spawnBurst(worldX, 0.56, worldZ, 0xf25f54, 12, 4.2);
      this.audio.playEat(this.applesEaten);
      this._addScore(POINTS_STANDARD);
      this._spawnFood();

      if (this.applesEaten % BONUS_EVERY_N_APPLES === 0) {
        this._spawnBonusFood();
      }
    }

    if (eatingBonus && this.bonusFood) {
      const worldX = gridToWorldX(this.bonusFood.x);
      const worldZ = gridToWorldZ(this.bonusFood.z);
      this._spawnBurst(worldX, 0.65, worldZ, 0xffcf54, 18, 5.2);
      this.bonusFood = null;
      this.bonusGroup.visible = false;
      this.audio.playBonus();
      this._showToast(`+${POINTS_BONUS} Bonus`, 'gold');
      this._addScore(POINTS_BONUS);
    }
  }

  _updateSnakeVisuals(alpha, timeSec) {
    const segCount = this.segments.length;
    if (segCount === 0) return;

    const head = this.segments[0];
    const hx = THREE.MathUtils.lerp(head.prevX, head.x, alpha);
    const hz = THREE.MathUtils.lerp(head.prevZ, head.z, alpha);

    // Smooth yaw pivot toward movement direction
    const targetYaw = directionToYaw(this.direction);
    this.headYaw = lerpAngle(this.headYaw, targetYaw, this.state === 'playing' ? 0.34 : 0.16);

    const breathe = this.state === 'menu' ? Math.sin(timeSec * 2.4) * 0.025 : 0;
    const headBoost = this.eatPulse > 0 ? Math.sin(this.eatPulse * Math.PI) * 0.1 : 0;
    this.headGroup.position.set(gridToWorldX(hx), breathe, gridToWorldZ(hz));
    this.headGroup.rotation.y = this.headYaw;
    this.headGroup.scale.setScalar(1 + headBoost);

    // Subtle tongue flick when near food during gameplay
    const distToFood = Math.hypot(head.x - this.food.x, head.z - this.food.z);
    if (this.state === 'playing' && distToFood <= 3.2) {
      const flick = Math.max(0, Math.sin(timeSec * 14)) > 0.72 ? 1.0 : 0.01;
      this.tongueMesh.scale.x = flick;
    } else {
      this.tongueMesh.scale.x = 0.01;
    }

    // Body segments + corner joint spheres
    for (let i = 1; i < segCount; i += 1) {
      const seg = this.segments[i];
      const mesh = this.segmentMeshes[i - 1];
      const joint = this.jointMeshes[i - 1];

      const sx = THREE.MathUtils.lerp(seg.prevX, seg.x, alpha);
      const sz = THREE.MathUtils.lerp(seg.prevZ, seg.z, alpha);

      const taper = 1 - Math.min(0.2, (i / Math.max(6, segCount)) * 0.22);
      const ripple = this.eatPulse > 0
        ? Math.max(0, Math.sin((this.eatPulse * 1.4 - i * 0.12) * Math.PI)) * 0.09
        : 0;

      mesh.position.set(gridToWorldX(sx), 0.31 + breathe * 0.6, gridToWorldZ(sz));
      mesh.scale.set(taper + ripple, 1 + ripple * 0.5, taper + ripple);

      // Place a smooth joint sphere on the vertex when adjacent segments turn a corner
      const ahead = this.segments[i - 1];
      const ax = THREE.MathUtils.lerp(ahead.prevX, ahead.x, alpha);
      const az = THREE.MathUtils.lerp(ahead.prevZ, ahead.z, alpha);
      const isCorner = Math.abs(ax - sx) > 0.04 && Math.abs(az - sz) > 0.04;

      if (isCorner) {
        joint.visible = true;
        joint.position.set(gridToWorldX(ahead.prevX), 0.3, gridToWorldZ(ahead.prevZ));
        joint.scale.setScalar(taper * 1.12);
      } else {
        joint.visible = false;
      }
    }
  }

  _updateFoodVisuals(timeSec) {
    const bob = Math.sin(timeSec * 3.1) * 0.085;
    this.foodVisual.position.y = 0.56 + bob;
    this.foodVisual.rotation.y = timeSec * 1.5;

    const ringScale = 0.94 + Math.sin(timeSec * 3.8) * 0.07;
    this.foodRing.scale.setScalar(ringScale);
    this.foodLight.intensity = 3.8 + Math.sin(timeSec * 4.2) * 0.7;

    if (this.bonusFood) {
      const bBob = Math.sin(timeSec * 4.2) * 0.1;
      this.bonusVisual.position.y = 0.64 + bBob;
      this.bonusVisual.rotation.y = -timeSec * 2.1;
      this.bonusHalo.rotation.z = timeSec * 2.8;
      this.bonusLight.intensity = 5.4 + Math.sin(timeSec * 6.0) * 1.1;

      const progress = Math.max(0, this.bonusFood.remaining / this.bonusFood.duration);
      this.bonusCountdownMat.uniforms.uProgress.value = progress;

      // Subtle pulse warning in the final 2.5 seconds
      if (this.bonusFood.remaining < 2.5) {
        const blink = 0.85 + Math.sin(timeSec * 16) * 0.15;
        this.bonusVisual.scale.setScalar(blink);
      } else {
        this.bonusVisual.scale.setScalar(1);
      }
    }
  }

  /**
   * Computes exact distance and vertical look-target shift using bounding-box
   * projection so the entire 20x20 board + raised walls always fit cleanly inside
   * both landscape desktop and portrait mobile viewports (accounting for HUD & D-pad).
   */
  _updateCameraFraming() {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const aspect = width / height;

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = aspect;
    this.camera.fov = CAMERA_FOV;
    this.camera.updateProjectionMatrix();

    const hudPx = Math.min(82, Math.max(64, (this.hudEl?.offsetHeight || 66) + 12));
    const showDpadSpace = this.dpadVisible && (this.state === 'playing' || this.state === 'paused');
    const dpadPx = showDpadSpace ? Math.min(220, height * 0.28) : 52;

    const topNdcMax = 1 - (hudPx / height) * 2 - 0.04;
    const bottomNdcMin = -1 + (dpadPx / height) * 2 + 0.04;
    const xMargin = width < 520 ? 0.94 : 0.9;

    const targetCenterY = (topNdcMax + bottomNdcMin) * 0.5;
    const yHalfAllowed = Math.max(0.28, (topNdcMax - bottomNdcMin) * 0.5);

    const corners = [
      new THREE.Vector3(-OUTER_HALF, -0.1, -OUTER_HALF),
      new THREE.Vector3(OUTER_HALF, -0.1, -OUTER_HALF),
      new THREE.Vector3(-OUTER_HALF, -0.1, OUTER_HALF),
      new THREE.Vector3(OUTER_HALF, -0.1, OUTER_HALF),
      new THREE.Vector3(-OUTER_HALF, WALL_HEIGHT + 0.35, -OUTER_HALF),
      new THREE.Vector3(OUTER_HALF, WALL_HEIGHT + 0.35, -OUTER_HALF),
      new THREE.Vector3(-OUTER_HALF, WALL_HEIGHT + 0.35, OUTER_HALF),
      new THREE.Vector3(OUTER_HALF, WALL_HEIGHT + 0.35, OUTER_HALF),
    ];

    const sinP = Math.sin(CAMERA_PITCH_RAD);
    const cosP = Math.cos(CAMERA_PITCH_RAD);
    const projected = new THREE.Vector3();

    const fitsAtDistance = (dist, targetZ) => {
      this.camera.position.set(0, dist * sinP, targetZ + dist * cosP);
      this.camera.lookAt(0, 0, targetZ);
      this.camera.updateMatrixWorld(true);

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const c of corners) {
        projected.copy(c).project(this.camera);
        if (projected.x < minX) minX = projected.x;
        if (projected.x > maxX) maxX = projected.x;
        if (projected.y < minY) minY = projected.y;
        if (projected.y > maxY) maxY = projected.y;
      }

      const fitsX = minX >= -xMargin && maxX <= xMargin;
      const fitsY = (maxY - minY) * 0.5 <= yHalfAllowed && minY >= bottomNdcMin && maxY <= topNdcMax;
      return { fits: fitsX && fitsY, minY, maxY };
    };

    // Binary search for tightest distance that cleanly frames all 8 corners
    let targetZ = 0;
    let lo = 16;
    let hi = 78;

    for (let iter = 0; iter < 16; iter += 1) {
      const mid = (lo + hi) * 0.5;
      // Positive targetZ shifts the look-at point down-screen, lifting the board center up into the HUD..D-pad zone.
      const approxViewH = 2 * mid * Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV * 0.5));
      const worldShift = (targetCenterY * 0.5 * approxViewH) / Math.max(0.45, sinP);
      targetZ = THREE.MathUtils.clamp(worldShift, -6.5, 6.5);

      if (fitsAtDistance(mid, targetZ).fits) {
        hi = mid;
      } else {
        lo = mid;
      }
    }

    const finalDist = hi * 1.03;
    const finalViewH = 2 * finalDist * Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV * 0.5));
    const finalShift = (targetCenterY * 0.5 * finalViewH) / Math.max(0.45, sinP);
    targetZ = THREE.MathUtils.clamp(finalShift, -6.5, 6.5);

    this.cameraTarget.set(0, 0, targetZ);
    this.cameraBasePos.set(0, finalDist * sinP, targetZ + finalDist * cosP);
    this.camera.position.copy(this.cameraBasePos);
    this.camera.lookAt(this.cameraTarget);
  }

  _updateCameraAnimation(dt, timeSec) {
    let offsetX = 0;
    let offsetY = 0;
    let offsetZ = 0;

    if (this.state === 'menu' && !this.prefersReducedMotion) {
      offsetX = Math.sin(timeSec * 0.35) * 2.1;
      offsetY = Math.cos(timeSec * 0.25) * 0.45;
      offsetZ = Math.sin(timeSec * 0.2) * 0.6;
    }

    if (this.shakeTimer > 0 && !this.prefersReducedMotion) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const decay = this.shakeTimer / 0.34;
      const amp = this.shakeIntensity * decay;
      offsetX += (Math.random() - 0.5) * 2 * amp;
      offsetY += (Math.random() - 0.5) * 2 * amp;
    }

    this.camera.position.set(
      this.cameraBasePos.x + offsetX,
      this.cameraBasePos.y + offsetY,
      this.cameraBasePos.z + offsetZ,
    );
    this.camera.lookAt(this.cameraTarget);
  }

  _loop(nowMs) {
    this.rafId = window.requestAnimationFrame(this._loop.bind(this));

    const dt = Math.min(0.05, Math.max(0, (nowMs - this.lastFrameTime) / 1000));
    this.lastFrameTime = nowMs;
    this.elapsedTime += dt;

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.ui.toast.classList.remove('is-visible');
      }
    }

    if (this.eatPulse > 0) {
      this.eatPulse = Math.max(0, this.eatPulse - dt * 3.4);
    }

    if (this.state === 'playing') {
      if (this.bonusFood) {
        this.bonusFood.remaining -= dt;
        if (this.bonusFood.remaining <= 0) {
          this.bonusFood = null;
          this.bonusGroup.visible = false;
        }
      }

      this.accumulator += dt;
      while (this.accumulator >= this.tickInterval && this.state === 'playing') {
        this.accumulator -= this.tickInterval;
        this._stepSimulation();
      }
    }

    const alpha = this.state === 'playing'
      ? Math.min(1, this.accumulator / this.tickInterval)
      : 1;

    this._updateSnakeVisuals(alpha, this.elapsedTime);
    this._updateFoodVisuals(this.elapsedTime);
    this._updateParticles(dt);
    this._updateCameraAnimation(dt, this.elapsedTime);

    this.renderer.render(this.scene, this.camera);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new SnakeGame();
});
