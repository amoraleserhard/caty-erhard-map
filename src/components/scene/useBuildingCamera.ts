import { useLayoutEffect, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { UnitShowcase } from '../../data/buildingShowcases';
import type { LiveRoomControls, MapBuildingShowcaseState } from '../../data/omnyaShowcase';
import type { CameraPreset, Vec3 } from '../../types/scene';

const up = new THREE.Vector3(0,1,0);
const { degToRad, radToDeg, smoothstep, clamp, lerp } = THREE.MathUtils;

export function worldPoint(unit: UnitShowcase, local: Vec3) {
  return new THREE.Vector3(...local).applyAxisAngle(up, unit.mount.yaw)
    .multiplyScalar(unit.scale).add(new THREE.Vector3(...unit.origin));
}

/** Frame all eight corners of the actual unit, including the tall mobile crop. */
export function buildingCamera(unit: UnitShowcase, tower: boolean, aspect: number, fov: number): CameraPreset {
  const { mount, scale, width, depth, ceiling } = unit;
  const [x,z] = mount.center;
  const portrait = aspect < .87;
  if (tower) {
    // Reserve space above the crown for unit tabs and below the podium for
    // the mobile price card. Use the real shaft instead of a fixed zoom.
    const h = mount.roof - mount.base;
    const focus = new THREE.Vector3(x, mount.base + h * (portrait ? .47 : .54), z);
    const eye = new THREE.Vector3(...mount.exterior).sub(focus).normalize();
    const right = new THREE.Vector3().crossVectors(up,eye).normalize();
    const vertical = new THREE.Vector3().crossVectors(eye,right);
    const tangent = Math.tan(degToRad(fov)/2);
    const corner = new THREE.Vector3();
    let distance = 14;
    for (const i of [-1,1]) for (const y of [mount.base,mount.roof]) for (const k of [-1,1]) {
      corner.set(i*mount.shaft[0]/2, y-focus.y, k*mount.shaft[1]/2);
      const high = corner.dot(vertical);
      const room = high > 0 ? (portrait ? .55 : .66) : (portrait ? .414 : .88);
      const side = Math.abs(corner.dot(right))/(aspect * (portrait ? .86 : .49));
      distance = Math.max(distance, corner.dot(eye) + Math.max(side, Math.abs(high)/room)/tangent);
    }
    return { position: eye.multiplyScalar(distance).add(focus).toArray(), target: focus.toArray() };
  }
  const target = worldPoint(unit,[0,ceiling*.42,0]);
  const eye = (portrait ? new THREE.Vector3(-.65,1.28,.095) : new THREE.Vector3(.35,1.05,.73)).normalize();
  const right = new THREE.Vector3().crossVectors(up, eye).normalize();
  const vertical = new THREE.Vector3().crossVectors(eye, right);
  const tangent = Math.tan(degToRad(fov)/2);
  let distance = 0;
  const point = new THREE.Vector3();
  for (const i of [-1,1]) for (const j of [-1,1]) for (const k of [-1,1]) {
    point.set(i*(width+.25)*.5,j*(ceiling+.6)*.5,k*(depth+.25)*.5).multiplyScalar(scale);
    const side = Math.abs(point.dot(right))/(aspect*(portrait ? .87 : .82));
    const high = Math.abs(point.dot(vertical))/(portrait ? .54 : .69);
    distance = Math.max(distance, point.dot(eye) + Math.max(side, high)/tangent);
  }
  eye.applyAxisAngle(up,mount.yaw).multiplyScalar(Math.max(6.55,distance)).add(target);
  return { position: eye.toArray(), target: target.toArray() };
}

interface Flight {
  start: THREE.Vector3;
  end: THREE.Vector3;
  fromYaw: number;
  fromPitch: number;
  fov: number;
  elapsed: number;
  kind: 'enter' | 'walk' | 'return';
}

export function useBuildingCamera(
  controlsRef: RefObject<React.ComponentRef<typeof OrbitControls> | null>,
  state: MapBuildingShowcaseState | null,
  unit: UnitShowcase | undefined,
  preset: CameraPreset,
  live: LiveRoomControls | undefined,
  reduced: boolean,
  fieldOfView: number,
) {
  const { camera, gl } = useThree();
  const ownsCamera = useRef(false);
  const flight = useRef<Flight | null>(null);
  const head = useRef({ yaw: 0, pitch: 0 });
  const presetRef = useRef(preset);
  presetRef.current = preset;
  const stateMode = state?.mode;
  const room = unit?.rooms.find(r => r.id === state?.roomId);
  const inside = stateMode === 'first-person';
  const roomFov = () => THREE.MathUtils.clamp(72 / Math.sqrt((camera as THREE.PerspectiveCamera).aspect), 62, 86);

  useLayoutEffect(() => {
    const controls = controlsRef.current;
    if (!controls || !(camera instanceof THREE.PerspectiveCamera)) return;
    if (!unit || !live || stateMode === 'tower') {
      if (ownsCamera.current) {
        controls.enabled = true;
        camera.fov = fieldOfView;
        camera.updateProjectionMatrix();
        ownsCamera.current = false;
        flight.current = null;
        live?.onTransition?.(0);
      }
      return;
    }
    if (!room && !ownsCamera.current) return;
    const activePreset = presetRef.current;
    const startDirection = camera.getWorldDirection(new THREE.Vector3());
    const end = room ? worldPoint(unit,room.fpPosition) : new THREE.Vector3(...activePreset.position);
    const target = room ? worldPoint(unit,room.fpTarget) : new THREE.Vector3(...activePreset.target);
    const dir = target.sub(end).normalize();
    flight.current = {
      start: camera.position.clone(), end, elapsed: 0, fov: camera.fov,
      kind: !room ? 'return' : ownsCamera.current && flight.current?.kind !== 'return' ? 'walk' : 'enter',
      fromYaw: Math.atan2(startDirection.x,-startDirection.z), fromPitch: Math.asin(clamp(startDirection.y,-1,1)),
    };
    head.current.yaw = Math.atan2(dir.x,-dir.z);
    head.current.pitch = Math.asin(clamp(dir.y,-1,1));
    controls.enabled = false;
    controls.minDistance = .001;
    controls.maxDistance = 3400;
    ownsCamera.current = true;
  }, [camera, controlsRef, room, unit, live, fieldOfView, stateMode]);

  useLayoutEffect(() => {
    if (!inside) return;
    const canvas = gl.domElement;
    const cursor = canvas.style.cursor;
    const touch = canvas.style.touchAction;
    let pointer: number | null = null;
    let x = 0, y = 0;
    const turn = (dx: number, dy: number) => {
      head.current.yaw += dx;
      head.current.pitch = clamp(head.current.pitch + dy,degToRad(-35),degToRad(45));
    };
    const down = (event: PointerEvent) => {
      if (pointer !== null || event.button !== 0) return;
      pointer = event.pointerId;
      x = event.clientX;
      y = event.clientY;
      canvas.setPointerCapture(pointer);
      canvas.style.cursor = 'grabbing';
    };
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      const gain = 3.25 / Math.max(360,Math.min(canvas.clientWidth,canvas.clientHeight));
      turn((x-event.clientX)*gain, (event.clientY-y)*gain);
      x = event.clientX;
      y = event.clientY;
    };
    const release = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      pointer = null;
      canvas.style.cursor = 'grab';
    };
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey ||
        (event.target instanceof Element && event.target.closest('input,select,textarea,dialog,[contenteditable="true"]'))) return;
      const speed = degToRad(event.shiftKey ? 15 : 5);
      switch (event.key) {
        case 'ArrowLeft': turn(-speed,0); break;
        case 'ArrowRight': turn(speed,0); break;
        case 'ArrowUp': turn(0,speed); break;
        case 'ArrowDown': turn(0,-speed); break;
        default: return;
      }
      event.preventDefault();
    };
    canvas.style.touchAction = 'none';
    canvas.style.cursor = 'grab';
    canvas.addEventListener('pointerdown',down);
    canvas.addEventListener('pointermove',move);
    canvas.addEventListener('pointerup',release);
    canvas.addEventListener('pointercancel',release);
    canvas.addEventListener('lostpointercapture',release);
    window.addEventListener('keydown',key);
    return () => {
      if (pointer !== null && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
      canvas.style.touchAction = touch;
      canvas.style.cursor = cursor;
      canvas.removeEventListener('pointerdown',down);
      canvas.removeEventListener('pointermove',move);
      canvas.removeEventListener('pointerup',release);
      canvas.removeEventListener('pointercancel',release);
      canvas.removeEventListener('lostpointercapture',release);
      window.removeEventListener('keydown',key);
    };
  }, [gl, inside]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!ownsCamera.current || !controls || !live || !unit || !(camera instanceof THREE.PerspectiveCamera)) return;
    const f = flight.current;
    let { yaw, pitch } = head.current;
    let fov = roomFov();
    if (f) {
      // Keep the overhead view while a newly requested model is in transit.
      if (room && live.readyListing !== unit.listing.id) return;
      f.elapsed += Math.min(.13,delta);
      const t = reduced ? 1 : Math.min(1, f.elapsed / (f.kind === 'walk' ? .81 : 1.34));
      const ease = smoothstep(t,0,1);
      const leaving = f.kind === 'return';
      const horizontal = f.kind === 'walk' ? ease : leaving ? smoothstep(t,.33,1) : smoothstep(t,0,.67);
      camera.position.lerpVectors(f.start,f.end,horizontal);
      camera.position.y = lerp(f.start.y,f.end.y,ease);
      const yawDiff = yaw - f.fromYaw;
      yaw = f.fromYaw + Math.atan2(Math.sin(yawDiff),Math.cos(yawDiff))*ease;
      pitch = lerp(f.fromPitch,pitch,ease);
      fov = lerp(f.fov, leaving ? fieldOfView : fov, ease);
      // Mask brief wall crossings between disjoint rooms, keeping both
      // endpoints and the entire aerial dive unobstructed.
      live.onTransition?.(f.kind === 'walk' && !reduced ? .72 * Math.sin(Math.PI*t)**2 : 0);
      if (t >= 1) {
        flight.current = null;
        if (leaving) {
          controls.target.fromArray(preset.target);
          controls.enabled = true;
          ownsCamera.current = false;
        }
      }
    }
    camera.rotation.set(pitch,-yaw,0,'YXZ');
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    live.onBearing?.(THREE.MathUtils.euclideanModulo(radToDeg(yaw),360),
      radToDeg(2*Math.atan(Math.tan(degToRad(fov)/2)*camera.aspect)));
  }, -.5);
  return ownsCamera;
}
