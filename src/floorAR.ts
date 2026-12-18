import * as THREE from 'three';

export type ARState = 'off' | 'starting' | 'scanning' | 'ready' | 'placed';
export type ARControl = {
  start: (overlay: HTMLElement) => Promise<void>;
  place: () => void;
  move: () => void;
  turn: (radians: number) => void;
  exit: () => void;
};
type Point = { x: number; y: number; z: number };
type Rotation = Point & { w: number };

// A local-floor hit should be near floor height and have a nearly upright normal.
// Reject walls, desks and wildly distant hits instead of changing model scale.
export function floorHit(point: Point, orientation: Rotation, eye: Point) {
  const vertical = 1 - 2 * (orientation.x ** 2 + orientation.z ** 2);
  const distance = Math.hypot(point.x - eye.x, point.z - eye.z);
  if (!(vertical > 0.97 && Math.abs(point.y) < 0.22 && distance >= 0.65 && distance <= 6))
    return null;
  const yaw = Math.atan2(eye.x - point.x, eye.z - point.z) + 0.15;
  return { x: point.x, y: point.y, z: point.z, yaw };
}

export function createFloorAR(
  renderer: THREE.WebGLRenderer,
  notify: (state: ARState, message?: string) => void,
) {
  const xr = renderer.xr;
  const reticle = new THREE.Scene();
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.225, 0.24, 64),
    new THREE.MeshBasicMaterial({ color: 0xff3446, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  const dot = new THREE.Mesh(
    new THREE.CircleGeometry(0.018, 20),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
  );
  dot.rotation.x = -Math.PI / 2;
  reticle.add(ring, dot);
  let state: ARState = 'off',
    disposed = false;
  let session: XRSession | null = null,
    base: XRReferenceSpace | null = null,
    source: XRHitTestSource | undefined;
  let candidate: ReturnType<typeof floorHit> = null,
    placement: ReturnType<typeof floorHit> = null;
  let overlay: HTMLElement | null = null;
  const stopSelect = (event: Event) => event.preventDefault();
  function change(next: ARState, message?: string) {
    if (state === next && !message) return;
    state = next;
    if (!disposed) notify(next, message);
  }
  function cleanup() {
    // Ending the session also invalidates all its hit-test sources.
    try {
      source?.cancel();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'InvalidStateError')) throw error;
    }
    source = undefined;
    base?.removeEventListener('reset', move);
    overlay?.removeEventListener('beforexrselect', stopSelect);
    session = null;
    overlay = null;
    base = null;
    candidate = null;
    placement = null;
    xr.enabled = false;
    change('off');
  }
  function move() {
    if (!base) return;
    xr.setReferenceSpace(base);
    placement = candidate = null;
    change('scanning');
  }
  function orient() {
    if (!base || !placement) return;
    const { x, y, z, yaw } = placement;
    // The solver, pins and skin BVHs stay in metre coordinates around the origin.
    // Only the XR camera's reference space changes. No scaling or reparenting.
    xr.setReferenceSpace(
      base.getOffsetReferenceSpace(
        new XRRigidTransform(
          { x, y, z },
          { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
        ),
      ),
    );
  }
  const control: ARControl = {
    async start(root) {
      if (disposed || state !== 'off') return;
      if (!window.isSecureContext || !navigator.xr) {
        change(
          'off',
          'AR needs Chrome on an ARCore-compatible Android phone, a secure connection and Google Play Services for AR.',
        );
        return;
      }
      change('starting');
      try {
        const active = await navigator.xr.requestSession('immersive-ar', {
          requiredFeatures: ['local-floor', 'hit-test', 'dom-overlay'],
          domOverlay: { root },
        });
        if (disposed) {
          await active.end();
          return;
        }
        session = active;
        overlay = root;
        overlay.addEventListener('beforexrselect', stopSelect);
        active.addEventListener('end', cleanup, { once: true });
        xr.enabled = true;
        xr.setReferenceSpaceType('local-floor');
        xr.setFramebufferScaleFactor(0.85);
        await xr.setSession(active);
        if (session !== active) return;
        base = xr.getReferenceSpace();
        if (!base || !active.requestHitTestSource) throw Error('Unsupported floor tracking');
        base.addEventListener('reset', move);
        const viewer = await active.requestReferenceSpace('viewer');
        const hits = await active.requestHitTestSource({ space: viewer, entityTypes: ['plane'] });
        if (!hits) throw Error('Hit testing unavailable');
        if (session !== active) {
          hits.cancel();
          return;
        }
        source = hits;
        move();
      } catch (error) {
        if (session) await session.end().catch(() => {});
        cleanup();
        change(
          'off',
          error instanceof DOMException && ['SecurityError', 'NotAllowedError'].includes(error.name)
            ? 'Camera or AR permission was declined. Allow AR for this site and try again.'
            : 'This browser could not start floor tracking. Open the fitting room in Chrome on a supported Android phone and check Google Play Services for AR.',
        );
      }
    },
    place() {
      if (state !== 'ready' || !candidate) return;
      placement = { ...candidate };
      orient();
      change('placed');
    },
    move,
    turn(radians) {
      if (placement) {
        placement.yaw += radians;
        orient();
      }
    },
    exit() {
      void session?.end().catch(() => cleanup());
    },
  };
  return {
    control,
    // Return true when the scanning scene replaces the garment view.
    scan(frame: XRFrame | undefined, camera: THREE.Camera) {
      if (!frame || state === 'placed') return false;
      candidate = null;
      if (base && source) {
        const viewer = frame.getViewerPose(base);
        if (viewer)
          for (const hit of frame.getHitTestResults(source)) {
            const pose = hit.getPose(base);
            if (!pose) continue;
            candidate = floorHit(
              pose.transform.position,
              pose.transform.orientation,
              viewer.transform.position,
            );
            if (candidate) break;
          }
        change(candidate ? 'ready' : 'scanning');
      }
      reticle.visible = !!candidate;
      if (candidate) reticle.position.set(candidate.x, candidate.y + 0.003, candidate.z);
      renderer.render(reticle, camera);
      return true;
    },
    dispose() {
      disposed = true;
      control.exit();
      cleanup();
      for (const o of [ring, dot]) {
        o.geometry.dispose();
        o.material.dispose();
      }
    },
  };
}
