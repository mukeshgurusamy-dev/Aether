import * as THREE from 'three';
import * as maplibregl from 'maplibre-gl';
import { runtime } from '../../store/useNowcastStore.js';

/**
 * Exact 3D Cel-Shaded Teen Character rendered directly inside MapLibre's 3D WebGL scene
 * via CustomLayerInterface (renderingMode: '3d').
 * - Matches the teen turnaround (sage-green bomber, mustard hoodie, neck headphones,
 *   charcoal cargo joggers, mustard/white sneakers, tousled swoop hair)
 * - Crisp dark charcoal outlines via BackSide inverted-hull shell
 * - Articulated 60 FPS Idle / Run / Jump animations + 360° smooth heading rotation
 * - Auto-equips weather gear: Umbrella (Rain/Storm), Beanie & Scarf (Snow),
 *   Sunglasses (Sunny), Glowing Lantern (Fog/Night)
 */

const OUTLINE_COLOR = 0x242229;

function makeToonMat(colorHex) {
  return new THREE.MeshToonMaterial({ color: colorHex });
}

function addWithOutline(parent, geometry, material, outlineThickness = 0.018) {
  const mesh = new THREE.Mesh(geometry, material);
  parent.add(mesh);

  const outlineMat = new THREE.MeshBasicMaterial({
    color: OUTLINE_COLOR,
    side: THREE.BackSide,
  });
  const outline = new THREE.Mesh(geometry, outlineMat);
  outline.scale.setScalar(1 + outlineThickness);
  parent.add(outline);
  return mesh;
}

