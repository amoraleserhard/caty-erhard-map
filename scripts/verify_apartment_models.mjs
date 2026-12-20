/**
 * Run from the project root with node scripts/verify_apartment_models.mjs.
 * Validate the shipped, compressed geometry, independently of the Blender scene.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Box3, Raycaster, Texture, Triangle, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const plans = JSON.parse(readFileSync('src/data/apartmentPlans.json', 'utf8'));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
// Node has no browser image decoder. Check the files separately and skip only
// bitmap upload, keeping all compressed streams and node transforms intact.
globalThis.self = globalThis;
loader.register(() => ({ name: 'EXT_texture_webp', loadTexture: async () => new Texture() }));
let totalPhotos = 0;
let totalRooms = 0;
let clearance = Infinity;
const textures = new Set();
for (const [id, plan] of Object.entries(plans)) {
  const photos = Object.values(plan.rooms).flatMap(room => room.photos).sort((a,b) => a-b);
  const originals = readdirSync('public/assets/listings/' + id)
    .filter(file => /^\d+\.webp$/.test(file)).map(file => parseInt(file, 10)).sort((a,b) => a-b);
  assert.deepEqual(photos, originals, id + ' must assign every listing image once');
  totalPhotos += photos.length;
  const raw = readFileSync('public/models/' + id + '-3d.glb');
  const json = JSON.parse(raw.toString('utf8', 20, 20 + raw.readUInt32LE(12)));
  for (const image of json.images) {
    assert.match(image.uri, /^finishes\/[a-z0-9-]+\.webp$/);
    if (textures.has(image.uri)) continue;
    const file = readFileSync('public/models/' + image.uri);
    assert.equal(file.toString('ascii', 8, 12), 'WEBP', image.uri);
    textures.add(image.uri);
  }
  for (const mesh of json.meshes) for (const prim of mesh.primitives) {
    // Normalized UVs without a matching texture transform break metre-scale repeats.
    assert.equal(json.accessors[prim.attributes.TEXCOORD_0].componentType, 5126, id + ' finish UVs');
    if (json.materials[prim.material].occlusionTexture) assert.ok('TEXCOORD_1' in prim.attributes, id);
  }
  const { scene } = await loader.parseAsync(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), '');
  scene.updateMatrixWorld(true);
  const lid = scene.getObjectByName('RoofCutawayGroup');
  assert.ok(lid && lid.children.length, id + ' missing roof');
  const box = new Box3().setFromObject(scene, true);
  assert.ok(Math.abs(box.min.y + .42) < .001, id + ' mounting datum');
  const eyes = Object.entries(plan.rooms).map(([key, room]) => {
    const eye = new Vector3(...room.fpPosition);
    assert.equal(eye.y, 1.65, id + '/' + key);
    const down = new Raycaster(eye, new Vector3(0,-1,0)).intersectObject(scene)[0];
    assert.ok(down && Math.abs(down.point.y) < .07, id + '/' + key + ' floor');
    const gaze = new Vector3(...room.fpTarget).sub(eye).normalize();
    const hit = new Raycaster(eye, gaze).intersectObject(scene)[0];
    assert.ok(!hit || hit.distance > 1, id + '/' + key + ' blocked view');
    return eye;
  });
  const triangle = new Triangle(), closest = new Vector3();
  let gap = Infinity;
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    const { index, attributes } = mesh.geometry;
    for (let i = 0; i < index.count; i += 3) {
      triangle.a.fromBufferAttribute(attributes.position, index.getX(i)).applyMatrix4(mesh.matrixWorld);
      triangle.b.fromBufferAttribute(attributes.position, index.getX(i+1)).applyMatrix4(mesh.matrixWorld);
      triangle.c.fromBufferAttribute(attributes.position, index.getX(i+2)).applyMatrix4(mesh.matrixWorld);
      for (const eye of eyes) gap = Math.min(gap, triangle.closestPointToPoint(eye, closest).distanceTo(eye));
    }
  });
  assert.ok(gap > .6, id + ' insufficient eye clearance');
  clearance = Math.min(clearance, gap);
  totalRooms += eyes.length;
}
assert.equal(Object.keys(plans).length, 9);
console.log('Verified 9 roofs,', totalRooms, 'eyes,', totalPhotos, 'image mappings and', textures.size,
  'texture files. Minimum eye clearance', clearance.toFixed(3), 'm.');
