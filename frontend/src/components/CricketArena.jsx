import { useCallback, useEffect, useRef, useState } from "react";
import seedrandom from "seedrandom";
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { createBatGeometry, createCricketAvatar, createPomGeometry } from "../lib/cricketAvatar.js";
import { arenaPlayers, grounds, isSpinner } from "../lib/iplGame.js";
import { readableTextColor } from "./jerseyColors.js";
import { cricketSurfaces } from "../lib/cricketSurfaces.js";
import { synchronizedElapsed } from "../lib/handMultiplayer.js";
import { DELIVERY_MS } from "../lib/cricketOpponent.js";
import {
  BALL_RADIUS, BATTER_HOME, BOWLER_HOME, CEREMONY_ORIGIN, CHEER_STAGE_CENTRES, FIELD_POSITIONS,
  FIELDER_SPEED, HANDSHAKE_MS, KEEPER_INDEX, NON_STRIKER_HOME, POST_MATCH_MS, RECOVERY_MS,
  TEAM_COLORS, TOSS_MS, UMPIRE_HOME, UMPIRE_SIGNAL_MS, VICTORY_MS, awardFrame, bowlingFrame, bowlingPlan, fieldForBall, chaseFrame,
  chasePlayback, cheerPose, cheerProgress, cheeringTeam, changesStrike, deliveryRunningFrame, deliveryShotPlan, dismissalFrame,
  handshakeLineFrame, inCheerStageBay, movementFacing, outcomeDuration, overthrowFrame, pitchPoint,
  presentationDuration, recoveryFrame, returnTimeline, shotPosition, stanceSide, strikerIndexForDelivery, tossFrame,
  umpireSignalFrame, victoryFrame,
} from "../lib/cricketPresentation.js";

const STANCE_ANGLE = 1.32;
const BAT_HAND_SPACING = 0.125;

