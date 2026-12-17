/**
 * Beltwright Three.js renderer. The contract lives in `./types.ts` (authored
 * in WP-1, frozen for WP-3): `sync` draws exactly one frame from a snapshot,
 * `resize` re-reads CSS size/DPR, and `dispose` removes listeners/observers
 * and releases GPU resources. No renderer-owned rAF or main loop exists; the
 * app clock drives `sync`. Ambient motion is a pure function of sim day +
 * dayFraction and freezes under `prefers-reduced-motion`; travel and route
 * progress always follow dayFraction.
 */
import * as THREE from 'three';
import {
  SHIP_IDS,
  SITE_IDS,
  type Content,
  type ShipId,
  type SiteId,
} from '../sim';
import { RENDER_PALETTE, type ColorToken } from './palette';
import {
  createLabelOverlay,
  type LabelOverlay,
} from './overlay';
import { KESTREL_LABEL_Y, createSectorScene, type SectorPickData } from './sector';
import { createStationScene } from './station';
import { RenderInitError } from './types';
import type {
  GameRenderer,
  RenderCallbacks,
  RenderSnapshot,
  ViewMode,
} from './types';
import { SITE_LAYOUT } from './route';
import {
  SHIP_VISUALS,
  SITE_VISUALS,
  PAD_TOP_Y,
  cellAtPoint,
  hash3,
  voxel,
  type VoxelSpec,
} from './visuals';
import {
  buildStaticVoxels,
  createMaterials,
  createScratch,
  disposeMaterials,
  updatePulseGroups,
  type PulseGroup,
} from './voxel';

export * from './types';

const STAR_COUNT = 280;
const STAR_COLORS: ColorToken[] = ['starWhite', 'starBlue', 'starWarm', 'starWhite', 'starBlue'];

function buildStarField(): VoxelSpec[] {
  const specs: VoxelSpec[] = [];
  for (let i = 0; i < STAR_COUNT; i += 1) {
    const u = hash3(i, 1, 3, 901);
    const v = hash3(i, 5, 7, 907);
    const w = hash3(i, 9, 11, 911);
    const theta = u * Math.PI * 2;
    const cosPhi = v * 2 - 1;
    const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
    const radius = 58 + w * 28;
    const x = Math.cos(theta) * sinPhi * radius;
    const y = cosPhi * radius;
    const z = Math.sin(theta) * sinPhi * radius;
    const size = 0.16 + hash3(i, 13, 17, 919) * 0.52;
    specs.push(
      voxel(x, y, z, size, size, size, STAR_COLORS[i % STAR_COLORS.length], {
        glow: true,
        pulse: i % 9 === 0 ? hash3(i, 19, 23, 929) : undefined,
      }),
    );
  }
  return specs;
}

const NO_WEBGL_MESSAGE = 'WebGL is not available; the station view is disabled.';

