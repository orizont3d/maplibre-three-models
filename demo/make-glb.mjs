// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// Builds the demo's windmill.glb from code (an asset of this repo: no third-party model, nothing to license),
// with a "spin" animation of its rotor. Run before the demo starts or builds.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

// Node has no FileReader; GLTFExporter needs one to write binaries.
globalThis.FileReader ??= class {
  result = null;
  onloadend = null;
  readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); }
  readAsDataURL(b) { b.arrayBuffer().then((r) => { this.result = `data:${b.type || 'application/octet-stream'};base64,${Buffer.from(r).toString('base64')}`; this.onloadend?.(); }); }
};

const white = new THREE.MeshStandardMaterial({ color: '#e9e4da', roughness: 0.9 });
const roof = new THREE.MeshStandardMaterial({ color: '#7a4a35', roughness: 0.8 });
const sail = new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: 0.7, side: THREE.DoubleSide });
const wood = new THREE.MeshStandardMaterial({ color: '#5b4636', roughness: 0.9 });

const scene = new THREE.Scene();
const mill = new THREE.Group();
mill.name = 'windmill';
scene.add(mill);

// Y-up, meters, front on +Z (glTF's conventions).
const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.2, 12, 16).translate(0, 6, 0), white);
tower.name = 'tower';
const cap = new THREE.Mesh(new THREE.ConeGeometry(2.9, 3, 16).translate(0, 13.5, 0), roof);
cap.name = 'cap';
const door = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.2, 0.3).translate(0, 1.1, 3.0), wood);
door.name = 'door';
const rotor = new THREE.Group();
rotor.name = 'rotor';
rotor.position.set(0, 12, 2.6);
const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 12).rotateX(Math.PI / 2), wood);
hub.name = 'hub';
rotor.add(hub);
for (let i = 0; i < 4; i++) {
  const arm = new THREE.Group();
  arm.name = `arm-${i}`;
  arm.rotation.z = (i * Math.PI) / 2;
  const spar = new THREE.Mesh(new THREE.BoxGeometry(0.3, 9, 0.3).translate(0, 4.8, 0.3), wood);
  spar.name = `spar-${i}`;
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 7).translate(1.1, 5.5, 0.35), sail);
  cloth.name = `sail-${i}`;
  arm.add(spar, cloth);
  rotor.add(arm);
}
mill.add(tower, cap, door, rotor);

// One turn of the rotor about its own axis (+Z) every 8 s, in quarter turns so the slerp goes the right way.
const times = [0, 2, 4, 6, 8];
const values = [];
const q = new THREE.Quaternion();
for (let i = 0; i < times.length; i++) {
  q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), (-i * Math.PI) / 2);
  values.push(q.x, q.y, q.z, q.w);
}
const spin = new THREE.AnimationClip('spin', 8, [new THREE.QuaternionKeyframeTrack('rotor.quaternion', times, values)]);

const glb = await new GLTFExporter().parseAsync(scene, { binary: true, animations: [spin] });
const out = join(dirname(fileURLToPath(import.meta.url)), 'public', 'windmill.glb');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.from(glb));
console.log(`windmill.glb: ${glb.byteLength} bytes`);