function buildTeenCharacterRig() {
  const root = new THREE.Group();

  // Materials matching the exact turnaround palette
  const skinMat = makeToonMat(0xf7b999);
  const hairMat = makeToonMat(0x5c3c2e);
  const sageMat = makeToonMat(0x739173);
  const mustardMat = makeToonMat(0xebb547);
  const darkCharcoalMat = makeToonMat(0x282a31);
  const headphoneMat = makeToonMat(0x3a3e48);
  const whiteMat = makeToonMat(0xf5f6f8);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1d1b22 });

  // Ground contact shadow (stays at z=0 while character jumps)
  const shadowGeo = new THREE.CircleGeometry(0.42, 24);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x050811,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  root.add(shadow);

  // Body pivot (lifts on jump & bounces on stride)
  const body = new THREE.Group();
  root.add(body);

  // --- TORSO (Mustard hoodie + Open Sage-Green Bomber Jacket) ---
  const torso = new THREE.Group();
  torso.position.y = 1.02;
  body.add(torso);

  // Inner mustard hoodie torso
  addWithOutline(torso, new THREE.CylinderGeometry(0.18, 0.19, 0.5, 14), mustardMat, 0.04);

  // Bomber jacket left & right front panels + back panel (open front revealing mustard hoodie)
  const backPanel = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.215, 0.46, 14, 1, false, Math.PI * 0.22, Math.PI * 1.56), sageMat);
  backPanel.position.y = 0.01;
  torso.add(backPanel);
  const backOutline = new THREE.Mesh(
    new THREE.CylinderGeometry(0.215, 0.225, 0.47, 14, 1, false, Math.PI * 0.22, Math.PI * 1.56),
    new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide })
  );
  backOutline.position.y = 0.01;
  torso.add(backOutline);

  // Hoodie drawstrings on chest
  for (const sx of [-0.045, 0.045]) {
    const stringMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.18, 6), mustardMat);
    stringMesh.position.set(sx, 0.12, 0.19);
    torso.add(stringMesh);
  }

  // Bunched mustard hood behind neck
  const hoodBack = addWithOutline(torso, new THREE.TorusGeometry(0.15, 0.055, 8, 14, Math.PI * 1.25), mustardMat, 0.08);
  hoodBack.rotation.x = Math.PI * 0.52;
  hoodBack.rotation.z = -Math.PI * 0.12;
  hoodBack.position.set(0, 0.26, -0.05);

  // Sleek dark charcoal headphones resting around neck
  const hpGroup = new THREE.Group();
  hpGroup.position.set(0, 0.28, 0.02);
  torso.add(hpGroup);
  const hpBand = addWithOutline(hpGroup, new THREE.TorusGeometry(0.14, 0.022, 8, 16, Math.PI * 1.3), headphoneMat, 0.12);
  hpBand.rotation.x = Math.PI * 0.55;
  hpBand.rotation.z = -Math.PI * 0.15;
  for (const sx of [-0.135, 0.135]) {
    const cup = addWithOutline(hpGroup, new THREE.CylinderGeometry(0.052, 0.052, 0.04, 12), headphoneMat, 0.1);
    cup.rotation.z = Math.PI / 2;
    cup.position.set(sx, -0.02, 0.09);
  }

  // --- HEAD & FACE ---
  const head = new THREE.Group();
  head.position.set(0, 0.44, 0);
  torso.add(head);

  // Neck
  addWithOutline(head, new THREE.CylinderGeometry(0.068, 0.075, 0.12, 10), skinMat, 0.08).position.y = -0.14;
  // Head sphere/capsule
  addWithOutline(head, new THREE.SphereGeometry(0.21, 18, 16), skinMat, 0.045);

  // Ears
  for (const sx of [-0.205, 0.205]) {
    const ear = addWithOutline(head, new THREE.SphereGeometry(0.042, 10, 10), skinMat, 0.12);
    ear.position.set(sx, -0.01, 0);
  }

  // Dot eyes, eyebrows & smile on +Z front face
  for (const sx of [-0.065, 0.065]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), eyeMat);
    eye.position.set(sx, 0.015, 0.195);
    head.add(eye);

    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.018, 0.02), hairMat);
    brow.position.set(sx, 0.062, 0.195);
    head.add(brow);
  }
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.01, 6, 10, Math.PI), whiteMat);
  smile.rotation.z = Math.PI;
  smile.position.set(0, -0.055, 0.196);
  head.add(smile);

  // Tousled brown hair cap + swoop tufts
  const hairCap = addWithOutline(head, new THREE.SphereGeometry(0.222, 16, 14, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat, 0.045);
  hairCap.position.set(0, 0.025, -0.01);
  hairCap.rotation.x = -0.16;

  // Back hair undercut panel
  const hairBack = addWithOutline(head, new THREE.CylinderGeometry(0.212, 0.19, 0.14, 14, 1, false, Math.PI * 0.55, Math.PI * 0.9), hairMat, 0.05);
  hairBack.position.set(0, -0.03, -0.01);

  // Swoop front hair tufts
  for (const [x, y, z, r, rx, rz] of [
    [-0.06, 0.21, 0.12, 0.085, 0.3, 0.35],
    [0.05, 0.22, 0.1, 0.08, 0.25, -0.25],
    [0.12, 0.18, 0.04, 0.07, 0.15, -0.45],
  ]) {
    const tuft = addWithOutline(head, new THREE.ConeGeometry(r, 0.16, 8), hairMat, 0.08);
    tuft.position.set(x, y, z);
    tuft.rotation.set(rx, 0, rz);
  }

  // --- WEATHER GEAR GROUPS (Toggled live by weather profile!) ---
  // 1. Rain Umbrella (attached to right arm)
  const umbrellaGroup = new THREE.Group();
  const shaft = addWithOutline(umbrellaGroup, new THREE.CylinderGeometry(0.014, 0.014, 0.72, 8), headphoneMat, 0.25);
  shaft.position.y = 0.36;
  const canopyMat = new THREE.MeshToonMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.88, side: THREE.DoubleSide });
  const canopy = addWithOutline(umbrellaGroup, new THREE.ConeGeometry(0.56, 0.22, 16, 1, true), canopyMat, 0.03);
  canopy.position.y = 0.72;
  umbrellaGroup.visible = false;

  // 2. Winter Beanie + Scarf (Snow)
  const beanie = new THREE.Group();
  const beanieDome = addWithOutline(beanie, new THREE.SphereGeometry(0.226, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), mustardMat, 0.05);
  beanieDome.position.y = 0.04;
  const beanieCuff = addWithOutline(beanie, new THREE.TorusGeometry(0.215, 0.04, 8, 18), mustardMat, 0.07);
  beanieCuff.rotation.x = Math.PI / 2;
  beanieCuff.position.y = 0.05;
  const pom = addWithOutline(beanie, new THREE.SphereGeometry(0.055, 10, 10), whiteMat, 0.1);
  pom.position.y = 0.29;
  beanie.visible = false;
  head.add(beanie);

  const scarf = new THREE.Group();
  const scarfRing = addWithOutline(scarf, new THREE.TorusGeometry(0.16, 0.045, 8, 16), darkCharcoalMat, 0.08);
  scarfRing.rotation.x = Math.PI / 2;
  scarfRing.position.y = 0.24;
  const scarfTail = addWithOutline(scarf, new THREE.BoxGeometry(0.09, 0.03, 0.36), darkCharcoalMat, 0.08);
  scarfTail.position.set(0.06, 0.22, -0.25);
  scarfTail.rotation.x = 0.25;
  scarf.visible = false;
  torso.add(scarf);

  // 3. Cool Sunglasses (Sunny)
  const sunglasses = new THREE.Group();
  const lensMat = new THREE.MeshBasicMaterial({ color: 0x11131a });
  for (const sx of [-0.068, 0.068]) {
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.052, 0.025), lensMat);
    lens.position.set(sx, 0.018, 0.205);
    sunglasses.add(lens);
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.014, 0.02), lensMat);
  bridge.position.set(0, 0.024, 0.206);
  sunglasses.add(bridge);
  sunglasses.visible = false;
  head.add(sunglasses);

  // 4. Glowing Amber Lantern (Fog / Night)
  const lantern = new THREE.Group();
  const lGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.065, 0.16, 10),
    new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
  );
  lGlass.position.y = -0.09;
  lantern.add(lGlass);
  const lCap = addWithOutline(lantern, new THREE.ConeGeometry(0.09, 0.05, 10), darkCharcoalMat, 0.1);
  lCap.position.y = 0.01;
  lantern.visible = false;

  // --- ARMS (Sage-Green Bomber Sleeves + Skin Hands) ---
  function makeArm(side) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.25, 0.19, 0);
    const sleeve = addWithOutline(arm, new THREE.CapsuleGeometry(0.065, 0.3, 6, 10), sageMat, 0.08);
    sleeve.position.y = -0.17;
    const hand = addWithOutline(arm, new THREE.SphereGeometry(0.055, 10, 10), skinMat, 0.1);
    hand.position.y = -0.37;
    torso.add(arm);
    return arm;
  }
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  umbrellaGroup.position.set(0, -0.36, 0.04);
  rightArm.add(umbrellaGroup);
  lantern.position.set(0, -0.38, 0.08);
  leftArm.add(lantern);

  // --- LEGS (Charcoal Cargo Joggers + Mustard-and-White High-Top Sneakers) ---
  function makeLeg(side) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.105, 0.76, 0);
    const pants = addWithOutline(leg, new THREE.CapsuleGeometry(0.078, 0.36, 6, 10), darkCharcoalMat, 0.07);
    pants.position.y = -0.22;

    // Cargo pocket
    const pocket = addWithOutline(leg, new THREE.BoxGeometry(0.04, 0.12, 0.1), darkCharcoalMat, 0.08);
    pocket.position.set(side * 0.075, -0.22, 0);

    // High-top sneaker
    const shoe = new THREE.Group();
    shoe.position.set(0, -0.5, 0.045);
    addWithOutline(shoe, new THREE.BoxGeometry(0.13, 0.11, 0.24), mustardMat, 0.07);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.138, 0.036, 0.255), whiteMat);
    sole.position.y = -0.055;
    shoe.add(sole);
    const toe = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.06, 0.08), whiteMat);
    toe.position.set(0, -0.025, 0.095);
    shoe.add(toe);

    leg.add(shoe);
    body.add(leg);
    return leg;
  }
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return {
    root,
    body,
    torso,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    shadow,
    gear: { umbrellaGroup, beanie, scarf, sunglasses, lantern, scarfTail },
  };
}