export function createRenderer(
  canvas: HTMLCanvasElement,
  content: Content,
  callbacks: RenderCallbacks,
): GameRenderer {
  let context: WebGL2RenderingContext | null = null;
  try {
    context =
      canvas.getContext('webgl2', {
        alpha: false,
        antialias: true,
        depth: true,
        stencil: false,
        premultipliedAlpha: true,
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance',
      }) ?? canvas.getContext('webgl2');
  } catch {
    context = null;
  }
  if (context === null) throw new RenderInitError(NO_WEBGL_MESSAGE);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      context: context as unknown as WebGLRenderingContext,
      antialias: true,
    });
  } catch {
    throw new RenderInitError(NO_WEBGL_MESSAGE);
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(RENDER_PALETTE.space);
  scene.add(new THREE.HemisphereLight('#cfe2ff', '#241a14', 0.85));
  const keyLight = new THREE.DirectionalLight('#ffd9a8', 2.8);
  keyLight.position.set(9, 15, 11);
  const rimLight = new THREE.DirectionalLight('#7fb2ff', 1.35);
  rimLight.position.set(-11, 8, -9);
  const warmFill = new THREE.DirectionalLight('#ff9f63', 0.85);
  warmFill.position.set(-6, 4, 13);
  scene.add(keyLight, rimLight, warmFill);

  const materials = createMaterials();
  const backdropPulses: PulseGroup[] = buildStaticVoxels(
    materials,
    buildStarField(),
    scene,
  ).pulseGroups;
  const stationScene = createStationScene(materials);
  const sectorScene = createSectorScene(materials);
  scene.add(stationScene.group, sectorScene.group);

  const stationCamera = new THREE.PerspectiveCamera(38, 1, 0.1, 300);
  stationCamera.position.set(11.2, 10.4, 13.6);
  stationCamera.lookAt(0, 0.55, 0);
  const sectorCamera = new THREE.PerspectiveCamera(33, 1, 0.1, 300);
  sectorCamera.position.set(0, 16.8, 30.5);
  sectorCamera.lookAt(0, 0.6, 0.4);
  stationCamera.updateMatrixWorld();
  sectorCamera.updateMatrixWorld();

  const scratch = createScratch();
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const padPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -PAD_TOP_Y);
  const hitPoint = new THREE.Vector3();
  const labelVec = new THREE.Vector3();

  let viewWidth = 1;
  let viewHeight = 1;
  let currentView: ViewMode = 'station';
  let lastSnapshot: RenderSnapshot | null = null;
  let disposed = false;
  let contextLost = false;

  stationScene.group.visible = true;
  sectorScene.group.visible = false;

  // Decorative labels: site/ship names plus a station tag; the accessible UI
  // equivalents live in WP-3.
  const overlay: LabelOverlay | null = createLabelOverlay(canvas);
  if (overlay !== null) {
    overlay.add(
      'station',
      'station',
      'Kestrel Station',
      RENDER_PALETTE.amberBright,
      false,
    );
    for (const siteId of SITE_IDS) {
      overlay.add(
        `site:${siteId}`,
        'site',
        content.sites[siteId].name,
        RENDER_PALETTE[SITE_VISUALS[siteId].accent],
        false,
      );
    }
    for (const shipId of SHIP_IDS) {
      overlay.add(
        `ship:${shipId}`,
        'ship',
        content.ships[shipId].name,
        RENDER_PALETTE[SHIP_VISUALS[shipId].accent],
        true,
      );
    }
    overlay.show(false);
  }

  const lastShipStatus: Partial<Record<ShipId, string>> = {};

  function shipStatus(shipId: ShipId, snapshot: RenderSnapshot): string {
    const ship = snapshot.state.ships[shipId];
    if (ship.status === 'docked') return 'Docked at Kestrel';
    const siteName = content.sites[ship.siteId].name;
    if (ship.phase === 'outbound') return `Outbound to ${siteName}`;
    if (ship.phase === 'working') return `Working at ${siteName}`;
    return `Returning from ${siteName}`;
  }

  function placeLabel(key: string, x: number, y: number, z: number, camera: THREE.PerspectiveCamera): void {
    if (overlay === null) return;
    labelVec.set(x, y, z).project(camera);
    const visible =
      labelVec.z > -1 &&
      labelVec.z < 1 &&
      labelVec.x >= -1.1 &&
      labelVec.x <= 1.1 &&
      labelVec.y >= -1.1 &&
      labelVec.y <= 1.1;
    overlay.place(
      key,
      (labelVec.x * 0.5 + 0.5) * viewWidth,
      (-labelVec.y * 0.5 + 0.5) * viewHeight,
      visible,
    );
  }

  function updateLabels(snapshot: RenderSnapshot): void {
    if (overlay === null) return;
    placeLabel('station', 0, KESTREL_LABEL_Y, 0, sectorCamera);
    for (const siteId of SITE_IDS) {
      const layout = SITE_LAYOUT[siteId];
      placeLabel(
        `site:${siteId}`,
        layout.position.x,
        layout.position.y + SITE_VISUALS[siteId].labelY,
        layout.position.z,
        sectorCamera,
      );
      overlay.setSelected(`site:${siteId}`, snapshot.selectedSiteId === siteId);
    }
    for (const shipId of SHIP_IDS) {
      const shipGroup = sectorScene.ships[shipId];
      placeLabel(
        `ship:${shipId}`,
        shipGroup.position.x,
        shipGroup.position.y + SHIP_VISUALS[shipId].labelY,
        shipGroup.position.z,
        sectorCamera,
      );
      overlay.setSelected(`ship:${shipId}`, snapshot.selectedShipId === shipId);
      const status = shipStatus(shipId, snapshot);
      if (lastShipStatus[shipId] !== status) {
        lastShipStatus[shipId] = status;
        overlay.setStatus(`ship:${shipId}`, status);
      }
    }
  }

  function draw(snapshot: RenderSnapshot): void {
    if (contextLost) return;
    if (snapshot.view !== currentView) {
      currentView = snapshot.view;
      stationScene.group.visible = currentView === 'station';
      sectorScene.group.visible = currentView === 'sector';
      overlay?.show(currentView === 'sector');
    }
    const ambientClock = snapshot.state.day + snapshot.dayFraction;
    updatePulseGroups(backdropPulses, scratch, ambientClock, reducedMotion);
    if (currentView === 'station') {
      stationScene.update(
        snapshot.state,
        snapshot.selectedCell,
        snapshot.ghostModuleId,
        ambientClock,
        reducedMotion,
      );
      renderer.render(scene, stationCamera);
    } else {
      sectorScene.update(
        snapshot.state,
        snapshot.dayFraction,
        snapshot.selectedShipId,
        snapshot.selectedSiteId,
        ambientClock,
        reducedMotion,
      );
      updateLabels(snapshot);
      renderer.render(scene, sectorCamera);
    }
  }

  function resize(): void {
    if (disposed) return;
    const width = Math.max(1, Math.round(canvas.clientWidth));
    const height = Math.max(1, Math.round(canvas.clientHeight));
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    viewWidth = width;
    viewHeight = height;
    const aspect = width / height;
    stationCamera.aspect = aspect;
    stationCamera.updateProjectionMatrix();
    sectorCamera.aspect = aspect;
    // The sector scene reads best at 3:2 and wider (1920×1080 lands here).
    // On the app's narrower stage, widen the vertical FOV slightly to keep
    // edge sites (The Drydock Wreck, Port Meridian) in shot without shrinking
    // the composition to a 16:9 reference.
    const sectorReferenceAspect = 1.5;
    sectorCamera.fov =
      aspect >= sectorReferenceAspect
        ? 33
        : THREE.MathUtils.radToDeg(
            2 *
              Math.atan(
                Math.tan(THREE.MathUtils.degToRad(33) / 2) *
                  (sectorReferenceAspect / aspect),
              ),
          );
    sectorCamera.updateProjectionMatrix();
    overlay?.layout();
    if (lastSnapshot !== null) draw(lastSnapshot);
  }

  const motionQuery =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  let reducedMotion = motionQuery?.matches ?? false;
  const onMotionChange = (event: MediaQueryListEvent): void => {
    reducedMotion = event.matches;
    if (lastSnapshot !== null) draw(lastSnapshot);
  };
  if (motionQuery !== null) {
    motionQuery.addEventListener('change', onMotionChange);
  }

  const resizeObserver = new ResizeObserver(() => resize());
  resizeObserver.observe(canvas);
  const onWindowResize = (): void => resize();
  window.addEventListener('resize', onWindowResize);

  const onContextLost = (event: Event): void => {
    contextLost = true;
    if (event.cancelable) event.preventDefault();
  };
  const onContextRestored = (): void => {
    contextLost = false;
    // Three's own restore handler runs first (it registered at construction),
    // so the next render re-uploads the retained CPU-side attributes.
    if (lastSnapshot !== null) draw(lastSnapshot);
  };
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  const onClick = (event: MouseEvent): void => {
    if (disposed || lastSnapshot === null) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const ndcX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    if (ndcX < -1 || ndcX > 1 || ndcY < -1 || ndcY > 1) return;
    pointer.set(ndcX, ndcY);
    if (lastSnapshot.view === 'station') {
      stationCamera.updateMatrixWorld();
      raycaster.setFromCamera(pointer, stationCamera);
      const point = raycaster.ray.intersectPlane(padPlane, hitPoint);
      if (point === null) return;
      const cell = cellAtPoint(point.x, point.z);
      if (cell !== null) callbacks.onSelectCell(cell);
      return;
    }
    sectorCamera.updateMatrixWorld();
    sectorScene.group.updateMatrixWorld(true);
    raycaster.setFromCamera(pointer, sectorCamera);
    const hits = raycaster.intersectObjects(sectorScene.pickables, false);
    for (const hit of hits) {
      const pick = hit.object.userData.renderPick as SectorPickData | undefined;
      if (pick === undefined) continue;
      if (pick.kind === 'site') callbacks.onSelectSite(pick.id as SiteId);
      else callbacks.onSelectShip(pick.id as ShipId);
      break;
    }
  };
  canvas.addEventListener('click', onClick);

  /**
   * Force Three's lazy GPU caches (programs, per-mesh instance buffers) to be
   * populated now, while mounting. Both views are rendered once with every
   * object visible and every dynamic batch temporarily at count 1, then the
   * real visibility/count state is restored and a clean station frame is
   * drawn. Subsequent `sync` calls therefore only upload instance data.
   */
  function warmUpGpuResources(): void {
    const zeroCountMeshes: THREE.InstancedMesh[] = [];
    const hiddenObjects: THREE.Object3D[] = [];
    scene.traverse((object) => {
      const instanced = object as THREE.InstancedMesh;
      if (instanced.isInstancedMesh && instanced.count === 0) {
        instanced.count = 1;
        zeroCountMeshes.push(instanced);
      }
      if (!object.visible) {
        hiddenObjects.push(object);
        object.visible = true;
      }
    });
    renderer.render(scene, stationCamera);
    renderer.render(scene, sectorCamera);
    for (const mesh of zeroCountMeshes) mesh.count = 0;
    for (const object of hiddenObjects) object.visible = false;
    renderer.render(scene, stationCamera);
  }

  resize();
  warmUpGpuResources();

  return {
    sync(snapshot: RenderSnapshot): void {
      if (disposed) return;
      lastSnapshot = snapshot;
      draw(snapshot);
    },
    resize,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      resizeObserver.disconnect();
      window.removeEventListener('resize', onWindowResize);
      canvas.removeEventListener('click', onClick);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      motionQuery?.removeEventListener('change', onMotionChange);
      overlay?.dispose();
      scene.traverse((object) => {
        const instanced = object as THREE.InstancedMesh;
        if (instanced.isInstancedMesh) instanced.dispose();
      });
      disposeMaterials(materials);
      renderer.dispose();
      scene.clear();
      stationScene.group.clear();
      sectorScene.group.clear();
    },
  };
}