export default function CricketArena({ active, phase, lastBall, presentedBall = null, revealing = false, cameraView, motion, batting, bowlingLength = "good length", chase = false, tossStage = "none", tossCoin = null, tossTiming = null, ceremony = null, awardTeams = "", winner = "tie", teams, players, venue, scoreboard = null, onPresentationComplete, onCeremonyComplete }) {
  const hostRef = useRef(null);
  const stateRef = useRef(null);
  const engineRef = useRef(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    stateRef.current = { active, phase, lastBall, presentedBall, revealing, cameraView, motion, batting, bowlingLength, tossStage, tossCoin, tossTiming, ceremony, awardTeams, winner, teams, players, scoreboard, onPresentationComplete, onCeremonyComplete };
    engineRef.current?.();
  }, [active, phase, lastBall, presentedBall, revealing, cameraView, motion, batting, bowlingLength, tossStage, tossCoin, tossTiming, ceremony, awardTeams, winner, teams, players, scoreboard, onPresentationComplete, onCeremonyComplete]);

  useEffect(() => {
    if (!active || (!unavailable && motion) || revealing || (!ceremony && (!lastBall || lastBall === presentedBall))) return;
    const timer = window.setTimeout(() => {
      if (ceremony) stateRef.current.onCeremonyComplete?.(ceremony);
      else if (lastBall) stateRef.current.onPresentationComplete?.(lastBall);
    }, ceremony ? 1200 : 350);
    return () => window.clearTimeout(timer);
  }, [active, unavailable, motion, revealing, lastBall, presentedBall, ceremony]);

  const createArena = useCallback(() => {
    const host = hostRef.current;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "low-power" });
    } catch {
      setUnavailable(true);
      return;
    }
    setUnavailable(false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const ground = grounds[venue];
    renderer.domElement.setAttribute("aria-label", `Interactive 3D cricket stadium: ${ground.name}, ${ground.city}`);
    renderer.domElement.setAttribute("role", "img");
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const textures = cricketSurfaces(renderer.capabilities.getMaxAnisotropy(), venue);
    scene.background = new THREE.Color("#060e1a");
    scene.fog = new THREE.Fog(venue === "dharamshala" ? "#8498b1" : "#273b54", 48, 122);
    const camera = new THREE.PerspectiveCamera(43, 1, 0.05, 180);
    scene.add(camera);
    const resources = new Set();
    // Bloom + ACES: the scene renders to a multisampled half-float (HDR) target, only light brighter than the threshold
    // (floodlights, stump LEDs, fireworks) blooms, then OutputPass applies the renderer's ACES Filmic tone mapping and
    // sRGB once for the whole frame.
    const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    const scenePass = new RenderPass(scene, camera);
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.6, 0.45, 1.5);
    const output = new OutputPass();
    [scenePass, bloom, output].forEach((pass) => { composer.addPass(pass); resources.add(pass); });
    resources.add(composer);
    Object.values(textures).forEach((texture) => resources.add(texture));
    const material = (color, options = {}) => {
      const value = new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...options });
      resources.add(value);
      return value;
    };
    const addMesh = (geometry, surface, position, parent = scene) => {
      resources.add(geometry);
      const mesh = new THREE.Mesh(geometry, surface);
      mesh.position.set(...position);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const box = (size, surface, position, parent) => addMesh(new THREE.BoxGeometry(...size), surface, position, parent);
    const skyline = new THREE.MeshBasicMaterial({ map: textures.sky, side: THREE.BackSide, toneMapped: false, fog: false });
    resources.add(skyline);
    const horizon = addMesh(new THREE.CylinderGeometry(88, 88, 96, 96, 1, true), skyline, [0, 15, 0]);
    horizon.castShadow = horizon.receiveShadow = false;
    const charcoal = material("#1f303c");
    const chalk = material("#fcfff6", { emissive: "#9eaab2", emissiveIntensity: 0.15 });
    const amber = material("#f0c77b", { emissive: "#b17a2d", emissiveIntensity: 1 });
    const red = material("#fc795e", { emissive: "#c83922", emissiveIntensity: 0.8 });
    // Broken-wicket LEDs: bright enough to bloom when the bails go.
    const flash = material("#fc795e", { emissive: "#c83922", emissiveIntensity: 2.6 });
    const whiteLight = material("#efffff", { emissive: "#b8e1ec", emissiveIntensity: 3 });
    const sparkCount = 4 * 64 * 3;
    const sparkPositions = new Float32Array(sparkCount * 3);
    const sparkColors = new Float32Array(sparkCount * 3);
    const sparkGeometry = new THREE.BufferGeometry();
    sparkGeometry.setAttribute("position", new THREE.BufferAttribute(sparkPositions, 3).setUsage(THREE.DynamicDrawUsage));
    sparkGeometry.setAttribute("color", new THREE.BufferAttribute(sparkColors, 3).setUsage(THREE.DynamicDrawUsage));
    const sparkCanvas = document.createElement("canvas");
    sparkCanvas.width = sparkCanvas.height = 32;
    const sparkDrawing = sparkCanvas.getContext("2d");
    const glow = sparkDrawing.createRadialGradient(16, 16, 0, 16, 16, 16);
    glow.addColorStop(0, "white");
    glow.addColorStop(0.3, "rgba(255,255,255,0.8)");
    glow.addColorStop(1, "rgba(255,255,255,0)");
    sparkDrawing.fillStyle = glow;
    sparkDrawing.fillRect(0, 0, 32, 32);
    const sparkTexture = new THREE.CanvasTexture(sparkCanvas);
    const sparkMaterial = new THREE.PointsMaterial({ map: sparkTexture, size: 0.65, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const fireworks = new THREE.Points(sparkGeometry, sparkMaterial);
    fireworks.frustumCulled = false;
    scene.add(fireworks);
    [sparkGeometry, sparkTexture, sparkMaterial].forEach((resource) => resources.add(resource));
    const weavePixels = new Uint8Array(64 * 64 * 4);
    for (let pixel = 0; pixel < 64 * 64; pixel++) {
      const thread = (pixel % 64 + Math.floor(pixel / 64)) % 2;
      const grain = ((pixel * 374761393) ^ (pixel * 668265263 >>> 13)) & 15;
      weavePixels.set([160 + thread * 50 + grain, 160 + thread * 50 + grain, 160 + thread * 50 + grain, 255], pixel * 4);
    }
    const weave = new THREE.DataTexture(weavePixels, 64, 64);
    weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
    weave.repeat.set(5, 5);
    weave.needsUpdate = true;
    resources.add(weave);
    const fabric = { roughness: 0.88, bumpMap: weave, bumpScale: 0.004 };
    const teamKits = { you: material(TEAM_COLORS.you, fabric), computer: material(TEAM_COLORS.computer, fabric) };
    const battingKit = material(TEAM_COLORS.you, fabric);
    const bowlingKit = material(TEAM_COLORS.computer, fabric);
    const umpireKit = material("#ffffff");
    const helmetMaterial = material("#122945", { roughness: 0.26, metalness: 0.15 });
    const fieldTrousers = material("#123849", fabric);
    const skinTones = ["#b87850", "#8b543b", "#d49b76", "#67432f", "#bb8766", "#e0b290"].map((color) => material(color, { roughness: 0.62, bumpMap: weave, bumpScale: 0.0009 }));
    const lipTones = ["#895645", "#674035", "#ad7767", "#51382e", "#916453", "#b78270"].map((color) => material(color, { roughness: 0.7 }));
    const hairTones = ["#191815", "#35251e", "#24221e"].map((color) => material(color, { roughness: 0.98 }));
    const trim = material("#abbecd", { roughness: 0.48 });
    const jerseyNumbers = Array.from({ length: 13 }, (_, index) => {
      const canvas = document.createElement("canvas");
      canvas.width = 256;
      canvas.height = 320;
      const drawing = canvas.getContext("2d");
      drawing.fillStyle = "#edf3ed";
      drawing.textAlign = "center";
      drawing.font = "900 202px sans-serif";
      drawing.lineWidth = 8;
      drawing.strokeStyle = "#162c4a";
      drawing.strokeText(String(index + 1), 128, 242);
      drawing.fillText(String(index + 1), 128, 242);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      resources.add(texture);
      return texture;
    });

    scene.add(new THREE.HemisphereLight("#d9eaff", "#657456", venue === "dharamshala" ? 2.1 : 1.55));
    const floodlight = new THREE.DirectionalLight("#fff4df", 2.45);
    floodlight.position.set(-19, 33, 12);
    floodlight.castShadow = true;
    const shadowSize = host.clientWidth <= 640 ? 1024 : 2048;
    floodlight.shadow.mapSize.set(shadowSize, shadowSize);
    Object.assign(floodlight.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 85 });
    floodlight.shadow.bias = -0.00035;
    floodlight.shadow.normalBias = 0.018;
    resources.add(floodlight.shadow);
    scene.add(floodlight);
    const rimlight = new THREE.DirectionalLight("#b5d8ff", 1.65);
    rimlight.position.set(24, 12, -25);
    scene.add(rimlight);
    const faceLight = new THREE.DirectionalLight("#ffeedd", 1.15);
    faceLight.position.set(-6, 3, -15);
    scene.add(faceLight);

    const turf = addMesh(new THREE.CircleGeometry(35, 128), material("#ffffff", { map: textures.turf, roughness: 1 }), [0, 0.066, 0]);
    turf.rotation.x = -Math.PI / 2;
    turf.scale.y = 0.86;
    turf.castShadow = false;
    const ring = (radius, thickness, surface, height) => {
      const mesh = addMesh(new THREE.TorusGeometry(radius, thickness, 10, 256), surface, [0, height, 0]);
      mesh.rotation.x = -Math.PI / 2;
      mesh.scale.y = 0.86;
      return mesh;
    };
    ring(31.2, 0.073, chalk, 0.115);
    ring(19, 0.022, chalk, 0.075);
    const pitch = addMesh(new THREE.PlaneGeometry(3.8, 19.6), material("#ffffff", { map: textures.pitch, roughness: 1 }), [0, 0.08, 0]);
    pitch.rotation.x = -Math.PI / 2;
    pitch.castShadow = false;
    for (const end of [-1, 1]) {
      box([4.4, 0.005, 0.06], chalk, [0, 0.085, end * 7.3]);
      box([2.7, 0.005, 0.05], chalk, [0, 0.085, end * 8.4]);
      for (const side of [-1, 1]) {
        box([0.055, 0.005, 2.3], chalk, [side * 1.35, 0.085, end * 8.45]);
        box([0.035, 0.005, 1.1], chalk, [side * 0.95, 0.085, end * 7.85]);
      }
    }
    const pitchMarkerGroup = new THREE.Group();
    pitchMarkerGroup.visible = false;
    scene.add(pitchMarkerGroup);
    const markerInk = new THREE.MeshBasicMaterial({ color: "#0bc8ed", transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false });
    resources.add(markerInk);
    const markerRing = addMesh(new THREE.RingGeometry(0.34, 0.43, 96), markerInk, [0, 0, 0], pitchMarkerGroup);
    const markerCore = addMesh(new THREE.CircleGeometry(0.16, 64), markerInk, [0, 0, 0], pitchMarkerGroup);
    for (const marker of [markerCore, markerRing]) {
      marker.rotation.x = -Math.PI / 2;
      marker.castShadow = false;
    }

    const wickets = [];
    const bails = [];
    for (const end of [-1, 1]) {
      const group = new THREE.Group();
      group.position.z = end * 8.4;
      scene.add(group);
      const lights = [];
      wickets.push({ group, lights });
      for (const offset of [-0.15, 0, 0.15]) {
        addMesh(new THREE.CylinderGeometry(0.029, 0.032, 0.86, 32), helmetMaterial, [offset, 0.51, 0], group);
        addMesh(new THREE.CylinderGeometry(0.031, 0.031, 0.14, 32), chalk, [offset, 0.75, 0], group);
        lights.push(addMesh(new THREE.CylinderGeometry(0.031, 0.031, 0.08, 32), amber, [offset, 0.94, 0], group));
      }
      for (const offset of [-0.075, 0.075]) {
        const bail = addMesh(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 24), amber, [offset, 0.99, 0], group);
        bail.userData.homeX = offset;
        bails.push(bail);
        lights.push(bail);
      }
    }

    const stands = new THREE.Group();
    scene.add(stands);
    const standGeometry = new THREE.BoxGeometry(1, 1, 1);
    resources.add(standGeometry);
    const rows = venue === "ahmedabad" ? 12 : venue === "dharamshala" ? 6 : 8;
    const seating = new THREE.InstancedMesh(standGeometry, material("#ffffff"), 44 * rows);
    const canopy = new THREE.InstancedMesh(standGeometry, material("#365065", { roughness: 0.55, metalness: 0.25 }), 44);
    const ribbon = material(ground.trim, { emissive: ground.trim, emissiveIntensity: 0.55 });
    const canopyTrim = new THREE.InstancedMesh(standGeometry, ribbon, 88);
    const roofSupports = new THREE.InstancedMesh(standGeometry, charcoal, 22);
    for (const structure of [seating, canopy, canopyTrim, roofSupports]) {
      structure.count = 0;
      stands.add(structure);
      resources.add(structure);
    }
    const standTransform = new THREE.Object3D();
    const random = seedrandom(venue);
    const trees = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), material("#ffffff", { flatShading: true }), 128);
    for (let index = 0; index < trees.count; index++) {
      const angle = (index + random()) * Math.PI * 2 / trees.count;
      const radius = 48 + random() * 6;
      const size = 1.6 + random() * 2;
      standTransform.position.set(Math.sin(angle) * radius, 5 + random() * 2, Math.cos(angle) * radius * 0.86);
      standTransform.scale.set(size, size * 1.12, size);
      standTransform.rotation.y = angle;
      standTransform.updateMatrix();
      trees.setMatrixAt(index, standTransform.matrix);
      trees.setColorAt(index, new THREE.Color("#284f39").multiplyScalar(0.45 + random() * 0.7));
    }
    stands.add(trees);
    resources.add(trees);
    resources.add(trees.geometry);
    const seatColors = ground.seats.map((hex) => new THREE.Color(hex));
    const seatRadius = (row) => 35.1 + row * 0.78;
    const seatLevel = (row) => 0.95 + row * 0.56 + (row >= 4 ? 0.45 : 0);
    for (let row = 0; row < rows; row++) {
      for (let section = 0; section < 44; section++) {
        const angle = section / 44 * Math.PI * 2;
        const radius = seatRadius(row);
        const x = Math.sin(angle) * radius;
        const z = Math.cos(angle) * radius * 0.86;
        standTransform.position.set(x, seatLevel(row) - 0.56, z);
        standTransform.rotation.set(0, Math.atan2(0.86 * Math.sin(angle), Math.cos(angle)), 0);
        standTransform.scale.set(radius * 0.146, 1.12, 1.05);
        standTransform.updateMatrix();
        seating.setMatrixAt(seating.count, standTransform.matrix);
        seating.setColorAt(seating.count++, seatColors[venue === "ahmedabad" ? Math.floor(row / 4) : Math.floor(section / 3) % 3]);
        if (row === 4) {
          standTransform.position.y += 0.35;
          standTransform.scale.set(radius * 0.146, 0.13, 1.12);
          standTransform.updateMatrix();
          canopyTrim.setMatrixAt(canopyTrim.count++, standTransform.matrix);
        }
      }
    }
    const rimHeight = seatLevel(rows - 1) + 1.8;
    if (venue === "ahmedabad") ring(35, 0.18, whiteLight, rimHeight + 0.5);
    for (let section = 0; section < 44; section++) {
      const angle = section / 44 * Math.PI * 2;
      if (venue === "mumbai" && Math.abs(Math.cos(angle)) > 0.8) continue;
      if (venue === "dharamshala" && Math.abs(Math.cos(angle)) > 0.4) continue;
      if (venue === "chennai" && section % 4 === 0) continue;
      if (inCheerStageBay(Math.sin(angle) * 38.6, Math.cos(angle) * 33.2, 3.5)) continue;
      const height = rimHeight + (venue === "kolkata" ? 0.95 * Math.cos(4 * angle) : venue === "bengaluru" ? (section % 2) * 0.42 : 0);
      standTransform.position.set(Math.sin(angle) * 38.6, height, Math.cos(angle) * 33.2);
      standTransform.rotation.set(0, angle, 0);
      standTransform.rotateX(venue === "chennai" ? 0.29 : 0.12);
      if (venue === "chennai") standTransform.rotateZ((2 - section % 4) * 0.21);
      standTransform.scale.set(5.35, 0.18, 7.4);
      standTransform.updateMatrix();
      canopy.setMatrixAt(canopy.count++, standTransform.matrix);
      standTransform.position.set(Math.sin(angle) * 35, height + (venue === "chennai" ? 1.02 : 0.43), Math.cos(angle) * 30.1);
      standTransform.scale.set(5.35, 0.24, 0.14);
      standTransform.updateMatrix();
      canopyTrim.setMatrixAt(canopyTrim.count++, standTransform.matrix);
      if (section % 2 === 0) {
        standTransform.position.set(Math.sin(angle) * 41.5, height / 2, Math.cos(angle) * 35.7);
        standTransform.rotation.set(0, angle, 0);
        standTransform.scale.set(0.2, height, 0.2);
        standTransform.updateMatrix();
        roofSupports.setMatrixAt(roofSupports.count++, standTransform.matrix);
      }
    }
    const crowdGeometry = new THREE.CylinderGeometry(0.19, 0.14, 0.46, 6);
    const headGeometry = new THREE.IcosahedronGeometry(0.122);
    resources.add(crowdGeometry);
    resources.add(headGeometry);
    const crowd = new THREE.InstancedMesh(crowdGeometry, material("#ffffff"), rows * 440);
    const crowdHeads = new THREE.InstancedMesh(headGeometry, material("#ffffff"), rows * 440);
    const crowdTransform = new THREE.Object3D();
    const crowdColors = ["#d9e0da", ...ground.seats, "#cb7768", "#469372", "#919cc6"].map((color) => new THREE.Color(color));
    const color = new THREE.Color();
    let visibleSpectators = 0;
    for (let spectator = 0; spectator < rows * 440; spectator++) {
      if (spectator % 20 === 0 || random() < 0.08) continue;
      const row = Math.floor(spectator / 440);
      const angle = (spectator % 440 + random() * 0.3 + (row % 2) * 0.5) / 440 * Math.PI * 2;
      const height = 0.8 + random() * 0.45;
      const radius = seatRadius(row);
      crowdTransform.position.set(Math.sin(angle) * radius, seatLevel(row) + height * 0.23, Math.cos(angle) * radius * 0.86);
      crowdTransform.rotation.y = angle;
      crowdTransform.scale.set(1.15, height, 0.9);
      crowdTransform.updateMatrix();
      crowd.setMatrixAt(visibleSpectators, crowdTransform.matrix);
      const shirt = random() < 0.36 ? (Math.floor(spectator / 40) % 2) + 1 : Math.floor(random() * crowdColors.length);
      crowd.setColorAt(visibleSpectators, color.copy(crowdColors[shirt]).multiplyScalar(0.35 + random() * 0.65));
      crowdTransform.position.y += height * 0.23 + 0.1;
      crowdTransform.scale.set(1, 1.16, 1);
      crowdTransform.updateMatrix();
      crowdHeads.setMatrixAt(visibleSpectators, crowdTransform.matrix);
      crowdHeads.setColorAt(visibleSpectators, skinTones[Math.floor(random() * skinTones.length)].color);
      visibleSpectators++;
    }
    crowd.count = visibleSpectators;
    crowdHeads.count = visibleSpectators;
    resources.add(crowd);
    resources.add(crowdHeads);
    scene.add(crowd, crowdHeads);
    const boundaryCanvas = document.createElement("canvas");
    boundaryCanvas.width = 512;
    boundaryCanvas.height = 128;
    const boundaryDrawing = boundaryCanvas.getContext("2d");
    boundaryDrawing.fillStyle = "#f4f7f2";
    boundaryDrawing.fillRect(0, 0, 512, 128);
    boundaryDrawing.fillStyle = "#061625";
    boundaryDrawing.font = "italic 900 65px sans-serif";
    boundaryDrawing.textAlign = "center";
    boundaryDrawing.fillText("BALLSENSE", 256, 86, 462);
    boundaryDrawing.fillRect(0, 116, 512, 5);
    const boundaryTexture = new THREE.CanvasTexture(boundaryCanvas);
    boundaryTexture.colorSpace = THREE.SRGBColorSpace;
    const boundarySurface = new THREE.MeshBasicMaterial({ map: boundaryTexture, toneMapped: false });
    resources.add(boundaryTexture);
    resources.add(boundarySurface);
    const boards = new THREE.InstancedMesh(standGeometry, boundarySurface, 56);
    boards.count = 0;
    resources.add(boards);
    stands.add(boards);
    const boardColors = [ground.trim, "#fff3d6"].map((value) => new THREE.Color(value));
    for (let section = 0; section < 56; section++) {
      const angle = section / 56 * Math.PI * 2;
      standTransform.position.set(Math.sin(angle) * 33.2, 0.55, Math.cos(angle) * 28.5);
      standTransform.rotation.set(0, Math.atan2(0.86 * Math.sin(angle), Math.cos(angle)), 0);
      standTransform.scale.set(3.7 * Math.hypot(Math.cos(angle), 0.86 * Math.sin(angle)), 0.93, 0.1);
      standTransform.updateMatrix();
      boards.setMatrixAt(boards.count, standTransform.matrix);
      boards.setColorAt(boards.count++, boardColors[Math.floor(section / 2) % boardColors.length]);
    }
    const screenCanvas = document.createElement("canvas");
    screenCanvas.width = 1024;
    screenCanvas.height = 320;
    const screenDrawing = screenCanvas.getContext("2d");
    const screenTexture = new THREE.CanvasTexture(screenCanvas);
    screenTexture.colorSpace = THREE.SRGBColorSpace;
    const screenSurface = new THREE.MeshBasicMaterial({ map: screenTexture, toneMapped: false });
    resources.add(screenTexture);
    resources.add(screenSurface);
    const sightScreen = material("#09101a");
    for (const end of [-1, 1]) {
      box([9.6, 5.1, 0.3], charcoal, [0, 3.25, end * 30.2]);
      box([9.2, 4.8, 0.1], sightScreen, [0, 3.25, end * 29.99]);
      const screen = new THREE.Group();
      screen.position.set(end * 13.8, 6.7, end * 26.3);
      screen.rotation.y = (end === 1 ? Math.PI : 0) + 0.38;
      scene.add(screen);
      box([13.2, 4.4, 0.45], charcoal, [0, 0, 0], screen);
      addMesh(new THREE.PlaneGeometry(12.5, 3.9), screenSurface, [0, 0, 0.24], screen);
      for (const side of [-1, 1]) box([0.25, 7, 0.3], charcoal, [side * 5, -5.5, 0], screen);
    }
    let previousScreen = "";
    function updateStadiumScreen(state) {
      const scoreText = (score) => `${score?.runs || 0}/${score?.wickets || 0}`;
      const home = scoreText(state.scoreboard?.scores.you);
      const away = chase ? String(state.scoreboard.target - 1) : scoreText(state.scoreboard?.scores.computer);
      const homeName = state.teams.you.name;
      const awayName = state.teams.computer.name;
      const caption = state.tossStage !== "none" ? `THE TOSS / ${state.tossStage.toUpperCase()}` : state.phase === "superOverBreak" ? `SCORES LEVEL / SUPER OVER ${(state.scoreboard?.superOver || 0) + 1} NEXT` : `${state.scoreboard?.superOver ? `SUPER OVER ${state.scoreboard.superOver} / ` : ""}INNINGS ${state.scoreboard?.innings || 1} / ${state.phase.toUpperCase()}`;
      const screenKey = JSON.stringify([home, away, homeName, awayName, caption]);
      if (screenKey === previousScreen) return;
      previousScreen = screenKey;
      screenDrawing.fillStyle = "#0e1c19";
      screenDrawing.fillRect(0, 0, 1024, 320);
      screenDrawing.textAlign = "center";
      screenDrawing.fillStyle = "#b8cdbf";
      screenDrawing.font = "500 24px 'Barlow Condensed', sans-serif";
      screenDrawing.fillText(`${ground.name} / ${ground.city}`.toUpperCase(), 512, 36);
      [home, away].forEach((score, index) => {
        const centre = index ? 760 : 264;
        screenDrawing.fillStyle = index ? "#efcf5b" : "#93c3ff";
        screenDrawing.font = "600 30px 'Barlow Condensed', sans-serif";
        screenDrawing.fillText(index ? awayName : homeName, centre, 93, 430);
        screenDrawing.font = "600 118px 'Barlow Condensed', sans-serif";
        screenDrawing.fillText(score, centre, 224, 420);
      });
      screenDrawing.fillStyle = "#31473a";
      screenDrawing.fillRect(510, 62, 2, 181);
      screenDrawing.fillStyle = "#c8dcd0";
      screenDrawing.font = "500 25px 'Barlow Condensed', sans-serif";
      screenDrawing.fillText(caption, 512, 291, 940);
      screenTexture.needsUpdate = true;
      host.dataset.stadiumScore = `${home} - ${away}`;
    }
    host.dataset.spectators = String(visibleSpectators);
    host.dataset.coveredSections = String(canopy.count);
    const lightTowers = [];
    const halo = new THREE.SpriteMaterial({ map: sparkTexture, color: "#d4e7ff", transparent: true, opacity: 0.27, depthWrite: false, blending: THREE.AdditiveBlending });
    resources.add(halo);
    for (const [positionX, positionZ] of [[-22, -33], [22, -33], [-22, 33], [22, 33]]) {
      const tower = new THREE.Group();
      tower.userData.nearSide = positionZ > 0;
      scene.add(tower);
      lightTowers.push(tower);
      for (const side of [-1, 1]) box([0.21, 14.5, 0.21], charcoal, [positionX + side * 0.42, 7.25, positionZ], tower);
      const lamp = new THREE.Group();
      lamp.position.set(positionX, 14.5, positionZ);
      lamp.lookAt(0, 2, 0);
      tower.add(lamp);
      box([5.8, 2.5, 0.24], charcoal, [0, 0, 0], lamp);
      const bulbs = new THREE.InstancedMesh(standGeometry, whiteLight, 24);
      resources.add(bulbs);
      lamp.add(bulbs);
      for (let bulb = 0; bulb < 24; bulb++) {
        standTransform.position.set((bulb % 8 - 3.5) * 0.695, (Math.floor(bulb / 8) - 1) * 0.78, 0.17);
        standTransform.rotation.set(0, 0, 0);
        standTransform.scale.set(0.6, 0.69, 0.1);
        standTransform.updateMatrix();
        bulbs.setMatrixAt(bulb, standTransform.matrix);
      }
      const glow = new THREE.Sprite(halo);
      glow.scale.set(20, 13, 1);
      glow.position.z = 0.6;
      lamp.add(glow);
    }

    let avatarIndex = 0;
    const fieldModels = new Map();
    function cricketer(position, kit, padded = false, cap = true, keeper = false) {
      const index = avatarIndex++;
      const formal = kit.userData.formal;
      const player = createCricketAvatar({
        kit, skin: skinTones[index % skinTones.length], hair: hairTones[index % hairTones.length], white: chalk,
        dark: charcoal, trim: formal ? kit : trim, helmet: helmetMaterial, lip: lipTones[index % lipTones.length],
        trousers: kit === umpireKit ? charcoal : kit === bowlingKit ? fieldTrousers : kit,
        numberMap: formal || kit === umpireKit ? null : jerseyNumbers[index],
        shoe: formal || kit === umpireKit ? charcoal : chalk, padded, keeper, cap, index, resources, fieldModels,
      });
      player.position.set(...position);
      player.userData.home = player.position.clone();
      player.userData.homeFacing = 0;
      scene.add(player);
      return player;
    }
    const batters = [cricketer(BATTER_HOME, battingKit, true), cricketer(NON_STRIKER_HOME, battingKit, true)];
    const batModel = new THREE.Group();
    const { blade, grip } = createBatGeometry();
    addMesh(blade, material("#ffffff", { map: textures.willow, roughness: 0.49 }), [0, 0, 0], batModel).name = "blade";
    addMesh(grip, material("#ffffff", { map: textures.grip, ...fabric }), [0, 0, 0], batModel);
    const carryAngle = new THREE.Euler(-0.44, 0, -0.58);
    const bats = batters.map((player, index) => {
      const bat = index ? batModel.clone() : batModel;
      player.userData.hands[0].add(bat);
      return bat;
    });
    const helmetBat = chase ? batModel.clone() : null;
    const battingBlades = bats.map((bat) => bat.getObjectByName("blade"));
    const helmetBlade = helmetBat?.getObjectByName("blade");
    const helmetRig = new THREE.Group();
    const helmetArms = [];
    if (helmetBat) {
      for (const [index, hand] of batters[0].userData.hands.entries()) {
        const side = index ? -1 : 1;
        const glove = new THREE.Group();
        for (const mesh of hand.children) if (mesh.isMesh) glove.add(mesh.clone());
        glove.position.set(0, -index * BAT_HAND_SPACING, 0);
        glove.rotation.z = -side * Math.PI / 2;
        helmetBat.add(glove);
        const arm = new THREE.Group();
        const wrist = addMesh(new THREE.CylinderGeometry(0.045, 0.074, 0.48, 32), skinTones[0], [0, 0.26, 0], arm);
        addMesh(new THREE.CylinderGeometry(0.071, 0.1, 0.61, 32), battingKit, [0, -0.196, 0], arm);
        addMesh(new THREE.CylinderGeometry(0.074, 0.076, 0.035, 32), chalk, [0, 0.082, 0], arm);
        addMesh(new THREE.CylinderGeometry(0.057, 0.06, 0.07, 32), trim, [0, 0.464, 0], arm);
        arm.traverse((node) => { node.castShadow = node.receiveShadow = false; });
        helmetRig.add(arm);
        helmetArms.push({ arm, wrist });
      }
      helmetBat.traverse((node) => { node.castShadow = node.receiveShadow = false; });
      helmetRig.add(helmetBat);
      camera.add(helmetRig);
    }
    const bowler = cricketer(BOWLER_HOME, bowlingKit);
    function squadBadge(players) {
      const canvas = document.createElement("canvas");
      canvas.width = 256;
      canvas.height = 80;
      const drawing = canvas.getContext("2d");
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      resources.add(map);
      const ink = material("#ffffff", { map, transparent: true, depthWrite: false });
      const panel = new THREE.PlaneGeometry(0.32, 0.1, 12);
      const vertices = panel.attributes.position;
      for (let i = 0; i < vertices.count; i++) {
        const across = vertices.getX(i) / 0.25;
        vertices.setZ(i, 0.16 * (Math.sqrt(1 - across ** 2) - 1));
      }
      panel.computeVertexNormals();
      const patches = players.map(({ userData }) => {
        const patch = addMesh(panel, ink, [0, 0.035, -0.167], userData.torso);
        patch.rotation.y = Math.PI;
        patch.castShadow = false;
        return patch;
      });
      let previous;
      return (team) => {
        patches.forEach((patch, index) => { patch.scale.x = players[index].scale.x; });
        if (previous === team) return;
        previous = team;
        drawing.clearRect(0, 0, 256, 80);
        drawing.font = "italic 900 76px sans-serif";
        drawing.textAlign = "center";
        drawing.fillStyle = readableTextColor(team.color);
        drawing.fillText(team.code, 128, 68, 242);
        map.needsUpdate = true;
      };
    }
    const battingBadge = squadBadge(batters);
    const bowlingBadge = squadBadge([bowler]);
    bowler.userData.homeFacing = Math.PI;
    bowler.rotation.y = Math.PI;
    const keeper = cricketer([0, 0.05, 11], bowlingKit, true, false, true);
    const fielders = FIELD_POSITIONS.map(([positionX, positionZ]) => cricketer([positionX, 0.05, positionZ], bowlingKit));
    fielders.forEach((fielder) => { fielder.userData.homeFacing = movementFacing(fielder.userData.home.toArray(), [0, 0.05, 7]); });
    const umpire = cricketer(UMPIRE_HOME, umpireKit, false, false);
    umpire.userData.homeFacing = Math.PI;
    addMesh(new THREE.CylinderGeometry(0.235, 0.235, 0.018, 64), umpireKit, [0, 0.08, 0], umpire.userData.head);
    addMesh(new THREE.CylinderGeometry(0.118, 0.147, 0.1, 48), umpireKit, [0, 0.125, 0.008], umpire.userData.head);
    addMesh(new THREE.CylinderGeometry(0.144, 0.15, 0.028, 48), charcoal, [0, 0.103, 0.008], umpire.userData.head);
    const umpireFinger = addMesh(new THREE.CapsuleGeometry(0.014, 0.09, 8, 16), umpire.userData.skinMaterial, [0, -0.5, 0], umpire.userData.elbows[1]);
    umpireFinger.visible = false;
    const allPlayers = [...batters, bowler, keeper, ...fielders, umpire];
    function printName(index, name) {
      const texture = jerseyNumbers[index];
      if (!name || texture.name === name) return;
      texture.name = name;
      const drawing = texture.image.getContext('2d');
      drawing.clearRect(0, 0, 256, 74);
      drawing.font = '900 40px sans-serif';
      drawing.lineWidth = 5;
      const surname = name.trim().split(/\s+/).at(-1).toUpperCase();
      drawing.strokeText(surname, 128, 55, 242);
      drawing.fillText(surname, 128, 55, 242);
      texture.needsUpdate = true;
    }
    let fieldKey = '';
    const captains = [cricketer([-1.6, 0.05, 0.4], teamKits.you), cricketer([1.6, 0.05, 0.4], teamKits.computer)];
    const squads = ["you", "computer"].map((team, teamIndex) => [captains[teamIndex], ...Array.from({ length: 10 }, () => cricketer([0, 0.05, 0], teamKits[team]))]);
    const suit = material("#111215", { roughness: 0.9 });
    suit.userData.formal = true;
    const presenter = cricketer([2.3, 0.05, 0], suit, false, false);
    box([0.13, 0.3, 0.012], umpireKit, [0, 1.56, -0.171], presenter);
    box([0.035, 0.26, 0.016], charcoal, [0, 1.55, -0.186], presenter);
    for (const side of [-1, 1]) {
      const lapel = box([0.08, 0.33, 0.022], suit, [side * 0.095, 1.55, -0.18], presenter);
      lapel.rotation.z = side * -0.23;
    }
    // A separate broadcast set keeps the stand supports out of the close-up and off the shadow pass.
    const cheerScene = new THREE.Scene();
    cheerScene.background = new THREE.Color("#06101e");
    const keyLight = new THREE.DirectionalLight("#fff3dd", 2.35);
    keyLight.position.set(-2, 4, 6);
    const stageRim = new THREE.DirectionalLight("#a9dbff", 2.6);
    stageRim.position.set(2, 3, -4);
    cheerScene.add(keyLight, stageRim, new THREE.HemisphereLight("#f3f6ff", "#877e99", 1.8));
    const stageSign = document.createElement("canvas");
    stageSign.width = 1024;
    stageSign.height = 128;
    const signTexture = new THREE.CanvasTexture(stageSign);
    signTexture.colorSpace = THREE.SRGBColorSpace;
    const signMaterial = new THREE.MeshBasicMaterial({ map: signTexture, toneMapped: false });
    resources.add(signTexture);
    resources.add(signMaterial);
    let lastSign = "";
    const cheerKit = material("#ffffff", fabric);
    const stage = new THREE.Group();
    cheerScene.add(stage);
    const backdrop = new THREE.MeshBasicMaterial({ map: textures.stage, toneMapped: false });
    const contactShadow = new THREE.MeshBasicMaterial({ map: sparkTexture, color: "#010510", transparent: true, depthWrite: false });
    resources.add(backdrop);
    resources.add(contactShadow);
    addMesh(new THREE.PlaneGeometry(11, 5.5), backdrop, [0, 2.75, -2], stage);
    addMesh(new THREE.PlaneGeometry(8.4, 0.98), signMaterial, [0, 3.87, -1.89], stage);
    for (const side of [-1, 1]) {
      for (let strip = 0; strip < 3; strip++) {
        const bar = box([0.09, 2.65, 0.05], strip === 1 ? ribbon : cheerKit, [side * (3.1 + strip * 0.38), 1.98, -1.85], stage);
        bar.rotation.z = -side * 0.4;
      }
      box([0.08, 4.4, 0.16], ribbon, [side * 4.5, 2.25, -1.86], stage);
      box([0.65, 0.85, 0.55], suit, [side * 4.3, 0.4, 0], stage);
    }
    box([7.8, 0.65, 3.4], charcoal, [0, 0.2, 0], stage);
    box([7.9, 0.12, 3.5], material("#354b69"), [0, 0.58, 0], stage);
    box([7.8, 0.32, 0.08], cheerKit, [0, 0.33, 1.73], stage);
    box([7.8, 0.045, 0.06], whiteLight, [0, 0.56, 1.75], stage);
    const pom = createPomGeometry();
    const foil = { side: THREE.DoubleSide, roughness: 0.24, metalness: 0.32, emissiveIntensity: 0.25 };
    const pomKit = material("#ffffff", foil);
    const silver = material("#f6fbff", { ...foil, emissive: "#9ed6ff" });
    const dancers = Array.from({ length: 4 }, (_, index) => {
      const dancer = createCricketAvatar({
        kit: cheerKit, skin: skinTones[index], hair: hairTones[index % 3], white: chalk, dark: charcoal,
        trim: chalk, lip: lipTones[index], trousers: charcoal, cap: false, cheer: true, index, resources,
      });
      dancer.scale.set(0.86, 0.97 + (index % 2) * 0.035, 0.95);
      dancer.userData.hands.forEach((hand) => addMesh(pom, [pomKit, silver], [0, -0.07, 0], hand));
      stage.add(dancer);
      const shadow = addMesh(new THREE.PlaneGeometry(2.6, 1.2), contactShadow, [(index - 1.5) * 1.7, 0.645, index % 3 ? 0.34 : -0.12], stage);
      shadow.rotation.x = -Math.PI / 2;
      return dancer;
    });
    const ceremonyOrigin = new THREE.Vector3(...CEREMONY_ORIGIN);
    const awardCarpet = box([7, 0.04, 5], material("#223746"), [CEREMONY_ORIGIN[0], -0.035, CEREMONY_ORIGIN[2]]);
    const trophies = [0, 1].map(() => {
      const trophy = new THREE.Group();
      scene.add(trophy);
      const gold = material("#e4b954", { metalness: 0.75, roughness: 0.23 });
      box([0.4, 0.12, 0.32], charcoal, [0, 0, 0], trophy);
      addMesh(new THREE.CylinderGeometry(0.05, 0.08, 0.28, 32), gold, [0, 0.19, 0], trophy);
      addMesh(new THREE.CylinderGeometry(0.25, 0.09, 0.35, 48, 4, true), gold, [0, 0.47, 0], trophy);
      for (const side of [-1, 1]) addMesh(new THREE.TorusGeometry(0.13, 0.03, 16, 48), gold, [side * 0.24, 0.48, 0], trophy);
      return trophy;
    });
    const coin = new THREE.Group();
    scene.add(coin);
    const edge = addMesh(new THREE.CylinderGeometry(0.3, 0.3, 0.055, 64), material("#d5b966", { metalness: 0.8, roughness: 0.25 }), [0, 0, 0], coin);
    edge.rotation.x = Math.PI / 2;
    const coinFaces = [];
    for (const [index, label] of ["HEADS", "TAILS"].entries()) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      const drawing = canvas.getContext("2d");
      drawing.fillStyle = index ? "#b5c6d1" : "#efd28d";
      drawing.fillRect(0, 0, 256, 256);
      drawing.strokeStyle = "#5b492c";
      drawing.lineWidth = 7;
      drawing.beginPath(); drawing.arc(128, 128, 115, 0, Math.PI * 2); drawing.stroke();
      drawing.fillStyle = "#263332";
      drawing.textAlign = "center";
      drawing.font = "bold 112px Georgia";
      drawing.fillText(label[0], 128, 145);
      drawing.font = "bold 27px Georgia";
      drawing.fillText(label, 128, 191);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      resources.add(texture);
      const surface = new THREE.MeshBasicMaterial({ map: texture });
      resources.add(surface);
      const face = addMesh(new THREE.CircleGeometry(0.297, 48), surface, [0, 0, index ? -0.029 : 0.029], coin);
      face.rotation.y = index ? Math.PI : 0;
      coinFaces.push(face);
    }

    function pose(player, stride = 0, celebration = 0) {
      const rig = player.userData;
      const breath = stateRef.current.motion ? Math.sin(performance.now() * 0.0018 + rig.variation * 1.7) * 0.006 : 0;
      rig.torso.position.z = 0;
      rig.torso.rotation.set(-Math.abs(stride) * 0.08, stride * 0.035, stride * 0.018);
      rig.torso.scale.set(1 + breath * 0.3, 1 + breath, 1 + breath);
      rig.head.position.z = 0.008;
      rig.head.rotation.set(Math.abs(stride) * 0.035, -stride * 0.04, -stride * 0.018);
      rig.arms.forEach((arm, index) => {
        arm.position.set(index ? 0.258 : -0.258, 1.655, 0);
        arm.rotation.set(stride * (index ? -0.85 : 0.85) - 0.1, 0, (0.08 + celebration * 2.4) * (index ? 1 : -1));
      });
      rig.elbows.forEach((elbow) => { elbow.rotation.set(0.2 + Math.abs(stride) * 0.9, 0, 0); });
      rig.legs.forEach((leg, index) => { leg.rotation.set(stride * (index ? 0.75 : -0.75), 0, 0); });
      rig.knees.forEach((knee, index) => { knee.rotation.x = -Math.max(0, stride * (index ? -1 : 1)) * 1.1; });
      rig.feet.forEach((foot) => { foot.rotation.set(0, 0, 0); });
      player.position.y = player.userData.home.y + Math.abs(stride) * 0.027;
    }

    function readyStance(player, bend) {
      const rig = player.userData;
      const spread = 0.07 + bend * 0.32;
      player.position.y -= 0.883 * (1 - Math.cos(bend) * Math.cos(spread));
      rig.torso.rotation.x = -bend * 0.68;
      rig.torso.position.z = 0.34 * Math.sin(rig.torso.rotation.x);
      rig.head.position.z -= bend * 0.6;
      rig.arms.forEach((arm) => { arm.position.z = -0.43 * bend; });
      rig.legs.forEach((leg, index) => {
        const side = index ? 1 : -1;
        leg.rotation.set(bend, 0, side * spread);
        rig.feet[index].rotation.set(bend, -side * 0.12, -side * spread);
      });
      rig.knees.forEach((knee) => { knee.rotation.x = -2 * bend; });
      rig.elbows.forEach((elbow) => { elbow.rotation.x = 0.28 + bend; });
    }

    const down = new THREE.Vector3(0, -1, 0);
    const facingDirection = new THREE.Vector3();
    const targetPoint = new THREE.Vector3();
    const shoulderToHand = new THREE.Vector3();
    const elbowOffset = new THREE.Vector3();
    const elbowPoint = new THREE.Vector3();
    const limbDirection = new THREE.Vector3();
    const inverseArm = new THREE.Quaternion();
    function reach(player, targets) {
      player.userData.arms.forEach((arm, index) => {
        targetPoint.set(...targets[index]);
        shoulderToHand.subVectors(targetPoint, arm.position);
        const distance = Math.min(0.75, shoulderToHand.length());
        shoulderToHand.normalize();
        elbowOffset.set(index ? 1 : -1, 0, 0);
        elbowOffset.addScaledVector(shoulderToHand, -elbowOffset.dot(shoulderToHand)).normalize();
        elbowPoint.copy(arm.position).addScaledVector(shoulderToHand, distance / 2).addScaledVector(elbowOffset, Math.sqrt(0.38 ** 2 - (distance / 2) ** 2));
        limbDirection.subVectors(elbowPoint, arm.position).normalize();
        arm.quaternion.setFromUnitVectors(down, limbDirection);
        inverseArm.copy(arm.quaternion).invert();
        limbDirection.subVectors(targetPoint, elbowPoint).normalize().applyQuaternion(inverseArm);
        player.userData.elbows[index].quaternion.setFromUnitVectors(down, limbDirection);
      });
    }

    const handContact = new THREE.Vector3();
    const throwRelease = new THREE.Vector3();
    const otherHand = new THREE.Vector3();
    const worldGrip = new THREE.Vector3();
    function reachWorld(player, targets) {
      player.updateWorldMatrix(true, false);
      reach(player, targets.map((target) => player.worldToLocal(worldGrip.fromArray(target)).toArray()));
    }

    const batAxis = new THREE.Vector3();
    const gripPoint = new THREE.Vector3();
    const supportPoint = new THREE.Vector3();
    const batOrientation = new THREE.Quaternion();
    const batRoll = new THREE.Quaternion();
    function battingPose(player, bat, lift, contact, follow, height) {
      const rig = player.userData;
      readyStance(player, 0.31 + 0.09 * contact);
      // Keep the two-hand grip and ball contact in the rig's own coordinates.
      const angle = STANCE_ANGLE - 0.55 * contact - 1.15 * follow;
      player.rotation.y = angle * player.scale.x;
      rig.head.rotation.y = -angle * 0.87;
      rig.torso.rotation.y = -0.13 - 0.14 * follow;
      const guard = (1 - contact) * (1 - lift) * (1 - follow);
      gripPoint.set(-0.05 + 0.13 * follow + 0.036 * guard, 1.18 + 0.3 * lift + 0.63 * follow - 0.05 * guard, -0.39 + 0.035 * guard);
      gripPoint.y += contact * THREE.MathUtils.clamp((height - 0.7) * 0.32, -0.09, 0.28);
      batAxis.set(-0.27 + lift * 0.57, -1 + lift * 1.46, -0.03 + lift * 0.75);
      // The sweet spot passes through the incoming ball, not the bowler's end of the pitch.
      supportPoint.set(-BATTER_HOME[0] * Math.cos(angle), height - player.position.y, -BATTER_HOME[0] * Math.sin(angle));
      batAxis.lerp(supportPoint.sub(gripPoint), contact).lerp(supportPoint.set(-0.72, 0.87, -0.36), follow).normalize();
      supportPoint.copy(gripPoint).addScaledVector(batAxis, BAT_HAND_SPACING);
      reach(player, [gripPoint.toArray(), supportPoint.toArray()]);
      // Square the striking face to the bowler rather than turning it sideways with the torso.
      batOrientation.setFromUnitVectors(down, batAxis).multiply(batRoll.setFromAxisAngle(down, angle - 0.2));
      bat.quaternion.copy(rig.arms[0].quaternion).multiply(rig.elbows[0].quaternion).invert().multiply(batOrientation);
    }

    function holdTrophy(player, trophy, targets) {
      reachWorld(player, targets);
      player.updateWorldMatrix(true, true);
      player.userData.hands[0].getWorldPosition(handContact);
      player.userData.hands[1].getWorldPosition(otherHand);
      trophy.position.copy(handContact).lerp(otherHand, 0.5);
    }

    const ball = addMesh(new THREE.SphereGeometry(BALL_RADIUS, 48, 32), chase ? chalk : red, [0, 1.1, -9]);
    const stitch = chase ? material("#b2192f") : chalk;
    for (const offset of [-0.004, 0.004]) {
      const seam = addMesh(new THREE.TorusGeometry(BALL_RADIUS, 0.0024, 8, 128), stitch, [offset, 0, 0], ball);
      seam.rotation.y = Math.PI / 2;
    }
    ball.scale.setScalar(chase ? 1.42 : 1.12);
    const trackerInk = new THREE.SpriteMaterial({ map: textures.tracker, depthWrite: false, toneMapped: false });
    const tracker = new THREE.Sprite(trackerInk);
    const shadowInk = new THREE.MeshBasicMaterial({ map: sparkTexture, color: "#100f12", opacity: 0.8, transparent: true, depthWrite: false });
    const ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowInk);
    ballShadow.rotation.x = -Math.PI / 2;
    scene.add(tracker, ballShadow);
    [trackerInk, shadowInk, ballShadow.geometry].forEach((resource) => resources.add(resource));
    const previousBallPosition = new THREE.Vector3();
    const trail = Array.from({ length: 10 }, (_, index) => addMesh(
      new THREE.SphereGeometry(0.055 - index * 0.004, 16, 12),
      material("#f7c983", { transparent: true, opacity: (1 - index / 10) * 0.6, emissive: "#b87933", emissiveIntensity: 1 }),
      [0, -2, 0],
    ));
    const cameraTarget = new THREE.Vector3();
    const lookTarget = new THREE.Vector3(0, 0, 0);
    const cameraLook = new THREE.Vector3(0, 1, 0);
    const pointer = { x: 0 };
    let running = false;
    let loopActive = false;
    let sized = false;
    let lost = false;
    let previousBall = null;
    let previousReveal = false;
    let lastTime = 0;
    let frame = 0;
    let previousShot = "";
    let onStage = false;
    let previousTossStage = "none";
    let tossStarted = 0;
    let tossStageStarted = 0;
    let previousCeremony = null;
    let currentShot = null;
    let currentReturn = null;
    let currentPresentationMs = 0;
    let currentOutcomeMs = 1700;
    let actionElapsed = 0;
    let ceremonyElapsed = 0;
    let completedDelivery = null;
    let completedCeremony = null;
    let recoveryPoses = null;

    function shakeHands(pair, progress, depth = 0) {
      const approach = Math.min(progress / 0.25, 1);
      const shaking = progress >= 0.25 && progress <= 0.85;
      const wave = shaking ? Math.sin(progress * Math.PI * 12) * 0.06 : 0;
      pair.forEach((player, index) => {
        player.visible = true;
        player.position.set((index ? 1 : -1) * (1.5 - approach), 0.05, depth - (index ? 0.5 : 0));
        player.rotation.set(0, index ? Math.PI / 2 : -Math.PI / 2, 0);
        pose(player, approach < 1 ? Math.sin(progress * 24) * 0.5 : 0);
        if (approach >= 1) reach(player, [[-0.25, 1.25 + wave, -0.5], [0.36, 1.02, 0]]);
      });
    }

    function render(time = performance.now()) {
      if (lost || !sized || !host.clientWidth || !host.clientHeight) return;
      const state = stateRef.current;
      updateStadiumScreen(state);
      const delta = Math.max(0, (time - lastTime) / 1000);
      lastTime = Math.max(lastTime, time);
      if (state.lastBall !== previousBall || state.revealing !== previousReveal) {
        if (state.revealing !== previousReveal || !state.revealing) actionElapsed = 0;
        previousBall = state.lastBall;
        previousReveal = state.revealing;
        recoveryPoses = null;
        currentShot = state.lastBall && !state.lastBall.wicket ? deliveryShotPlan(state.lastBall) : null;
        currentReturn = currentShot?.chase ? returnTimeline(state.lastBall, currentShot) : null;
        currentPresentationMs = chase ? 0 : presentationDuration(state.lastBall);
        currentOutcomeMs = state.lastBall?.overthrow ? currentReturn.runningEnd : outcomeDuration(state.lastBall);
        ball.rotation.set(0, 0, 0);
        trail.forEach((point) => point.position.set(0, -2, 0));
      } else if (running && !document.hidden && state.motion) {
        // Shader warm-up on slower GPUs must not skip the whole routine after the camera cut.
        actionElapsed += onStage ? Math.min(delta * 1000, 200) : delta * 1000;
      }
      if (state.tossStage !== previousTossStage) {
        previousTossStage = state.tossStage;
        tossStageStarted = time;
        if (state.tossStage === "flipping") tossStarted = time;
      }
      if (state.ceremony !== previousCeremony) {
        previousCeremony = state.ceremony;
        ceremonyElapsed = 0;
        completedCeremony = null;
      }
      if (running && !document.hidden && state.motion) ceremonyElapsed += delta * 1000;
      const compact = camera.aspect < 1.25;
      const delivery = state.lastBall !== completedDelivery && state.lastBall !== state.presentedBall ? state.lastBall : null;
      const playback = chase && delivery && state.motion ? chasePlayback(delivery, actionElapsed, currentReturn) : null;
      const inFlight = state.revealing || Boolean(playback?.bowling);
      const striker = strikerIndexForDelivery(state.scoreboard, delivery);
      const batter = batters[striker];
      const nonStriker = batters[1 - striker];
      const bat = bats[striker];
      const runningBat = bats[1 - striker];
      const hand = delivery?.hand || state.players.striker.hand;
      const number = delivery?.ball || (state.scoreboard?.scores?.[state.batting]?.balls || 0) + 1;
      const choice = state.players.deliveryChoice;
      const plan = bowlingPlan(number, isSpinner(state.players.bowlerId), choice?.lane, choice?.variation);
      const fieldTeam = state.teams[state.batting === 'you' ? 'computer' : 'you'];
      const layout = `${fieldTeam.id}:${state.players.bowlerId}:${Math.floor((number - 1) / 6)}`;
      printName(striker, state.players.striker.name);
      printName(1 - striker, state.players.partner.name);
      if (fieldKey !== layout) {
        fieldKey = layout;
        const others = fieldTeam.xi.filter(pid => pid !== state.players.bowlerId);
        const keeperId = others.find(pid => arenaPlayers[pid].role === 'WK') || others[0];
        printName(2, state.players.bowler);
        printName(3, arenaPlayers[keeperId].name);
        const outfield = others.filter(pid => pid !== keeperId);
        const field = fieldForBall(number);
        fielders.forEach((player, index) => {
          printName(4 + index, arenaPlayers[outfield[index]].name);
          player.userData.home.set(field[index][0], 0.05, field[index][1]);
          player.userData.homeFacing = movementFacing(player.userData.home.toArray(), [0, 0.05, 7]);
        });
      }
      bowler.userData.home.set(plan.around ? -1.1 : 1.1, 0.05, plan.spin ? -12.4 : -18);
      host.dataset.bowlingPlan = `${state.players.bowler} / ${plan.around ? 'Around' : 'Over'} / ${plan.type}`;
      const stance = stanceSide(hand);
      batter.scale.x = stance;
      nonStriker.scale.x = stanceSide(state.players.partner.hand);
      // Reflect the motion, not the lettering on the bat or shirt.
      batters.forEach((player, index) => {
        player.userData.print.scale.x = player.scale.x;
        battingBlades[index].scale.x = player.scale.x;
      });
      batter.userData.home.set(...BATTER_HOME);
      batter.userData.home.x *= stance;
      batter.userData.homeFacing = STANCE_ANGLE * stance;
      nonStriker.userData.home.set(...NON_STRIKER_HOME);
      nonStriker.userData.home.x *= stance;
      nonStriker.userData.homeFacing = Math.PI;
      const recoveryStart = currentPresentationMs - RECOVERY_MS;
      const recovering = !chase && !!delivery && !inFlight && !state.ceremony && state.motion && actionElapsed >= recoveryStart;
      const fieldTime = chase ? playback?.fieldTime ?? currentOutcomeMs : state.motion ? Math.min(actionElapsed, recoveryStart) : recoveryStart;
      const boundary = [4, 5, 6].includes(delivery?.runs);
      const progress = state.motion ? Math.min(fieldTime / currentOutcomeMs, 1) : 1;
      const dismissal = delivery?.wicket && !inFlight ? dismissalFrame(delivery.dismissal, progress, delivery.side, delivery.fielderIndex, delivery.length, number) : null;
      const battingRun = currentShot?.chase && delivery && !inFlight ? deliveryRunningFrame(delivery, state.motion ? fieldTime : currentOutcomeMs, currentReturn) : null;
      const approach = playback?.approach ?? (state.motion ? Math.min(actionElapsed / DELIVERY_MS, 1) : 0.75);
      const direction = delivery?.side || 1;
      const umpireSignal = !inFlight && !state.ceremony && !recovering ? umpireSignalFrame(delivery, state.motion ? fieldTime : currentOutcomeMs + UMPIRE_SIGNAL_MS / 2) : { kind: null };
      const routine = !state.motion || inFlight || !delivery || state.ceremony ? null
        : chase ? playback.cheer : cheerProgress(delivery, actionElapsed);
      const cheering = routine === null ? null : cheeringTeam(delivery);
      const safeHit = !!delivery?.directHit && !inFlight && !state.ceremony && fieldTime >= currentReturn?.hitAt;
      const overthrowHit = !!delivery?.overthrow && !!delivery.overthrowHit && !inFlight && !state.ceremony && fieldTime >= currentReturn?.hitAt;
      host.dataset.umpireSignal = umpireSignal.kind || (safeHit && !recovering ? "not-out" : "none");
      squads.flat().forEach((player) => { player.visible = false; });
      trophies.forEach((trophy) => { trophy.visible = false; });
      presenter.visible = false;
      awardCarpet.visible = state.ceremony === "award";
      host.dataset.chaser = "none";
      host.dataset.returnStage = "none";
      delete host.dataset.keeperCatchGap;
      delete host.dataset.chasePosition;
      delete host.dataset.chaseFacing;
      delete host.dataset.chaseSpeed;
      allPlayers.forEach((player) => {
        player.position.copy(player.userData.home);
        player.visible = true;
        player.rotation.set(0, player.userData.homeFacing, 0);
        pose(player);
      });
      umpireFinger.visible = false;
      runningBat.rotation.copy(carryAngle);
      bowler.rotation.y = Math.PI;
      fielders.forEach((player, index) => readyStance(player, 0.15 + (index % 3) * 0.04 + (inFlight ? approach * 0.12 : 0)));
      readyStance(keeper, 0.78);
      reach(keeper, [[-0.135, 1.04, -0.68], [0.135, 1.04, -0.68]]);
      ball.visible = inFlight || !!delivery;
      let ballInHand = false;
      const leaving = delivery?.shot === "leave";
      if (inFlight) {
        const bowling = bowlingFrame(approach, state.bowlingLength, delivery?.shot, hand, plan);
        const { flight } = bowling;
        pose(bowler, state.motion ? bowling.stride : 0);
        bowler.position.set(...bowling.position);
        bowler.rotation.y = bowling.facing;
        const gather = Math.sin(THREE.MathUtils.smoothstep(approach, 0.22, 0.58) * Math.PI);
        bowler.position.y += gather * 0.16;
        bowler.userData.torso.rotation.y = gather * 0.24 - 0.36 * Math.sin(flight * Math.PI);
        bowler.userData.torso.rotation.x -= Math.sin(flight * Math.PI) * 0.35;
        bowler.userData.head.position.z -= Math.sin(flight * Math.PI) * 0.2;
        bowler.userData.arms[0].rotation.x += gather * 2.2 + 0.5 * Math.sin(flight * Math.PI);
        bowler.userData.legs[0].rotation.x += gather * 0.72;
        const release = THREE.MathUtils.smoothstep(approach, 0.38, 0.58) * (1 - THREE.MathUtils.smoothstep(flight, 0, 0.8));
        bowler.userData.arms[1].position.set(0.258 + 0.042 * release, 1.655 + 0.065 * release, 0);
        bowler.userData.arms[1].rotation.set(bowling.arm, 0, 0);
        bowler.userData.elbows[1].rotation.x = 0;
        bowler.updateWorldMatrix(true, true);
        bowler.userData.hands[1].getWorldPosition(handContact);
        if (bowling.released) ball.position.set(...bowling.ball);
        else ball.position.copy(handContact);
        ballInHand = !bowling.released;
        host.dataset.bowlingReleased = String(bowling.released);
        host.dataset.bowlingHand = JSON.stringify(handContact.toArray());
        const contact = leaving ? 0 : THREE.MathUtils.smoothstep(flight, 0.65, 1);
        battingPose(batter, bat, THREE.MathUtils.smoothstep(approach, 0.3, 0.78) * (1 - contact), contact, 0, bowlingFrame(1, state.bowlingLength).ball[1]);
      } else if (delivery) {
        if (currentShot) ball.position.set(...shotPosition(delivery, currentShot, fieldTime));
        const follow = THREE.MathUtils.smoothstep(fieldTime, 0, 290) * (1 - THREE.MathUtils.smoothstep(fieldTime, 360, 830));
        const hold = 1 - THREE.MathUtils.smoothstep(fieldTime, 240, 620);
        battingPose(batter, bat, leaving ? hold : 0, leaving ? 0 : hold, delivery.runs ? follow : 0, bowlingFrame(1, delivery.length).ball[1]);
        if (leaving) {
          const gather = THREE.MathUtils.smoothstep(fieldTime, 0, 350);
          keeper.position.x = currentShot.target[0] * gather;
          const height = currentShot.target[1] - keeper.position.y;
          reach(keeper, [[-0.1, height, -0.45], [0.1, height, -0.45]]);
          ballInHand = gather === 1;
        }
        bowler.position.set(plan.around ? -1.4 : 1.4, 0.05, -5.5 + THREE.MathUtils.smoothstep(fieldTime, 0, 650) * 0.5);
        if (currentShot && !leaving) {
          const turn = movementFacing(bowler.position.toArray(), currentShot.target) - Math.PI;
          bowler.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * THREE.MathUtils.smoothstep(fieldTime, 200, 920);
        }
        if (delivery.wicket) {
          pose(bowler, 0, state.motion ? Math.sin(Math.min(progress * 2, 1) * Math.PI / 2) : 1);
          pose(keeper, 0, 0.85);
        } else if (battingRun && fieldTime >= 500) {
          batter.position.x = battingRun.batterX * stance;
          batter.position.z = battingRun.batterZ;
          nonStriker.position.x = battingRun.runnerX * stance;
          nonStriker.position.z = battingRun.runnerZ;
          batter.rotation.y = battingRun.batterFacing * stance;
          nonStriker.rotation.y = battingRun.runnerFacing * stance;
          pose(batter, battingRun.stride);
          pose(nonStriker, -battingRun.stride);
          bat.rotation.copy(carryAngle);
        }
        if (currentShot?.chase) {
          const fielder = fielders[currentShot.fielderIndex];
          const target = [currentShot.target[0], 0.05, currentShot.target[2]];
          const pursuit = chaseFrame(fielder.userData.home.toArray(), target, state.motion ? fieldTime : 100000);
          fielder.position.set(...pursuit.position);
          fielder.rotation.set(0, pursuit.facing, 0);
          pose(fielder, state.motion && pursuit.moving ? Math.sin(pursuit.travelled * 2.9) * 0.85 : 0);
          const pickup = THREE.MathUtils.clamp((fieldTime - currentReturn.pickupAt) / 650, 0, 1);
          const windup = THREE.MathUtils.smoothstep(fieldTime, currentReturn.releaseAt - 450, currentReturn.releaseAt);
          const returning = THREE.MathUtils.clamp((fieldTime - currentReturn.releaseAt) / currentReturn.flightMs, 0, 1);
          host.dataset.returnStage = fieldTime < currentReturn.pickupAt ? "chase" : pickup < 1 ? "gather" : fieldTime < currentReturn.releaseAt ? "set" : returning < 1 ? "throw" : "caught";
          if (pursuit.arrived && fieldTime >= currentReturn.pickupAt) {
            const throwFacing = currentReturn.path ? movementFacing(target, currentReturn.path.impact) : Math.atan2(fielder.position.x, fielder.position.z - 10.5);
            fielder.rotation.y = pursuit.facing + Math.atan2(Math.sin(throwFacing - pursuit.facing), Math.cos(throwFacing - pursuit.facing)) * pickup;
            fielder.userData.torso.rotation.x = -Math.sin(pickup * Math.PI) * 0.45;
            reach(fielder, [[-0.24, 0.3 + pickup * 1.1 + windup * 0.6, -0.35 - windup * 0.2], [0.3, 1.1, -0.15]]);
            fielder.updateWorldMatrix(true, true);
            fielder.userData.hands[0].getWorldPosition(handContact);
            if (fieldTime < currentReturn.releaseAt) {
              ball.position.set(...currentShot.target).lerp(handContact, pickup);
              ballInHand = pickup === 1;
            } else {
              throwRelease.copy(handContact);
              keeper.rotation.y = Math.atan2(-target[0], 11 - target[2]);
              reach(keeper, [[-0.09, 1.1, -0.5], [0.09, 1.1, -0.5]]);
              keeper.updateWorldMatrix(true, true);
              keeper.userData.hands[0].getWorldPosition(handContact);
              keeper.userData.hands[1].getWorldPosition(otherHand);
              handContact.lerp(otherHand, 0.5);
              if (delivery.overthrow) {
                ball.position.set(...overthrowFrame(currentReturn, fieldTime).ball);
                if (fieldTime >= currentReturn.missAt) {
                  const { loose } = currentReturn.path;
                  const retrieve = chaseFrame([0, 0.05, 11], [loose[0], 0.05, loose[2]], fieldTime - currentReturn.missAt);
                  keeper.position.set(...retrieve.position);
                  keeper.rotation.y = retrieve.facing;
                  pose(keeper, state.motion && retrieve.moving ? Math.sin(retrieve.travelled * 2.9) * 0.7 : 0);
                  const gather = THREE.MathUtils.clamp((fieldTime - currentReturn.caughtAt + 650) / 650, 0, 1);
                  reach(keeper, [[-0.09, 0.25 + gather * 0.85, -0.3], [0.09, 0.25 + gather * 0.85, -0.3]]);
                  keeper.updateWorldMatrix(true, true);
                  keeper.userData.hands[0].getWorldPosition(handContact);
                  keeper.userData.hands[1].getWorldPosition(otherHand);
                  handContact.lerp(otherHand, 0.5);
                  if (retrieve.arrived) ball.position.lerp(handContact, gather);
                  ballInHand = retrieve.arrived && gather === 1;
                  host.dataset.returnStage = gather === 1 ? "retrieved" : "overthrow";
                }
              } else if (delivery.directHit) {
                const stumps = new THREE.Vector3(0, 0.7, 8.4);
                if (!safeHit) {
                  ball.position.copy(throwRelease).lerp(stumps, returning);
                  ball.position.y += Math.sin(returning * Math.PI) * 1.5;
                } else {
                  const rebound = THREE.MathUtils.clamp((fieldTime - currentReturn.hitAt) / 450, 0, 1);
                  ball.position.copy(stumps).lerp(handContact, rebound);
                  ball.position.y += Math.sin(rebound * Math.PI) * 0.3;
                  ballInHand = rebound === 1;
                  host.dataset.returnStage = "safe-hit";
                }
              } else {
                ball.position.copy(throwRelease).lerp(handContact, returning);
                ball.position.y += Math.sin(returning * Math.PI) * 2.3;
                ballInHand = returning === 1;
              }
              if (fieldTime >= currentReturn.caughtAt) host.dataset.keeperCatchGap = ball.position.distanceTo(handContact).toFixed(3);
              fielder.userData.arms[0].rotation.x -= Math.sin(Math.min(returning * 4, 1) * Math.PI) * 0.7;
            }
          }
          host.dataset.chaser = String(currentShot.fielderIndex);
          host.dataset.chasePosition = JSON.stringify(pursuit.position);
          host.dataset.chaseFacing = String(pursuit.facing);
          host.dataset.chaseSpeed = String(FIELDER_SPEED);
        }
      } else {
        battingPose(batter, bat, state.motion ? 0.035 * (1 + Math.sin(time * 0.004)) : 0, 0, 0, 0);
        delete host.dataset.bowlingReleased;
        delete host.dataset.bowlingHand;
      }
      if (dismissal) {
        const kind = delivery.dismissal;
        const fielder = kind === "caught" && delivery.fielderIndex === KEEPER_INDEX ? keeper : fielders[delivery.fielderIndex] || fielders[0];
        ball.position.set(...dismissal.ball);
        ball.visible = dismissal.ballVisible;
        batter.position.set(...dismissal.batter);
        nonStriker.position.set(...dismissal.runner);
        batter.position.x *= stance;
        nonStriker.position.x *= stance;
        if (kind === "lbw") ball.position.x *= stance;
        fielder.position.set(...dismissal.fielder);
        fielder.rotation.set(0, dismissal.fielderFacing, 0);
        pose(bowler, 0, dismissal.appeal || dismissal.celebrate);
        pose(keeper, 0, dismissal.appeal || dismissal.celebrate * 0.7);
        pose(umpire);
        umpire.userData.arms[1].rotation.x = -Math.PI * dismissal.signal;
        umpire.userData.elbows[1].rotation.x = 0;
        umpireFinger.visible = dismissal.signal > 0.5;
        batter.userData.head.rotation.x = progress > 0.6 ? 0.25 : 0;
        if (kind === "caught") {
          pose(fielder, state.motion && progress < 0.5 ? Math.sin(progress * 35) * 0.4 : 0);
          fielder.position.y = 0.05 + (state.motion ? Math.sin(Math.min(1, Math.max(0, (progress - 0.42) / 0.26)) * Math.PI) * 0.16 : 0);
          reach(fielder, [[-0.09, 1.25 + dismissal.catchReach * 0.85, -0.4], [0.09, 1.25 + dismissal.catchReach * 0.85, -0.4]]);
          if (progress >= 0.5) {
            fielder.updateWorldMatrix(true, true);
            fielder.userData.hands[0].getWorldPosition(handContact);
            fielder.userData.hands[1].getWorldPosition(otherHand);
            handContact.lerp(otherHand, 0.5);
            ball.position.lerp(handContact, THREE.MathUtils.smoothstep(progress, 0.5, 0.6));
            ballInHand = progress >= 0.6;
          }
          batter.rotation.y = -0.25 * stance + direction * dismissal.swing;
          reach(batter, [[0.05, 1.4 + dismissal.swing * 0.5, -0.4], [0.15, 1.45 + dismissal.swing * 0.5, -0.4]]);
        } else if (kind === "lbw") {
          batter.userData.legs[0].rotation.x = -0.32;
          batter.userData.knees[0].rotation.x = 0.42;
          batter.userData.torso.rotation.x = -0.12;
          reach(batter, [[-0.18, 1.15, -0.3], [-0.06, 1.23, -0.3]]);
          bat.rotation.x = -0.45;
        } else if (kind === "runout") {
          pose(batter, state.motion ? Math.sin(dismissal.run * Math.PI * 12) * (1 - dismissal.dive) : 0);
          pose(nonStriker, state.motion ? Math.sin(dismissal.run * Math.PI * 12 + Math.PI) : 0);
          batter.rotation.y = 0;
          nonStriker.rotation.y = Math.PI;
          batter.rotation.x = -dismissal.dive * 1.05;
          batter.position.y = 0.05 - dismissal.dive * 0.3;
          reach(batter, [[-0.2, 1.55, -0.55], [0.2, 1.55, -0.55]]);
          bat.rotation.x = -Math.PI / 2 * dismissal.dive;
          pose(fielder, state.motion && progress < 0.3 ? Math.sin(progress * 30) * 0.45 : 0);
          fielder.userData.torso.rotation.x = -Math.sin(Math.min(progress / 0.42, 1) * Math.PI) * 0.65;
          fielder.userData.arms[1].rotation.x = -Math.PI * dismissal.throwArm;
          fielder.userData.elbows[1].rotation.x = 0;
          reach(nonStriker, [[-0.2, 1.2, -0.45], [0.2, 1.3, -0.3]]);
        } else {
          batter.userData.head.rotation.y = -0.7 * Math.min(progress * 2, 1);
          batter.rotation.y = (-0.25 - progress * 0.6) * stance;
          if (dismissal.swing) {
            reach(batter, [[-0.18 + dismissal.swing * 0.3, 1.25 + dismissal.swing * 0.6, -0.43], [-0.06 + dismissal.swing * 0.3, 1.33 + dismissal.swing * 0.6, -0.43]]);
            bat.rotation.x = -dismissal.swing;
          }
        }
      }
      if (umpireSignal.kind === "no-ball") {
        umpire.userData.arms[1].rotation.set(0, 0, Math.PI / 2 * umpireSignal.amount);
        umpire.userData.elbows[1].rotation.set(0, 0, 0);
      } else if (umpireSignal.kind === "six") {
        umpire.userData.arms.forEach((arm) => { arm.rotation.set(-Math.PI * umpireSignal.amount, 0, 0); });
        umpire.userData.elbows.forEach((elbow) => { elbow.rotation.set(0, 0, 0); });
      } else if (umpireSignal.kind === "four") {
        const { amount, sweep } = umpireSignal;
        reach(umpire, [[-0.3, 0.98, 0], [0.3 + Math.cos(sweep) * 0.65 * amount, 0.98 + 0.54 * amount, -Math.sin(sweep) * 0.65 * amount]]);
      } else if (safeHit) {
        const signalTime = fieldTime - currentReturn.hitAt;
        umpire.userData.head.rotation.y = state.motion ? Math.sin(signalTime * 0.009) * 0.3 : -0.2;
        reach(umpire, [[-0.32, 1.15, -0.4], [0.32, 1.15, -0.4]]);
        umpireFinger.visible = false;
      }
      if (recovering) {
        if (!recoveryPoses) recoveryPoses = allPlayers.map((player) => {
          const rig = player.userData;
          const nodes = [rig.torso, rig.head, ...rig.arms, ...rig.elbows, ...rig.legs, ...rig.knees];
          return { position: player.position.toArray(), facing: player.rotation.y, rotation: player.quaternion.clone(), nodes, rotations: nodes.map((node) => node.quaternion.clone()) };
        });
        const recoveryTime = actionElapsed - recoveryStart;
        const blend = THREE.MathUtils.smoothstep(recoveryTime, 0, RECOVERY_MS * 0.12);
        const swapped = changesStrike(delivery);
        allPlayers.forEach((player, index) => {
          const previous = recoveryPoses[index];
          const destination = swapped && player === batter ? nonStriker : swapped && player === nonStriker ? batter : player;
          const home = destination.userData.home.toArray();
          const nextStance = swapped ? nonStriker.scale.x : stance;
          if (destination === batter || destination === nonStriker) home[0] *= stance * nextStance;
          const homeFacing = destination === batter ? STANCE_ANGLE * nextStance : destination.userData.homeFacing;
          const returning = recoveryFrame(previous.position, home, previous.facing, homeFacing, recoveryTime);
          pose(player, returning.stride);
          player.position.set(...returning.position);
          player.rotation.set(0, returning.facing, 0);
          player.quaternion.slerpQuaternions(previous.rotation, player.quaternion.clone(), blend);
          if (destination === batter && recoveryTime >= RECOVERY_MS * 0.85) battingPose(player, player === batter ? bat : runningBat, 0, 0, 0, 0);
          previous.nodes.forEach((node, nodeIndex) => node.quaternion.slerpQuaternions(previous.rotations[nodeIndex], node.quaternion.clone(), blend));
        });
        ball.visible = false;
        umpireFinger.visible = false;
      }
      const ballMoving = ball.visible && !ballInHand && ball.position.distanceToSquared(previousBallPosition) > 0.00000001;
      if (state.motion && ballMoving) {
        ball.rotation.x += delta * 8;
        ball.rotation.y += delta * 4;
      }
      previousBallPosition.copy(ball.position);
      host.dataset.ballHeld = String(ballInHand);
      host.dataset.ballSpin = ball.rotation.x.toFixed(4);
      bails.forEach((bail, index) => {
        const hit = dismissal?.brokenEnd === Math.floor(index / 2) || (safeHit || overthrowHit) && Math.floor(index / 2) === 1;
        const fall = safeHit || overthrowHit ? THREE.MathUtils.clamp((fieldTime - currentReturn.hitAt) / 650, 0, 1) : dismissal?.bails || 0;
        bail.position.set(bail.userData.homeX + (hit ? (index % 2 ? 1 : -1) * fall * 1.4 : 0),
          hit ? 0.99 + Math.sin(fall * Math.PI) * 1.5 - fall * 0.87 : 0.99, hit ? fall * 1.5 : 0);
        bail.rotation.z = Math.PI / 2 + (hit ? fall * Math.PI * 2 : 0);
      });
      trail.forEach((point, index) => {
        point.visible = state.motion && ballMoving && (inFlight || progress < 1);
        if (!point.visible || point.position.y < 0) point.position.copy(ball.position);
        else point.position.lerp(index ? trail[index - 1].position : ball.position, 0.5);
      });
      const brokenEnd = dismissal?.brokenEnd ?? (safeHit || overthrowHit ? 1 : null);
      wickets.forEach(({ lights }, end) => lights.forEach((light) => { light.material = brokenEnd === end ? flash : amber; }));
      host.dataset.brokenWicket = String(brokenEnd ?? "none");
      teamKits.you.color.set(state.teams.you.color);
      teamKits.computer.color.set(state.teams.computer.color);
      battingKit.color.copy(teamKits[state.batting].color);
      bowlingKit.color.copy(teamKits[state.batting === "you" ? "computer" : "you"].color);
      battingBadge(state.teams[state.batting]);
      bowlingBadge(state.teams[state.batting === "you" ? "computer" : "you"]);
      if (state.phase === "setup" || state.phase === "ready") {
        ball.visible = false;
      }
      const tossing = state.tossStage !== "none" && !state.ceremony;
      captains.forEach((captain, index) => {
        captain.visible = tossing;
        captain.position.copy(captain.userData.home);
        captain.rotation.set(0, index ? Math.PI / 3 : -Math.PI / 3, 0);
        pose(captain);
        captain.userData.head.rotation.x = state.tossStage === "flipping" ? -0.25 : 0.15;
      });
      coin.visible = tossing && ["flipping", "landed", "result"].includes(state.tossStage);
      coinFaces.forEach((face) => { face.visible = state.tossCoin != null; });
      host.dataset.coinFace = coin.visible && state.tossCoin != null ? state.tossCoin : "hidden";
      if (tossing) {
        allPlayers.forEach((player) => { player.visible = player === umpire; });
        umpire.position.set(0, 0.05, -0.6);
        umpire.rotation.set(0, Math.PI, 0);
        pose(umpire);
        reach(umpire, [[-0.2, 1.3, -0.5], [0.2, 1.3, -0.5]]);
        umpireFinger.visible = false;
        ball.visible = false;
        const tossElapsed = synchronizedElapsed(state.tossTiming?.startedAt, state.tossTiming?.serverOffset) ?? time - tossStarted;
        const handshakeElapsed = synchronizedElapsed(state.tossTiming?.stageStartedAt, state.tossTiming?.serverOffset) ?? time - tossStageStarted;
        const flight = state.tossStage === "flipping" && state.motion ? Math.min(tossElapsed / TOSS_MS, 1) : 1;
        host.dataset.tossProgress = flight.toFixed(3);
        const flip = state.tossStage === "flipping";
        const coinFrame = tossFrame(flight);
        coin.position.set(0, coinFrame.height, 0.65);
        coin.rotation.set(-Math.PI / 2 + (flip ? coinFrame.spin : 0), state.tossCoin === "tails" ? Math.PI : 0, 0);
        umpire.userData.arms[1].rotation.x -= flip ? Math.sin(flight * Math.PI) * 0.6 : 0;
        if (state.tossStage === "handshake" || state.tossStage === "complete") {
          shakeHands(captains, state.motion && state.tossStage === "handshake" ? Math.min(handshakeElapsed / HANDSHAKE_MS, 1) : 0.6);
          umpire.position.z = -1.8;
        }
      }
      if (cheering && !tossing) {
        ball.visible = false;
        const [x, z] = CHEER_STAGE_CENTRES[cheering === "you" ? 0 : 1];
        stage.position.set(x, 0, z);
        const team = state.teams[cheering];
        const sign = `${team.code}    /    ${delivery.wicket ? "WICKET" : delivery.runs === 6 ? "SIX" : "FOUR"}`;
        if (sign !== lastSign) {
          lastSign = sign;
          cheerKit.color.set(team.color);
          pomKit.color.set(team.color);
          pomKit.emissive.set(team.color);
          const ctx = stageSign.getContext("2d");
          ctx.fillStyle = team.color;
          ctx.fillRect(0, 0, 1024, 128);
          ctx.fillStyle = "#061126a6";
          ctx.fillRect(0, 0, 1024, 128);
          ctx.textAlign = "center";
          ctx.font = "italic 900 96px sans-serif";
          ctx.fillStyle = "#fff";
          ctx.fillText(sign, 512, 99, 930);
          signTexture.needsUpdate = true;
        }
        dancers.forEach((dancer, index) => {
          const { hands, sway, twist, jump, bend, spread, shake, step } = cheerPose(index, routine, delivery.wicket, delivery.runs);
          const rig = dancer.userData;
          pose(dancer);
          const dip = 0.883 * (1 - Math.cos(bend) * Math.cos(spread));
          dancer.position.set((index - 1.5) * 1.7 + sway, 0.64 - dancer.scale.y * (0.043 + dip) + jump, index % 3 ? 0.34 : -0.12);
          dancer.rotation.y = Math.PI + twist;
          rig.torso.rotation.set(-bend * 0.22, -twist * 0.5, sway);
          rig.head.rotation.set(0.06 + jump * 0.3, -twist, -sway);
          rig.head.userData.tail.rotation.set(-jump * 1.7, 0, twist * 2 + shake * 0.2);
          rig.legs.forEach((leg, i) => {
            const outward = i ? 1 : -1;
            const lift = Math.max(0, step * outward);
            leg.rotation.set(bend + 0.62 * lift, 0, spread * outward);
            rig.knees[i].rotation.x = -2 * bend - lift;
            rig.feet[i].rotation.set(bend - jump + 0.22 * lift, -0.12 * outward, -spread * outward);
            rig.hands[i].rotation.z = shake * outward;
          });
          reach(dancer, hands);
        });
      }
      if (state.ceremony) {
        allPlayers.forEach((player) => { player.visible = false; });
        coin.visible = ball.visible = false;
        umpire.position.set(2.2, 0.05, -1.5);
        umpire.rotation.set(0, Math.PI, 0);
        pose(umpire);
        umpireFinger.visible = false;
        const ceremonyTime = state.motion ? ceremonyElapsed : state.ceremony === "victory" ? 7400 : POST_MATCH_MS / 2;
        if (state.ceremony === "victory") {
          squads.forEach((team, teamIndex) => team.forEach((player, index) => {
            const reaction = victoryFrame(index, teamIndex, state.winner, ceremonyTime);
            player.visible = true;
            player.position.set(...reaction.position);
            player.rotation.set(0, reaction.facing, 0);
            pose(player, state.motion ? reaction.stride : 0, reaction.celebration);
            player.position.y = state.motion ? reaction.position[1] : 0.05;
            if (reaction.won) {
              player.userData.elbows.forEach((elbow, armIndex) => { elbow.rotation.x -= reaction.celebration * (0.25 + (index + armIndex) % 3 * 0.1); });
              player.userData.head.rotation.y = state.motion ? Math.sin(ceremonyTime * 0.0018 + index) * 0.12 : 0;
            }
            if (reaction.sad) {
              player.userData.head.rotation.x = -0.32;
              player.userData.torso.rotation.x = -0.12;
              player.userData.arms.forEach((arm) => { arm.rotation.z *= 0.2; });
            }
          }));
          host.dataset.victoryStage = victoryFrame(0, 0, state.winner, ceremonyTime).stage;
        } else if (state.ceremony === "handshakes") {
          squads.forEach((team, teamIndex) => team.forEach((player, index) => {
            const line = handshakeLineFrame(index, teamIndex, ceremonyTime);
            player.visible = true;
            player.position.set(...line.position).add(ceremonyOrigin);
            player.rotation.set(0, line.partner !== null ? teamIndex ? Math.PI / 2 : -Math.PI / 2 : line.facing, 0);
            pose(player, state.motion && line.walking ? Math.sin(line.beat * Math.PI * 2) * 0.45 : 0);
            if (line.partner !== null) {
              const contact = [ceremonyOrigin.x, 1.36 + (state.motion ? Math.sin(line.beat * 32) * 0.025 : 0), line.position[2] + ceremonyOrigin.z];
              const resting = player.localToWorld(new THREE.Vector3(0.36, 1.03, 0)).toArray();
              reachWorld(player, [contact, resting]);
              player.userData.head.rotation.x = 0.05;
            }
          }));
        } else {
          const winners = state.awardTeams.split(",").filter(Boolean);
          const winnerIndex = state.motion ? Math.min(winners.length - 1, Math.floor(ceremonyTime / 6500)) : winners.length - 1;
          const awardTime = state.motion ? ceremonyTime - winnerIndex * 6500 : 6000;
          const award = awardFrame(awardTime);
          const recipient = captains[winners[winnerIndex] === "you" ? 0 : 1];
          presenter.visible = recipient.visible = true;
          presenter.position.set(award.presenterX, 0.05, 0).add(ceremonyOrigin);
          recipient.position.set(award.recipientX, 0.05, 0).add(ceremonyOrigin);
          presenter.rotation.set(0, Math.PI / 2 + award.lift * Math.PI / 2, 0);
          recipient.rotation.set(0, -Math.PI / 2 - award.lift * Math.PI / 2, 0);
          pose(presenter, award.stage === "approach" ? Math.sin(awardTime * 0.009) * 0.35 : 0);
          pose(recipient, award.stage === "approach" ? -Math.sin(awardTime * 0.009) * 0.35 : 0);
          const trophy = trophies[0];
          trophy.visible = true;
          const holder = award.owner === "presenter" ? presenter : recipient;
          const height = award.owner === "presenter" ? 1.35 : 1.3 + award.lift * 0.65;
          const forward = award.owner === "presenter" ? -0.35 - award.offer * 0.17 : -0.52;
          holder.updateWorldMatrix(true, false);
          const grips = [-0.16, 0.16].map((offset) => holder.localToWorld(new THREE.Vector3(offset, height, forward)).toArray());
          holdTrophy(holder, trophy, grips);
          const receiving = award.offer > 0.65 && award.lift < 0.12;
          if (receiving) reachWorld(holder === presenter ? recipient : presenter, [...grips].reverse());
          if (receiving) {
            presenter.updateWorldMatrix(true, true);
            recipient.updateWorldMatrix(true, true);
            presenter.userData.hands[0].getWorldPosition(handContact);
            recipient.userData.hands[1].getWorldPosition(otherHand);
            host.dataset.handoverGap = handContact.distanceTo(otherHand).toFixed(3);
          } else delete host.dataset.handoverGap;
          host.dataset.trophyOwner = award.owner;
          host.dataset.awardStage = award.stage;
          host.dataset.presenter = "black-suit";
          host.dataset.awardRecipient = winners[winnerIndex];
        }
      }
      if (tossing || cheering || recovering || state.ceremony) trail.forEach((point) => { point.visible = false; });
      const pitchView = state.cameraView === "pitch";
      const helmetView = state.cameraView === "helmet";
      const director = state.cameraView === "director";
      const drift = state.motion ? Math.sin(time * 0.00016) * 0.4 + pointer.x * 0.4 : 0;
      const landing = chase && pitchPoint(state.bowlingLength, delivery?.shot, hand, plan);
      pitchMarkerGroup.visible = Boolean(landing && state.phase === "playing" && (!delivery || (inFlight && ball.position.z < landing[2])));
      if (landing) pitchMarkerGroup.position.set(landing[0], 0.095, landing[2]);
      const pulse = state.motion ? 1 + Math.sin(time * 0.006) * 0.12 : 1;
      markerRing.scale.set(pulse, pulse, 1);

      let cameraShot = "AERIAL / WIDE";
      let fieldOfView = 43;
      cameraTarget.set(compact ? 32 : 33, compact ? 47 : 32, compact ? 56 : 42);
      lookTarget.set(0, 0, 0);
      helmetRig.visible = false;
      wickets[1].group.visible = true;
      if (chase && !state.ceremony && (helmetView || state.cameraView === "chase")) {
        const follow = state.motion && delivery && !inFlight && fieldTime > (leaving ? 140 : 320) && (delivery.wicket || delivery.runs || leaving);
        helmetRig.visible = helmetView && !follow;
        helmetRig.scale.x = -stance;
        helmetBlade.scale.x = helmetRig.scale.x;
        // The close lens sits between the striker and keeper, inside the keeper's crouching space.
        keeper.visible = !helmetRig.visible;
        wickets[1].group.visible = !helmetRig.visible;
        if (follow && dismissal) {
          cameraTarget.set(...dismissal.camera);
          lookTarget.set(...dismissal.look);
          cameraShot = dismissal.shot;
          if (delivery.dismissal === "caught" && dismissal.stage === "flight") {
            const track = 1 - THREE.MathUtils.smoothstep(progress, 0.34, 0.6);
            cameraTarget.y += 5 * track;
            lookTarget.lerp(ball.position, track);
          }
        } else if (follow && leaving) {
          cameraTarget.set(-3.4 * stance, 1.9, 4.6);
          lookTarget.set(-0.3 * stance, 1.1, 9);
          cameraShot = "KEEPER / TAKEN";
        } else if (follow && boundary) {
          const { x, y, z } = ball.position;
          cameraTarget.set(x * 0.55 - direction * 6, 4 + y * 0.35, 9 + (z - 7) * 0.28);
          lookTarget.set(x, Math.max(y, 0.95), z);
          cameraShot = "ROPE / TRACKING";
        } else if (follow) {
          cameraTarget.set(-direction * (compact ? 22 : 15), compact ? 19 : 12, 17);
          lookTarget.set(ball.position.x * 0.52, 0.8, ball.position.z * 0.48);
          cameraShot = "INFIELD / RUNNING";
        } else if (helmetView) {
          // Look down the pitch from the striker's end. Track the ball vertically into the stroke.
          batter.visible = false;
          cameraShot = "HELMET / AT THE CREASE";
          fieldOfView = compact ? 62 : 54;
          cameraTarget.set(drift * 0.045, 1.93, 10.65);
          const rest = state.bowlingLength === "yorker" ? 0.165 : 0.104;
          const focus = inFlight ? THREE.MathUtils.smoothstep(approach, 0.42, 0.64)
            : delivery ? 1 - THREE.MathUtils.smoothstep(fieldTime, 0, 300) : 0;
          const height = inFlight ? ball.position.y : bowlingFrame(1, state.bowlingLength).ball[1];
          const distance = cameraTarget.z - (inFlight ? ball.position.z : BATTER_HOME[2]);
          const slope = THREE.MathUtils.lerp(rest, (cameraTarget.y - height) / distance - 0.055, focus);
          lookTarget.set(0, cameraTarget.y - slope * 10, cameraTarget.z - 10);
          const lift = inFlight ? THREE.MathUtils.smoothstep(approach, 0.14, 0.72) : 0;
          const swing = !state.motion || !delivery || leaving ? 0 : inFlight ? THREE.MathUtils.smoothstep(approach, 0.86, 1) : 1;
          const power = delivery?.shot === "loft" ? 1 : delivery?.shot === "attack" ? 0.77 : delivery?.shot === "rotate" ? 0.45 : 0.15;
          const finish = swing * power * THREE.MathUtils.smoothstep(fieldTime, 0, 300);
          const scale = Math.min(0.96, camera.aspect * 0.68 + 0.16);
          const readyX = Math.min(1.17, camera.aspect * 0.68);
          helmetBat.scale.setScalar(scale);
          const guard = compact ? -0.27 : -0.72;
          helmetBat.position.set(THREE.MathUtils.lerp(readyX, 0.68 * scale, swing) - finish * scale,
            THREE.MathUtils.lerp((compact ? -0.28 : -0.095) + lift * 0.09, -0.07 - scale * 0.19, swing) + finish * 0.46, -1.61);
          helmetBat.rotation.set(0.7 * (1 - swing), 0.14 - swing * 0.18, THREE.MathUtils.lerp(guard + lift * 0.42, -1.84, swing) - finish * 0.8);
          helmetBat.updateMatrix();
          helmetArms.forEach(({ arm, wrist }, index) => {
            handContact.set(index ? -0.078 : 0.078, -index * BAT_HAND_SPACING, 0).applyMatrix4(helmetBat.matrix);
            elbowPoint.set(readyX * (index ? 0.55 : 1.2), -0.95, -0.54);
            arm.position.lerpVectors(handContact, elbowPoint, 0.5);
            arm.scale.set(scale, handContact.distanceTo(elbowPoint), scale);
            arm.quaternion.setFromUnitVectors(down, limbDirection.subVectors(elbowPoint, handContact).normalize());
            wrist.material = batter.userData.skinMaterial;
          });
        } else {
          fieldOfView = compact ? 42 : 32;
          cameraTarget.set(-4.6, 5.35, -24.5);
          lookTarget.set(0, 1.1, 2.5);
          cameraShot = "BROADCAST / END ON";
        }
      } else if (pitchView || director) {
        cameraTarget.set(pitchView ? 4 : -2 + drift, compact ? 7 : 5.5, pitchView ? 25 : -28);
        lookTarget.set(0, 1, pitchView ? -2 : 3);
        cameraShot = pitchView ? "CREASE / FIXED" : "END ON / LIVE";
        if (director && !inFlight && delivery && !recovering) {
          if (delivery.wicket) {
            cameraTarget.set(...dismissal.camera);
            lookTarget.set(...dismissal.look);
            if (compact) cameraTarget.addScaledVector(cameraTarget.clone().sub(lookTarget), 0.35);
            cameraShot = dismissal.shot;
          } else {
            cameraTarget.set(direction * (compact ? 20 : 23), delivery.runs === 6 ? 20 : 13, 25);
            lookTarget.set(ball.position.x * 0.55, Math.max(1, ball.position.y * 0.6), ball.position.z * 0.5);
            cameraShot = boundary ? "BOUNDARY / TRACKING" : "BETWEEN WICKETS / RUNNING";
            if (boundary && currentShot) {
              cameraTarget.set(direction * (compact ? 34 : 27), delivery.runs === 6 ? 26 : 22, 13);
              lookTarget.set(currentShot.target[0] * 0.42, delivery.runs === 6 ? 5 : 0.7, currentShot.target[2] * 0.42);
              cameraShot = `BOUNDARY / ${currentShot.sector.toUpperCase()}`;
            }
            if (!boundary) {
              cameraTarget.set(compact ? 23 : 19, compact ? 20 : 12, 16);
              lookTarget.set(0, 0.8, 0);
            }
          }
        }
      }
      if (director && (state.phase === "setup" || chase && !delivery) && !tossing && !state.ceremony) {
        if (camera.aspect < 0.7) fieldOfView = 48;
        cameraTarget.set((compact ? -3.1 : -2.25) * stance, 1.65, compact ? 1.85 : 2.95);
        lookTarget.set(0.3 * stance, 1.02, 7.3);
        cameraShot = "AT THE CREASE / PLAYER VIEW";
      }
      if (tossing) {
        cameraTarget.set(4, 4.3, 8);
        lookTarget.set(0, 1.7, 0);
        if (compact) cameraTarget.addScaledVector(cameraTarget.clone().sub(lookTarget), 0.3);
        cameraShot = state.tossStage === "flipping" ? "TOSS / COIN IN FLIGHT" : "TOSS / CAPTAINS";
        if (["landed", "result"].includes(state.tossStage)) {
          cameraTarget.set(0, compact ? 2.2 : 1.9, 1.35);
          lookTarget.set(0, 0.11, 0.65);
          cameraShot = "TOSS / ON THE GROUND";
        }
        if (state.tossStage === "handshake") cameraShot = "TOSS / CAPTAINS HANDSHAKE";
      }
      if (!tossing && !state.ceremony && !recovering && director && (umpireSignal.kind || safeHit || delivery?.overthrow && !inFlight)) {
        const umpireView = umpireSignal.kind || safeHit && fieldTime > currentReturn.hitAt + 550;
        cameraTarget.set(umpireView ? 0.5 : compact ? 23 : 18, umpireView ? 2.7 : compact ? 21 : 12, umpireView ? -5.9 : 23);
        lookTarget.set(0, umpireView ? 1.6 : 1, umpireView ? UMPIRE_HOME[2] : 4);
        if (umpireView && compact) cameraTarget.addScaledVector(cameraTarget.clone().sub(lookTarget), 0.35);
        cameraShot = umpireSignal.kind ? `UMPIRE / ${umpireSignal.kind.replace("-", " ").toUpperCase()}` : safeHit ? umpireView ? "UMPIRE / NOT OUT" : "DIRECT HIT / SAFE" : "OVERTHROW / EXTRA RUNS";
      }
      if (cheering && !tossing) {
        const [positionX, positionZ] = CHEER_STAGE_CENTRES[cheering === "you" ? 0 : 1];
        fieldOfView = 36;
        const distance = Math.max(7.6, 12.9 / camera.aspect);
        cameraTarget.set(positionX + (routine - 0.5) * 1.05, 2.15 + routine * 0.35, positionZ + distance + (1 - routine) * 0.4);
        lookTarget.set(positionX, 1.94, positionZ);
        cameraShot = `${state.teams[cheering].code} / ${delivery.wicket ? "WICKET" : "BOUNDARY"} STAGE`;
      }
      if (state.ceremony) {
        cameraTarget.set(state.ceremony === "award" ? 1.4 : 8, state.ceremony === "award" ? 3.2 : 7, state.ceremony === "award" ? 8 : 15);
        lookTarget.set(0, 1.2, 0);
        cameraTarget.add(ceremonyOrigin);
        lookTarget.add(ceremonyOrigin);
        if (compact) cameraTarget.addScaledVector(cameraTarget.clone().sub(lookTarget), 0.25);
        cameraShot = state.ceremony === "award" ? "PRESENTATION / MAN OF THE MATCH" : "FULL TIME / TEAM HANDSHAKES";
        if (state.ceremony === "victory") {
          const assemble = THREE.MathUtils.smoothstep(ceremonyElapsed, 9000, VICTORY_MS);
          cameraTarget.lerp(new THREE.Vector3(compact ? 36 : 32, compact ? 32 : 24, compact ? 46 : 38), 1 - assemble);
          lookTarget.lerp(new THREE.Vector3(15, state.winner === "tie" ? 1.2 : 8, 1), 1 - assemble);
          cameraShot = state.winner === "tie" ? "FULL TIME / HONOURS EVEN" : "FULL TIME / WINNING XI";
        }
      }
      lightTowers.forEach((tower) => { tower.visible = !state.ceremony && (pitchView || director || !tower.userData.nearSide); });
      fireworks.visible = state.ceremony === "victory" && state.winner !== "tie" && state.motion && ceremonyElapsed < 9000;
      let litSparks = 0;
      if (fireworks.visible) {
        for (let spark = 0; spark < sparkCount; spark++) {
          const burst = Math.floor(spark / 192);
          const particle = Math.floor(spark % 192 / 3);
          const tail = spark % 3;
          const age = (ceremonyElapsed - 700 - burst * 1700) / 1000 - tail * 0.055;
          const launched = age >= 0 && age < 0.7;
          const exploded = age >= 0.7 && age < 2.9;
          const flight = Math.max(0, age - 0.7);
          const vertical = 1 - 2 * (particle + 0.5) / 64;
          const radial = Math.sqrt(1 - vertical * vertical);
          const angle = particle * 2.3999632297;
          const originX = -3 + burst % 3 * 14;
          const originZ = -37 - burst % 2 * 3;
          const height = 16 + burst % 2 * 3;
          const visible = exploded || launched && particle === 0;
          const fade = visible ? (1 - Math.max(0, flight) / 2.2) * (1 - tail * 0.28) * 2.5 : 0;
          sparkPositions[spark * 3] = originX + (exploded ? Math.cos(angle) * radial * 4 * flight : 0);
          sparkPositions[spark * 3 + 1] = launched ? 1 + age / 0.7 * (height - 1) : height + vertical * 4 * flight - 1.25 * flight * flight;
          sparkPositions[spark * 3 + 2] = originZ + (exploded ? Math.sin(angle) * radial * 4 * flight : 0);
          sparkColors[spark * 3] = fade * (burst % 2 ? 0.35 : 1);
          sparkColors[spark * 3 + 1] = fade * (burst % 2 ? 0.8 : 0.65);
          sparkColors[spark * 3 + 2] = fade * (burst % 2 ? 1 : 0.2);
          if (visible) litSparks++;
        }
        sparkGeometry.attributes.position.needsUpdate = true;
        sparkGeometry.attributes.color.needsUpdate = true;
      }
      host.dataset.fireworks = String(litSparks);
      const cut = onStage !== Boolean(cheering) || (chase || director || tossing || state.ceremony) && cameraShot !== previousShot && cameraShot !== "TOSS / ON THE GROUND" && !recovering;
      onStage = Boolean(cheering);
      previousShot = cameraShot;
      if (camera.fov !== fieldOfView) {
        camera.fov = fieldOfView;
        camera.updateProjectionMatrix();
      }
      const smoothing = state.motion && frame > 0 && !cut && !helmetView ? 1 - Math.exp(-delta * (chase ? 18 : 5)) : 1;
      camera.position.lerp(cameraTarget, smoothing);
      cameraLook.lerp(lookTarget, smoothing);
      camera.lookAt(cameraLook);
      tracker.visible = chase && ball.visible && !ballInHand;
      if (tracker.visible) {
        tracker.position.copy(ball.position);
        tracker.scale.setScalar(Math.max(0.24, camera.position.distanceTo(ball.position) * (inFlight ? 0.062 : 0.033)));
      }
      ballShadow.visible = ball.visible && !ballInHand && Math.hypot(ball.position.x, ball.position.z / 0.86) < 31.2;
      if (ballShadow.visible) {
        ballShadow.position.set(ball.position.x, 0.094, ball.position.z);
        ballShadow.scale.setScalar(0.32 + ball.position.y * 0.09);
        shadowInk.opacity = 0.8 / (1 + ball.position.y * 0.32);
      }
      host.dataset.shot = cameraShot;
      host.dataset.battingHand = hand;
      host.dataset.batterX = batter.position.x.toFixed(3);
      host.dataset.dismissal = dismissal ? delivery.dismissal : "none";
      host.dataset.stage = recovering ? "resetting" : dismissal?.stage || (inFlight ? "delivery" : delivery ? "outcome" : "ready");
      host.dataset.runsCompleted = String(battingRun?.completed || 0);
      host.dataset.fielder = dismissal ? String(delivery.fielderIndex) : "none";
      host.dataset.toss = state.tossStage;
      host.dataset.cheering = cheering || "none";
      host.dataset.ceremony = state.ceremony || "none";
      host.dataset.teams = `${teamKits.you.color.getHexString()},${teamKits.computer.color.getHexString()}`;
      host.dataset.battingKit = battingKit.color.getHexString();
      host.dataset.bowlingKit = bowlingKit.color.getHexString();
      host.dataset.umpireKit = umpireKit.color.getHexString();
      host.dataset.coinHeight = coin.position.y.toFixed(2);
      host.dataset.squadPlayers = String(squads.flat().filter((player) => player.visible).length);
      host.dataset.presenterVisible = String(presenter.visible);
      host.dataset.umpireVisible = String(umpire.visible);
      host.dataset.shotSector = !inFlight && delivery && currentShot?.sector || "none";
      host.dataset.shotTarget = !inFlight && delivery && currentShot ? JSON.stringify(currentShot.target) : "none";
      host.dataset.ceremonyOrigin = state.ceremony ? JSON.stringify(CEREMONY_ORIGIN) : "none";
      host.dataset.ceremonyPlayerPositions = state.ceremony ? JSON.stringify(squads.flat().filter((player) => player.visible).map((player) => player.position.toArray())) : "[]";
      host.dataset.movingFielders = delivery && currentShot?.chase && !inFlight && !state.ceremony ? "1" : "0";
      host.dataset.playerPositions = JSON.stringify(allPlayers.map((player) => player.position.toArray()));
      host.dataset.striker = String(striker);
      host.dataset.playerFacings = JSON.stringify(allPlayers.map((player) => {
        facingDirection.set(0, 0, 1).applyQuaternion(player.quaternion);
        return Math.atan2(facingDirection.x, facingDirection.z);
      }));
      host.dataset.ballPosition = JSON.stringify(ball.position.toArray());
      host.dataset.ceremonyElapsed = String(Math.round(ceremonyElapsed));
      host.dataset.presentationElapsed = String(Math.round(actionElapsed));
      host.dataset.winner = state.winner;
      if (state.ceremony === "handshakes") {
        const line = handshakeLineFrame(5, 0, state.motion ? ceremonyElapsed : POST_MATCH_MS / 2);
        if (line.partner !== null) {
          squads[0][5].updateWorldMatrix(true, true);
          squads[1][line.partner].updateWorldMatrix(true, true);
          squads[0][5].userData.hands[0].getWorldPosition(handContact);
          squads[1][line.partner].userData.hands[0].getWorldPosition(otherHand);
          host.dataset.lineContactGap = handContact.distanceTo(otherHand).toFixed(3);
        } else delete host.dataset.lineContactGap;
      }
      if (state.tossStage === "handshake" || state.tossStage === "complete") {
        captains.forEach((captain) => captain.updateWorldMatrix(true, true));
        captains[0].userData.hands[0].getWorldPosition(handContact);
        captains[1].userData.hands[0].getWorldPosition(otherHand);
        host.dataset.handshakeGap = handContact.distanceTo(otherHand).toFixed(3);
      } else delete host.dataset.handshakeGap;
      if (cheering) camera.updateMatrixWorld();
      scenePass.scene = cheering ? cheerScene : scene;
      composer.render();
      const complete = playback ? playback.complete : actionElapsed >= currentPresentationMs;
      if (running && !document.hidden && state.motion && !inFlight && delivery && !state.ceremony && complete && completedDelivery !== delivery) {
        completedDelivery = delivery;
        state.onPresentationComplete?.(delivery);
      }
      const ceremonyDuration = state.ceremony === "victory" ? VICTORY_MS : state.ceremony === "handshakes" ? POST_MATCH_MS : Infinity;
      if (running && !document.hidden && state.motion && ceremonyElapsed >= ceremonyDuration && completedCeremony !== state.ceremony) {
        completedCeremony = state.ceremony;
        state.onCeremonyComplete?.(state.ceremony);
      }
      frame++;
      host.dataset.frame = String(frame);
    }

    function resize() {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      composer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      sized = true;
      if (running && !document.hidden && !loopActive) render();
    }
    function syncLoop() {
      running = stateRef.current.active;
      const nextLoop = running && stateRef.current.motion && !document.hidden && !lost;
      if (nextLoop !== loopActive) {
        if (nextLoop) lastTime = performance.now();
        loopActive = nextLoop;
        renderer.setAnimationLoop(nextLoop ? render : null);
      }
      if (running && !document.hidden && !loopActive) render();
    }
    function contextLost(event) {
      event.preventDefault();
      lost = true;
      loopActive = false;
      renderer.setAnimationLoop(null);
      setUnavailable(true);
    }
    function contextRestored() {
      lost = false;
      setUnavailable(false);
      syncLoop();
    }
    function pointerMove(event) {
      const bounds = host.getBoundingClientRect();
      pointer.x = (event.clientX - bounds.left) / bounds.width - 0.5;
    }
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    host.addEventListener("pointermove", pointerMove);
    renderer.domElement.addEventListener("webglcontextlost", contextLost);
    renderer.domElement.addEventListener("webglcontextrestored", contextRestored);
    document.addEventListener("visibilitychange", syncLoop);
    engineRef.current = syncLoop;
    syncLoop();
    return () => {
      renderer.setAnimationLoop(null);
      engineRef.current = null;
      observer.disconnect();
      host.removeEventListener("pointermove", pointerMove);
      renderer.domElement.removeEventListener("webglcontextlost", contextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", contextRestored);
      document.removeEventListener("visibilitychange", syncLoop);
      resources.forEach((resource) => resource.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [chase, venue]);

  useEffect(() => {
    // Wait until the host is ready to paint. A cancelled mount should not allocate a WebGL context.
    let dispose;
    const start = window.requestAnimationFrame(() => { dispose = createArena(); });
    return () => {
      window.cancelAnimationFrame(start);
      dispose?.();
    };
  }, [createArena]);

  return <div className="cricket-scene" ref={hostRef} data-venue={venue} data-renderer={unavailable ? "fallback" : "threejs"}>
    {unavailable && <div className="arena-fallback" role="status"><span className="fallback-crease" />3D view unavailable. The match is still in play.</div>}
  </div>;
}