export function createTeen3DLayer(getProfile) {
  let renderer = null;
  let scene = null;
  let camera = null;
  let rig = null;
  let smoothedHeadingRad = 0;
  let runPhase = 0;
  let lastTime = performance.now();

  return {
    id: 'teen-character-3d',
    type: 'custom',
    renderingMode: '3d',

    onAdd(map, gl) {
      scene = new THREE.Scene();
      camera = new THREE.Camera();

      // Cel-shaded directional sun + soft sky hemisphere lighting
      const hemi = new THREE.HemisphereLight(0xeef6ff, 0x3b485e, 1.15);
      scene.add(hemi);
      const dir = new THREE.DirectionalLight(0xffffff, 1.35);
      dir.position.set(4, 10, 6);
      scene.add(dir);

      rig = buildTeenCharacterRig();
      scene.add(rig.root);

      renderer = new THREE.WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl,
        antialias: true,
      });
      renderer.autoClear = false;
    },

    render(gl, options) {
      if (!renderer || !scene || !camera || !rig) return;
      if (runtime.cameraMode !== 'beat5_game' && runtime.cameraMode !== 'swoop_to_street') return;

      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      // Update weather gear visibility
      const prof = getProfile?.();
      if (prof) {
        rig.gear.umbrellaGroup.visible = Boolean(prof.isRain || prof.isStorm);
        rig.gear.beanie.visible = Boolean(prof.isSnow);
        rig.gear.scarf.visible = Boolean(prof.isSnow);
        rig.gear.sunglasses.visible = Boolean(!prof.isNight && !prof.isRain && !prof.isStorm && !prof.isSnow && !prof.isFog);
        rig.gear.lantern.visible = Boolean(prof.isNight || prof.isFog);
      }

      // Smoothly rotate 3D character toward actual movement heading
      const targetRad = ((runtime.playerHeadingDeg ?? runtime.playerBearing ?? 0) * Math.PI) / 180;
      const diff = Math.atan2(Math.sin(targetRad - smoothedHeadingRad), Math.cos(targetRad - smoothedHeadingRad));
      smoothedHeadingRad += diff * Math.min(1, dt * 12);

      // Articulated 60 FPS Idle / Run / Jump animation
      const speed = runtime.playerSpeed || 0;
      const alt = runtime.playerAlt || 0;
      const isAirborne = alt > 0.08;

      if (isAirborne) {
        rig.leftLeg.rotation.x = 0.55;
        rig.rightLeg.rotation.x = -0.45;
        rig.leftArm.rotation.x = -0.9;
        rig.rightArm.rotation.x = rig.gear.umbrellaGroup.visible ? -1.3 : -0.7;
        rig.torso.rotation.x = 0.16;
        rig.body.position.y = 0;
      } else if (speed > 0.45) {
        const strideFreq = 6.5 + speed * 1.1;
        runPhase += dt * strideFreq;
        const swing = Math.sin(runPhase) * Math.min(0.88, 0.35 + speed * 0.08);
        rig.leftLeg.rotation.x = swing;
        rig.rightLeg.rotation.x = -swing;
        rig.leftArm.rotation.x = rig.gear.lantern.visible ? -0.75 + swing * 0.15 : -swing * 0.85;
        rig.rightArm.rotation.x = rig.gear.umbrellaGroup.visible ? -1.38 + swing * 0.1 : swing * 0.85;
        rig.body.position.y = Math.abs(Math.cos(runPhase)) * 0.1;
        rig.torso.rotation.x = Math.min(0.24, speed * 0.025);
        rig.head.rotation.y = Math.sin(runPhase * 0.5) * 0.05;
        if (rig.gear.scarf.visible) {
          rig.gear.scarfTail.rotation.x = 0.25 + Math.sin(runPhase * 1.5) * 0.18;
        }
      } else {
        // Relaxed Idle breathing
        const idleT = now * 0.0025;
        rig.leftLeg.rotation.x *= 0.85;
        rig.rightLeg.rotation.x *= 0.85;
        rig.leftArm.rotation.x = rig.gear.lantern.visible ? -0.75 : Math.sin(idleT) * 0.04;
        rig.rightArm.rotation.x = rig.gear.umbrellaGroup.visible ? -1.42 : -Math.sin(idleT) * 0.04;
        rig.body.position.y = Math.sin(idleT * 1.4) * 0.025;
        rig.torso.rotation.x *= 0.85;
      }

      // Shadow stays anchored on ground (y=0) and shrinks gently with altitude
      const sScale = 1 / (1 + 0.35 * alt);
      rig.shadow.scale.setScalar(sScale);
      rig.shadow.material.opacity = 0.42 / (1 + 0.5 * alt);
      rig.body.position.y += alt;

      // MapLibre MercatorCoordinate matrix: place teen at exact [playerLng, playerLat]
      const merc = maplibregl.MercatorCoordinate.fromLngLat([runtime.playerLng, runtime.playerLat], 0);
      const scale = merc.meterInMercatorCoordinateUnits() * 1.45; // 1.45x crisp street-runner scale (~2.4m visual height)

      // MapLibre Mercator space: +X = East, +Y = South, +Z = Up
      // Three.js default character: +Y = Up, +Z = Forward (+South when yaw=0)
      // Rotate +90° around X so Three.js +Y points to MapLibre +Z (Up), then rotate Z by -heading so 0° = North (-Y)
      const rotX = new THREE.Matrix4().makeRotationX(Math.PI / 2);
      const rotYaw = new THREE.Matrix4().makeRotationZ(-smoothedHeadingRad + Math.PI);
      const modelMat = new THREE.Matrix4()
        .makeTranslation(merc.x, merc.y, merc.z)
        .scale(new THREE.Vector3(scale, -scale, scale))
        .multiply(rotYaw)
        .multiply(rotX);

      const mainMatrix = options?.defaultProjectionData?.mainMatrix;
      if (!mainMatrix) return;

      const projMat = new THREE.Matrix4().fromArray(mainMatrix);
      camera.projectionMatrix = projMat.multiply(modelMat);

      renderer.resetState();
      renderer.render(scene, camera);
      map.triggerRepaint();
    },

    onRemove() {
      renderer?.dispose();
      renderer = null;
      scene = null;
      camera = null;
      rig = null;
    },
  };
}
