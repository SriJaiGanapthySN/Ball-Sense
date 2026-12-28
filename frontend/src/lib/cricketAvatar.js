import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { clone as cloneRig } from "three/addons/utils/SkeletonUtils.js";

// High-detail bodies: curved parts get segments by size, so close-up cameras see smooth silhouettes while the
// millimetre details (eye glints, laces) stay cheap. Everything is merged per surface, so detail costs triangles, not draws.
const LIMB_SEGMENTS = 32;
const OVAL_DETAIL = [[0.05, 32, 22], [0.02, 20, 14], [0, 12, 8]];

function loft(rings, segments = 32) {
  const positions = [];
  const coordinates = [];
  const indices = [];
  rings.forEach(([height, width, depth, offset = 0], row) => {
    for (let column = 0; column <= segments; column++) {
      const angle = column / segments * Math.PI * 2;
      positions.push(Math.sin(angle) * width, height, -Math.cos(angle) * depth + offset);
      coordinates.push(column / segments, row / (rings.length - 1));
      if (row < rings.length - 1 && column < segments) {
        const vertex = row * (segments + 1) + column;
        indices.push(vertex, vertex + 1, vertex + segments + 1, vertex + 1, vertex + segments + 2, vertex + segments + 1);
      }
    }
  });
  for (const row of [0, rings.length - 1]) {
    const centre = positions.length / 3;
    positions.push(0, rings[row][0], rings[row][3] || 0);
    coordinates.push(0.5, row ? 1 : 0);
    for (let column = 0; column < segments; column++) {
      const vertex = row * (segments + 1) + column;
      indices.push(...(row ? [centre, vertex, vertex + 1] : [centre, vertex + 1, vertex]));
    }
  }
  if (rings[0][0] < rings[rings.length - 1][0]) {
    for (let index = 0; index < indices.length; index += 3) [indices[index + 1], indices[index + 2]] = [indices[index + 2], indices[index + 1]];
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(coordinates, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// The upper glove is the pivot. Shape the face, edges and spine from the same cross-sections.
export function createBatGeometry() {
  const blade = new THREE.BoxGeometry(2, 1, 2, 20, 44, 4);
  const { position, normal, uv } = blade.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const t = 0.5 - position.getY(i);
    const z = position.getZ(i);
    const shoulder = THREE.MathUtils.smoothstep(t, 0.02, 0.11);
    const toe = THREE.MathUtils.smoothstep(t, 0.92, 1);
    const swell = Math.sin(Math.PI * t);
    const width = 0.024 + shoulder * (0.056 + 0.005 * swell) - 0.009 * toe ** 2;
    const edge = 0.019 + 0.004 * swell - 0.007 * x ** 8 - 0.004 * toe;
    const spine = shoulder * (0.013 + 0.031 * swell) * (1 - toe) * (1 - Math.abs(x)) ** 1.4;
    const bow = 0.009 * t ** 2 - 0.012 * swell;
    const across = x * width;
    position.setXYZ(i,
      across + 0.004 * x ** 7 * (1 - z ** 2),
      -0.26 - 0.816 * t + toe * (0.005 * x ** 2 + 0.014 * x ** 8),
      bow + z * edge + (z + 1) * 0.5 * spine);
    // Separate face and back panels, with the grain running straight through the shoulders.
    const u = normal.getZ(i) > 0 ? 0.75 + across / 0.34 : 0.25 - across / 0.34;
    uv.setXY(i, u, 1 - t);
  }
  blade.computeVertexNormals();

  const grip = loft([
    [-0.274, 0.027, 0.027], [-0.269, 0.03, 0.03], [-0.252, 0.03, 0.03],
    [-0.245, 0.026, 0.026], [0.09, 0.025, 0.025], [0.105, 0.032, 0.032],
    [0.123, 0.032, 0.032], [0.13, 0.028, 0.028],
  ]);
  for (let i = 0; i < grip.attributes.uv.count; i++) {
    grip.attributes.uv.setY(i, (grip.attributes.position.getY(i) + 0.274) / 0.404);
  }
  return { blade, grip };
}

// Fielders and the two presentation squads share shapes, never their poses or shirt numbers.
function fieldPlayer(template, palette, index, resources) {
  const player = cloneRig(template.body);
  const colors = new Map(Object.entries(template.palette).map(([name, material]) => [material, palette[name]]));
  const recolor = (material) => colors.get(material) || material;
  const rig = { variation: index, home: new THREE.Vector3(), skinMaterial: palette.skin };
  player.traverse((node) => {
    const { joint, side } = node.userData;
    if (joint) {
      if (side === undefined) rig[joint] = node;
      else (rig[joint] ||= [])[side] = node;
    }
    if (node.isSkinnedMesh) resources.add(node.skeleton);
    if (node.isMesh) node.material = Array.isArray(node.material) ? node.material.map(recolor) : recolor(node.material);
  });
  player.name = `cricketer-${index}`;
  player.userData = rig;
  return player;
}

// Folded foil strips in two material groups, shared by every pom-pom.
export function createPomGeometry() {
  const geometry = new THREE.BufferGeometry();
  const positions = [];
  const indices = [];
  for (let i = 0; i < 180; i++) {
    const y = ((i * 37) % 180 + 0.5) / 90 - 1;
    const angle = i * 2.399963;
    const radius = Math.sqrt(1 - y * y);
    const axis = new THREE.Vector3(Math.sin(angle) * radius, y, Math.cos(angle) * radius);
    const across = new THREE.Vector3(Math.cos(angle), 0, -Math.sin(angle));
    const length = 0.19 + Math.cos(i * 5) * 0.034;
    for (let fold = 0; fold <= 3; fold++) {
      const base = positions.length / 3;
      const centre = axis.clone().multiplyScalar(length * fold / 3);
      across.applyAxisAngle(axis, 0.9);
      for (const edge of [-1, 1]) positions.push(...centre.clone().addScaledVector(across, edge * 0.019 + (fold % 2) * 0.025).toArray());
      if (fold) indices.push(base - 2, base - 1, base, base, base - 1, base + 1);
    }
  }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.addGroup(0, indices.length / 2, 0);
  geometry.addGroup(indices.length / 2, indices.length / 2, 1);
  geometry.computeVertexNormals();
  return geometry;
}

export function createCricketAvatar({ kit, skin, hair, white, dark, trim, helmet, lip, numberMap, trousers = kit, shoe = white, padded = false, keeper = false, cap = true, cheer = false, index = 0, resources = new Set(), fieldModels }) {
  const printing = numberMap && new THREE.MeshStandardMaterial({ map: numberMap, transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1 });
  if (printing) resources.add(printing);
  const models = !padded && cap && printing ? fieldModels : null;
  const shape = index % 3;
  const palette = { kit, skin, hair, lip, trousers, printing };
  if (models?.has(shape)) return fieldPlayer(models.get(shape), palette, index, resources);

  const player = new THREE.Group();
  player.name = `cricketer-${index}`;
  const ovals = OVAL_DETAIL.map(([radius, width, height]) => [radius, new THREE.SphereGeometry(1, width, height)]);
  const pending = new Map();

  function part(parent, geometry, surface, position = [0, 0, 0], scale = [1, 1, 1], rotation = [0, 0, 0]) {
    const transform = new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(...scale));
    geometry.applyMatrix4(transform);
    if (!pending.has(parent)) pending.set(parent, new Map());
    const surfaces = pending.get(parent);
    if (!surfaces.has(surface)) surfaces.set(surface, []);
    surfaces.get(surface).push(geometry);
  }

  function ellipsoid(parent, size, position, surface) {
    const [, oval] = ovals.find(([radius]) => Math.max(...size) >= radius);
    part(parent, oval.clone(), surface, position, size);
  }

  function tube(parent, points, radius, surface) {
    const around = Math.min(16, Math.max(8, Math.round(radius * 600)));
    part(parent, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point))), points.length * 5, radius, around, false), surface);
  }

  function limb(upper, lower, rings, jointHeight, sleeve = false) {
    const geometry = loft(rings, LIMB_SEGMENTS);
    const vertices = geometry.getAttribute("position");
    const weights = [];
    const joints = [];
    for (let vertex = 0; vertex < vertices.count; vertex++) {
      const blend = THREE.MathUtils.smoothstep(-vertices.getY(vertex), jointHeight - 0.09, jointHeight + 0.09);
      joints.push(0, 1, 0, 0);
      weights.push(1 - blend, blend, 0, 0);
    }
    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(joints, 4));
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
    if (sleeve) {
      // Group contiguous rings, not one draw per ring on each arm.
      const cuff = rings.findIndex(([y]) => y <= -0.25) * LIMB_SEGMENTS * 6;
      const caps = (rings.length - 1) * LIMB_SEGMENTS * 6;
      geometry.addGroup(0, cuff, 0);
      geometry.addGroup(cuff, caps - cuff, 1);
      geometry.addGroup(caps, LIMB_SEGMENTS * 3, 0);
      geometry.addGroup(caps + LIMB_SEGMENTS * 3, LIMB_SEGMENTS * 3, 1);
    }
    const mesh = new THREE.SkinnedMesh(geometry, sleeve ? [kit, skin] : trousers);
    mesh.name = sleeve ? "continuous-arm" : "continuous-trousers";
    mesh.position.copy(upper.position);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    player.add(mesh);
    player.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton([upper, lower]);
    mesh.bind(skeleton);
    resources.add(geometry);
    resources.add(skeleton);
  }

  const torso = new THREE.Group();
  torso.position.y = 1.39;
  player.add(torso);
  part(torso, loft([
    [-0.35, 0.205, 0.13], [-0.31, 0.215, 0.136], [-0.24, 0.21, 0.14],
    [-0.13, 0.224, 0.146], [0.02, 0.245, 0.16], [0.16, 0.263, 0.165],
    [0.25, 0.269, 0.149], [0.3, 0.248, 0.126], [0.38, 0.105, 0.082],
  ], 48), kit);
  ellipsoid(torso, [0.236, 0.14, 0.151], [0, -0.355, 0], trousers);
  for (const side of [-1, 1]) ellipsoid(torso, [0.102, 0.095, 0.115], [side * 0.229, 0.267, 0], kit);
  part(torso, loft([[-0.346, 0.217, 0.14], [-0.31, 0.219, 0.141]]), dark);
  part(torso, loft([[0.346, 0.126, 0.098], [0.379, 0.121, 0.09], [0.401, 0.108, 0.084]]), dark);
  tube(torso, [[-0.107, 0.377, -0.049], [0, 0.255, -0.15], [0.107, 0.377, -0.049]], 0.016, trim);
  if (cheer) {
    for (const side of [-1, 1]) {
      for (const [height, surface] of [[0.14, white], [0.08, dark]]) {
        tube(torso, [[0, height - 0.14, -0.16], [side * 0.14, height - 0.06, -0.133], [side * 0.25, height, -0.054]], 0.027, surface);
      }
    }
    part(torso, loft([[-0.32, 0.22, 0.143], [-0.26, 0.22, 0.146]]), white);
  }
  if (numberMap) {
    for (const side of [-1, 1]) {
      tube(torso, [[side * 0.1, 0.337, -0.046], [side * 0.19, 0.308, -0.08], [side * 0.269, 0.3, -0.04]], 0.015, white);
      tube(torso, [[side * 0.193, -0.262, -0.06], [side * 0.174, -0.186, -0.09], [side * 0.061, -0.103, -0.148]], 0.012, trim);
      tube(torso, [[side * 0.195, -0.222, -0.06], [side * 0.163, -0.153, -0.099], [side * 0.098, -0.101, -0.14]], 0.007, white);
      tube(torso, [[side * 0.12, 0.35, -0.057], [side * 0.226, 0.302, -0.091], [side * 0.227, 0.175, -0.08],
        [side * 0.207, 0, -0.08], [side * 0.184, -0.3, -0.069]], 0.016, dark);
      tube(torso, [[side * 0.12, 0.34, -0.078], [side * 0.194, 0.288, -0.105], [side * 0.208, 0.154, -0.107]], 0.009, trim);
      tube(torso, [[side * 0.098, 0.348, 0.062], [side * 0.20, 0.28, 0.092], [side * 0.18, -0.27, 0.065]], 0.009, trim);
    }
    ellipsoid(torso, [0.039, 0.045, 0.009], [-0.128, 0.156, -0.151], trim);
    ellipsoid(torso, [0.026, 0.033, 0.009], [-0.128, 0.155, -0.157], kit);
    tube(torso, [[0.09, 0.142, -0.16], [0.159, 0.168, -0.141]], 0.012, trim);
  }
  part(torso, new THREE.CylinderGeometry(0.067, 0.084, 0.15, 32), skin, [0, 0.425, 0.012]);
  if (printing) part(torso, new THREE.PlaneGeometry(0.35, 0.43), printing, [0, 0.048, 0.166]);

  const head = new THREE.Group();
  head.name = "sculpted-head";
  head.position.set(0, 1.975, 0.008);
  player.add(head);
  part(head, loft([
    [-0.148, 0.05, 0.071, -0.025], [-0.132, 0.077, 0.085, -0.014], [-0.103, 0.108, 0.101, -0.005],
    [-0.06, 0.125, 0.111], [-0.01, 0.133, 0.115], [0.04, 0.129, 0.115],
    [0.086, 0.116, 0.109], [0.12, 0.09, 0.091], [0.141, 0.055, 0.062], [0.15, 0.004, 0.008],
  ], 48), skin, [0, 0, 0], [0.98 + index % 3 * 0.025, 1, 1]);
  part(head, loft([[-0.041, 0.021, 0.014, -0.121], [-0.024, 0.025, 0.025, -0.132], [-0.004, 0.017, 0.021, -0.126], [0.043, 0.009, 0.008, -0.113]], 24), skin);
  for (const side of [-1, 1]) {
    ellipsoid(head, [0.019, 0.033, 0.017], [side * 0.132, -0.024, 0.009], skin);
    ellipsoid(head, [0.01, 0.02, 0.009], [side * 0.139, -0.027, -0.004], lip);
    ellipsoid(head, [0.027, 0.011, 0.01], [side * 0.052, 0.026, -0.105], white);
    ellipsoid(head, [0.007, 0.008, 0.004], [side * 0.051, 0.025, -0.115], hair);
    ellipsoid(head, [0.0035, 0.005, 0.002], [side * 0.051, 0.025, -0.119], dark);
    ellipsoid(head, [0.0022, 0.0024, 0.001], [side * 0.051 + 0.002, 0.029, -0.121], white);
    tube(head, [[side * 0.027, 0.048, -0.112], [side * 0.05, 0.053, -0.108], [side * 0.078, 0.045, -0.092]], 0.0045, hair);
    tube(head, [[side * 0.024, 0.034, -0.109], [side * 0.052, 0.038, -0.114], [side * 0.079, 0.029, -0.094]], 0.003, skin);
  }
  if (cheer) tube(head, [[-0.041, -0.063, -0.106], [0, -0.078, -0.115], [0.041, -0.063, -0.106]], 0.006, lip);
  else tube(head, [[-0.031, -0.078, -0.106], [0, -0.074, -0.115], [0.031, -0.078, -0.106]], 0.0035, lip);
  tube(head, [[-0.025, -0.084, -0.107], [0, -0.085, -0.112], [0.025, -0.084, -0.107]], 0.003, skin);
  part(head, new THREE.SphereGeometry(1, 40, 18, 0, Math.PI * 2, 0, Math.PI * 0.43), hair, [0, 0.024, 0.012], [0.133, 0.135, 0.118]);
  if (cheer) {
    ellipsoid(head, [0.158, 0.167, 0.132], [0, 0.023, 0.051], hair);
    part(head, loft([[0.058, 0.14, 0.13], [0.085, 0.13, 0.121]]), kit);
    for (const side of [-1, 1]) {
      tube(head, [[side * 0.107, 0.09, -0.052], [side * 0.136, 0, -0.048], [side * 0.142, -0.11, 0.02], [side * 0.115, -0.19, 0.042]], 0.025, hair);
      ellipsoid(head, [0.063, 0.053, 0.028], [side * 0.058, 0.194, 0.104], white);
    }
    ellipsoid(head, [0.042, 0.039, 0.037], [0, 0.178, 0.092], kit);
    const tail = new THREE.Group();
    tail.position.set(0, 0.181, 0.155);
    head.add(tail);
    const sweep = index % 2 ? -1 : 1;
    tube(tail, [[0, 0, 0], [sweep * 0.136, -0.07, 0.076], [sweep * 0.173, -0.23, 0.113], [sweep * 0.19, -0.37, 0.082]], 0.059, hair);
    head.userData.tail = tail;
  } else if (index % 3 !== 0) {
    for (const side of [-1, 1]) tube(head, [[side * 0.107, -0.048, -0.07], [side * 0.093, -0.108, -0.075], [side * 0.04, -0.139, -0.068], [0, -0.142, -0.073]], 0.007, hair);
    tube(head, [[-0.026, -0.062, -0.119], [0, -0.06, -0.124], [0.026, -0.062, -0.119]], 0.005, hair);
  }
  if (padded) {
    part(head, new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.55), helmet, [0, 0.044, 0.01], [0.165, 0.16, 0.161]);
    ellipsoid(head, [0.167, 0.014, 0.087], [0, 0.073, -0.122], helmet);
    tube(head, [[-0.15, 0.067, -0.055], [0, 0.07, -0.21], [0.15, 0.067, -0.055]], 0.005, trim);
    ellipsoid(head, [0.031, 0.035, 0.01], [0, 0.116, -0.136], kit);
    for (const height of [-0.035, -0.082, -0.125]) tube(head, [[-0.142, height, -0.08], [-0.105, height, -0.159], [0, height, -0.187], [0.105, height, -0.159], [0.142, height, -0.08]], 0.005, trim);
    for (const side of [-1, 1]) {
      tube(head, [[side * 0.13, 0.065, -0.185], [side * 0.069, 0.064, -0.202], [0, 0.064, -0.211]], 0.006, kit);
      tube(head, [[side * 0.083, 0.15, -0.086], [side * 0.103, 0.13, -0.093], [side * 0.128, 0.098, -0.074]], 0.009, dark);
      tube(head, [[side * 0.15, 0.038, -0.04], [side * 0.102, -0.036, -0.163], [side * 0.102, -0.132, -0.158]], 0.005, trim);
      tube(head, [[side * 0.136, -0.04, 0.002], [side * 0.08, -0.132, -0.055], [0, -0.148, -0.07]], 0.006, dark);
      ellipsoid(head, [0.023, 0.076, 0.06], [side * 0.143, -0.022, 0.002], helmet);
      ellipsoid(head, [0.005, 0.018, 0.018], [side * 0.164, -0.013, -0.005], trim);
      tube(head, [[side * 0.066, 0.174, -0.055], [side * 0.067, 0.189, 0.008], [side * 0.062, 0.163, 0.1]], 0.006, dark);
    }
  } else if (cap) {
    part(head, new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.48), kit, [0, 0.027, 0.012], [0.142, 0.141, 0.135]);
    ellipsoid(head, [0.15, 0.012, 0.091], [0, 0.039, -0.123], kit);
    ellipsoid(head, [0.018, 0.008, 0.018], [0, 0.169, 0.012], trim);
    ellipsoid(head, [0.024, 0.022, 0.006], [0, 0.095, -0.125], trim);
  }

  const arms = [];
  const elbows = [];
  const hands = [];
  const legs = [];
  const knees = [];
  const feet = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Bone();
    arm.position.set(side * 0.3, 1.72, 0);
    const elbow = new THREE.Bone();
    elbow.position.y = -0.38;
    arm.add(elbow);
    player.add(arm);
    limb(arm, elbow, [[0.066, 0.035, 0.045], [0.018, 0.081, 0.083], [-0.08, 0.098, 0.096], [-0.17, 0.091, 0.087], [-0.245, 0.081, 0.078], [-0.253, 0.071, 0.07], [-0.32, 0.066, 0.065], [-0.38, 0.056, 0.055], [-0.43, 0.068, 0.065], [-0.5, 0.071, 0.067], [-0.59, 0.061, 0.056], [-0.69, 0.043, 0.038], [-0.76, 0.036, 0.034]], 0.38, true);
    if (numberMap) {
      part(arm, new THREE.CylinderGeometry(0.09, 0.084, 0.045, 32), dark, [0, -0.222, 0]);
      part(arm, new THREE.CylinderGeometry(0.092, 0.09, 0.013, 32), trim, [0, -0.21, 0]);
    }
    const hand = new THREE.Group();
    hand.name = padded ? "batting-glove" : "anatomical-hand";
    hand.position.y = -0.38;
    elbow.add(hand);
    ellipsoid(hand, [padded ? 0.059 : 0.048, 0.064, padded ? 0.037 : 0.025], [0, -0.01, 0], padded ? white : skin);
    for (let finger = 0; finger < 4; finger++) {
      const x = (finger - 1.5) * (padded ? 0.03 : 0.022);
      if (padded && !keeper) {
        tube(hand, [[x, 0.017, 0.03], [x, -0.023, 0.038], [x, -0.048, 0.01], [x, -0.036, -0.025], [x, -0.014, -0.035]], 0.015, white);
        ellipsoid(hand, [0.015, 0.025, 0.013], [x, -0.01, 0.044], white);
        continue;
      }
      const length = [0.06, 0.075, 0.068, 0.05][finger];
      part(hand, new THREE.CapsuleGeometry(padded ? 0.015 : 0.01, length, 5, 12), padded ? white : skin, [x, -0.055 - length / 2, -0.005], [1, 1, 1], [-0.2, 0, (finger - 1.5) * -0.055]);
      if (padded) ellipsoid(hand, [0.016, 0.034, 0.018], [x, -0.051, 0.025], white);
    }
    part(hand, new THREE.CapsuleGeometry(padded ? 0.016 : 0.013, 0.047, 6, 14), padded ? white : skin, [-side * 0.052, -0.035, -0.014], [1, 1, 1], [-0.4, 0, -side * 0.45]);
    if (padded) {
      ellipsoid(hand, [0.054, 0.032, 0.014], [0, 0.004, 0.037], trim);
      part(hand, new THREE.CylinderGeometry(0.052, 0.055, 0.06, 28), kit, [0, 0.054, 0]);
      for (const y of [0.031, 0.074]) part(hand, new THREE.CylinderGeometry(0.056, 0.056, 0.009, 28), white, [0, y, 0]);
      for (const x of [-0.032, 0, 0.032]) ellipsoid(hand, [0.014, 0.026, 0.008], [x, 0.002, 0.047], white);
      if (keeper) {
        hand.scale.set(1.34, 1.24, 1.38);
        ellipsoid(hand, [0.066, 0.093, 0.018], [0, -0.034, -0.03], dark);
      }
    }
    const leg = new THREE.Bone();
    leg.position.set(side * 0.135, 1.02, 0);
    const knee = new THREE.Bone();
    knee.position.y = -0.46;
    leg.add(knee);
    player.add(leg);
    limb(leg, knee, [[0.055, 0.083, 0.099], [0.015, 0.124, 0.139], [-0.1, 0.128, 0.14], [-0.22, 0.118, 0.125], [-0.34, 0.1, 0.102], [-0.42, 0.088, 0.091], [-0.49, 0.091, 0.097], [-0.57, 0.103, 0.105], [-0.66, 0.103, 0.103], [-0.77, 0.086, 0.085], [-0.88, 0.064, 0.065], [-0.925, 0.063, 0.065]], 0.46);
    if (cheer) {
      part(knee, new THREE.CylinderGeometry(0.091, 0.083, 0.063, 32), kit, [0, -0.32, 0]);
      part(knee, new THREE.CylinderGeometry(0.083, 0.078, 0.02, 32), white, [0, -0.362, 0]);
    }
    const foot = new THREE.Group();
    foot.position.y = -0.423;
    knee.add(foot);
    part(foot, loft([[-0.068, 0.095, 0.177, -0.068], [-0.026, 0.094, 0.18, -0.073], [0.016, 0.087, 0.149, -0.045], [0.065, 0.069, 0.095]], 24), shoe);
    part(foot, loft([[-0.094, 0.09, 0.173], [-0.066, 0.099, 0.184], [-0.055, 0.096, 0.18]], 24), dark, [0, 0, -0.07]);
    for (let lace = 0; lace < 3; lace++) tube(foot, [[-0.044, 0.057 - lace * 0.012, -0.075 - lace * 0.027], [0.044, 0.057 - lace * 0.012, -0.075 - lace * 0.027]], 0.005, trim);
    if (padded) {
      part(knee, loft([[-0.4, 0.085, 0.048], [-0.36, 0.107, 0.059], [-0.05, 0.125, 0.071], [0.1, 0.121, 0.057], [0.15, 0.084, 0.052]], 24), white, [0, 0, -0.105]);
      ellipsoid(knee, [0.126, 0.063, 0.032], [0, 0.03, -0.166], trim);
      ellipsoid(knee, [0.103, 0.048, 0.019], [0, 0.032, -0.184], white);
      tube(knee, [[-0.068, 0.049, -0.197], [0, 0.012, -0.205], [0.068, 0.049, -0.197]], 0.009, kit);
      tube(knee, [[side * 0.084, -0.35, -0.148], [side * 0.103, -0.2, -0.145], [side * 0.115, 0.064, -0.131]], 0.009, dark);
      for (const offset of [-0.073, -0.037, 0, 0.037, 0.073]) tube(knee, [[offset, -0.03, -0.169], [offset, -0.13, -0.174], [offset, -0.365, -0.151]], 0.015, white);
      for (const height of [-0.076, -0.28]) part(knee, new THREE.CylinderGeometry(0.108, 0.108, 0.039, 32), trim, [0, height, -0.015], [1, 1, 1.15]);
    }
    arms.push(arm); elbows.push(elbow); hands.push(hand); legs.push(leg); knees.push(knee); feet.push(foot);
  }
  for (const [parent, surfaces] of pending) for (const [surface, geometries] of surfaces) {
    const geometry = mergeGeometries(geometries, false);
    geometries.forEach((entry) => entry.dispose());
    const mesh = new THREE.Mesh(geometry, surface);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    resources.add(geometry);
  }
  ovals.forEach(([, oval]) => oval.dispose());
  const joints = { torso, head, arms, elbows, hands, legs, knees, feet };
  if (models) {
    for (const [joint, part] of Object.entries(joints)) {
      if (Array.isArray(part)) part.forEach((node, side) => { node.userData = { joint, side }; });
      else part.userData = { joint };
    }
    const template = { body: player, palette };
    models.set(shape, template);
    return fieldPlayer(template, palette, index, resources);
  }
  const print = torso.children.find((part) => part.material === printing);
  player.userData = { ...joints, print, variation: index, skinMaterial: skin, home: new THREE.Vector3() };
  return player;
}