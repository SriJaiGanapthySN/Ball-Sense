import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createBatGeometry, createCricketAvatar } from "./cricketAvatar.js";
import { bowlingFrame, bowlingPlan, fieldForBall, dismissalFrame, BOWLER_HOME, UMPIRE_HOME } from "./cricketPresentation.js";

test('field and catch move together at over boundaries; swing and turn meet the bat', () => {
  assert.equal(fieldForBall(1), fieldForBall(6));
  assert.notDeepEqual(fieldForBall(6), fieldForBall(7));
  const [across, depth] = fieldForBall(7)[0];
  assert.deepEqual(dismissalFrame('caught', 0, 1, 0, 'good length', 7).fielder, [across, 0.05, depth]);
  const frame = (progress, spin, side) => bowlingFrame(progress, 'good length', null, 'R', bowlingPlan(1, spin, side));
  assert.ok(frame(0.58, false, 'Over').position[0] * frame(0.58, false, 'Around').position[0] < 0);
  assert.notDeepEqual(frame(0.8, true, 'Over').ball, frame(0.8, false, 'Over').ball);
  assert.deepEqual(frame(1, true, 'Over').ball, frame(1, false, 'Around').ball);
});

test("the blade meets the handle and has a flat hitting face opposite a tapered spine", () => {
  const { blade, grip } = createBatGeometry();
  blade.computeBoundingBox();
  grip.computeBoundingBox();
  assert.ok(grip.boundingBox.min.y <= blade.boundingBox.max.y, "no daylight below the grip");
  const bat = new THREE.Mesh(blade, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const section = (x) => {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, -0.7, -1), new THREE.Vector3(0, 0, 1));
    const hits = ray.intersectObject(bat);
    assert.equal(hits.length, 2, "just one face and one back");
    return hits.map((hit) => hit.point.z);
  };
  const [face, spine] = section(0.001);
  for (const side of [-1, 1]) {
    const [, midBack] = section(side * 0.03);
    const [outerFace, outerBack] = section(side * 0.06);
    assert.ok(Math.abs(outerFace - face) < 0.001);
    assert.ok(spine > midBack && midBack > outerBack);
  }
  bat.material.dispose();
  blade.dispose();
  grip.dispose();
});

test("the bowler clears the umpire and stumps before a centred release", () => {
  assert.equal(UMPIRE_HOME[0], 0);
  assert.ok(UMPIRE_HOME[2] < -8.4);
  assert.deepEqual(bowlingFrame(0).position, BOWLER_HOME);
  for (let step = 0; step <= 1000; step++) {
    const delivery = bowlingFrame(step / 1000);
    assert.ok(Math.hypot(delivery.position[0] - UMPIRE_HOME[0], delivery.position[2] - UMPIRE_HOME[2]) >= 1.09);
    assert.ok(Math.hypot(delivery.position[0], delivery.position[2] + 8.4) > 0.75);
  }
  const release = bowlingFrame(0.58);
  assert.equal(release.released, true);
  assert.deepEqual(release.ball, [0, 2.53, -7.6]);
  assert.ok(Math.abs(release.position[0] - 0.3) < 0.00001);
});

test("anatomical avatars have continuous skinned limbs, valid normals, and stable hand anchors", () => {
  for (const padded of [false, true]) {
    const material = new THREE.MeshStandardMaterial();
    const resources = new Set();
    const avatar = createCricketAvatar({ kit: material, skin: material, hair: material, white: material, dark: material, trim: material, helmet: material, lip: material, padded, resources });
    const limbs = [];
    avatar.traverse((object) => {
      if (!object.isMesh) return;
      for (const name of ["position", "normal", "uv"]) assert.ok([...object.geometry.getAttribute(name).array].every(Number.isFinite));
      if (object.isSkinnedMesh) {
        limbs.push(object);
        const weights = object.geometry.getAttribute("skinWeight");
        for (let vertex = 0; vertex < weights.count; vertex++) assert.ok(Math.abs(weights.getX(vertex) + weights.getY(vertex) - 1) < 0.00001);
      }
    });

    assert.equal(limbs.length, 4);
    assert.equal(avatar.userData.hands.length, 2);
    assert.equal(avatar.userData.head.position.y, 1.975);
    // Row 2, column 0 of the torso (48 segments) and of a limb (32 segments) faces forward.
    assert.ok(avatar.userData.torso.children[0].geometry.getAttribute("normal").getZ(2 * 49) < 0);
    assert.ok(limbs[0].geometry.getAttribute("normal").getZ(2 * 33) < 0);
    avatar.updateMatrixWorld(true);
    const before = avatar.userData.hands[0].getWorldPosition(new THREE.Vector3());
    assert.ok(Math.abs(before.y - 0.96) < 0.00001);
    avatar.userData.elbows[0].rotation.x = -1.2;
    avatar.updateMatrixWorld(true);
    limbs.forEach((limb) => limb.skeleton.update());
    const after = avatar.userData.hands[0].getWorldPosition(new THREE.Vector3());
    assert.ok(before.distanceTo(after) > 0.3);
    for (const limb of limbs) {
      const point = new THREE.Vector3().fromBufferAttribute(limb.geometry.getAttribute("position"), 100);
      limb.applyBoneTransform(100, point);
      assert.ok(point.toArray().every(Number.isFinite));
    }
    for (const resource of resources) resource.dispose();
    material.dispose();
  }
});

test("players sharing field geometry can move independently and wear different kits", () => {
  const resources = new Set();
  const common = { resources, fieldModels: new Map() };
  for (const part of ["white", "dark", "trim", "helmet", "hair", "lip"]) common[part] = new THREE.MeshStandardMaterial();
  const outfit = () => ({
    kit: new THREE.MeshStandardMaterial(), trousers: new THREE.MeshStandardMaterial(),
    skin: new THREE.MeshStandardMaterial(), numberMap: new THREE.Texture(),
  });
  const blue = outfit(), gold = outfit();
  const first = createCricketAvatar({ ...common, ...blue, index: 2 });
  const second = createCricketAvatar({ ...common, ...gold, index: 5 });
  const sleeve = first.getObjectByName("continuous-arm");
  const other = second.getObjectByName("continuous-arm");
  assert.equal(other.geometry, sleeve.geometry);
  assert.notEqual(other.skeleton, sleeve.skeleton);
  assert.equal(other.material[0], gold.kit);
  assert.equal(other.material[1], gold.skin);
  assert.equal(second.getObjectByName("continuous-trousers").material, gold.trousers);
  assert.ok(second.userData.torso.children.some((part) => part.material.map === gold.numberMap));
  const position = (model) => model.userData.hands[0].getWorldPosition(new THREE.Vector3());
  const before = position(first);
  second.userData.elbows[0].rotation.x = 1.1;
  assert.ok(position(second).distanceTo(before) > 0.3);
  assert.deepEqual(position(first), before);
  for (const resource of resources) resource.dispose();
});