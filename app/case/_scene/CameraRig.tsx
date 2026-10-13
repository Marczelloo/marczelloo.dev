"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { CARDS } from "../content";
import { caseStore } from "../store";
import { BOARD, BOARD_FRONT_Z, CAMERA, cardBoardPosition, cardSize, exhibitFrames } from "./layout";

const DEG = Math.PI / 180;

/** Vertical FOV that keeps a fixed horizontal angle, so the board fits any aspect. */
function fovFor(aspect: number) {
  const v = 2 * Math.atan(Math.tan(CAMERA.halfWidthDeg * DEG) / aspect) / DEG;
  return THREE.MathUtils.clamp(v, 34, 78);
}

/** Board half extents including the frame. */
const HALF_W = BOARD.width / 2 + BOARD.frame;
const HALF_H = BOARD.height / 2 + BOARD.frame;

/**
 * Fixed camera with a little mouse parallax. Entering moves it from the
 * doorway to the board; focusing a card dollies in square to it. On portrait
 * screens the board view is closer than the board is wide and is dragged sideways.
 */
export function CameraRig() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const pointer = useRef({ x: 0, y: 0, sx: 0, sy: 0 });
  const reduced = useRef(false);
  const look = useRef(CAMERA.intro.target.clone());
  /** Sideways offset of the portrait board view, its limit, and the drag that moves it. */
  const pan = useRef({ x: 0, v: 0, max: 0, perPx: 0, dragging: false, lastX: 0, lastT: 0 });
  const tmp = useMemo(() => ({ pos: new THREE.Vector3(), tgt: new THREE.Vector3(), dir: new THREE.Vector3(), c: new THREE.Vector3() }), []);

  useEffect(() => {
    camera.position.copy(CAMERA.intro.position);
    camera.lookAt(CAMERA.intro.target);
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const move = (e: PointerEvent) => {
      // A finger has no resting position to lean toward; only a mouse drives parallax.
      if (e.pointerType === "touch") return;
      pointer.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.current.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
  }, [camera]);

  useEffect(() => {
    camera.fov = fovFor(size.width / size.height);
    camera.updateProjectionMatrix();
  }, [camera, size]);

  // Drag to look along the board in the portrait view. Clicks on cards ignore drags already.
  useEffect(() => {
    const el = gl.domElement;
    const p = pan.current;
    const down = (e: PointerEvent) => {
      const s = caseStore.get();
      if (!e.isPrimary || !s.entered || s.mode !== "board" || p.max <= 0) return;
      p.dragging = true;
      p.v = 0;
      p.lastX = e.clientX;
      p.lastT = e.timeStamp;
    };
    const move = (e: PointerEvent) => {
      if (!p.dragging || !e.isPrimary) return;
      const dx = (e.clientX - p.lastX) * p.perPx;
      const dt = Math.max(1, e.timeStamp - p.lastT) / 1000;
      p.x = THREE.MathUtils.clamp(p.x - dx, -p.max, p.max);
      p.v = THREE.MathUtils.lerp(p.v, -dx / dt, 0.6);
      p.lastX = e.clientX;
      p.lastT = e.timeStamp;
    };
    const up = (e: PointerEvent) => {
      if (!e.isPrimary) return;
      // A finger that stopped before lifting should not fling the board.
      if (e.timeStamp - p.lastT > 80) p.v = 0;
      p.dragging = false;
    };
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [gl]);

  useFrame(({ clock }, dt) => {
    dt = Math.min(dt, 1 / 20);
    const s = caseStore.get();
    const t = clock.elapsedTime;
    const p = pointer.current;
    const k = 1 - Math.exp(-dt * 3);
    // Parallax only follows the mouse when nothing is held up to the camera.
    const follow = s.mode === "inspect" || reduced.current ? 0 : 1;
    p.sx += (p.x * follow - p.sx) * k;
    p.sy += (p.y * follow - p.sy) * k;

    // Portrait board view: square to the board, as close as the zoom allows.
    const pn = pan.current;
    const portrait = THREE.MathUtils.clamp((1 - camera.aspect) / 0.5, 0, 1);
    const tanV = Math.tan((camera.fov * DEG) / 2);
    const tanH = tanV * camera.aspect;
    const dist = Math.max(HALF_W / (CAMERA.portraitZoom * tanH), HALF_H / (CAMERA.portraitMaxFill * tanV));
    pn.max = portrait > 0 ? Math.max(0, HALF_W + 0.04 - dist * tanH) : 0;
    pn.perPx = (2 * dist * tanH) / size.width;
    if (!pn.dragging) {
      pn.x += pn.v * dt;
      pn.v *= Math.exp(-dt * 4);
    }
    pn.x = THREE.MathUtils.clamp(pn.x, -pn.max, pn.max);

    const card = s.activeId ? CARDS.find((c) => c.id === s.activeId) : undefined;
    const exhibit = s.activeId && !card ? exhibitFrames.get(s.activeId) : undefined;
    if (!s.entered) {
      tmp.pos.copy(CAMERA.intro.position);
      tmp.tgt.copy(CAMERA.intro.target);
      // A slow handheld drift while the file loads.
      tmp.pos.x += Math.sin(t * 0.21) * 0.05;
      tmp.pos.y += Math.sin(t * 0.17 + 1) * 0.025;
    } else if ((card || exhibit) && s.mode !== "board") {
      let w: number, h: number;
      if (card) {
        cardBoardPosition(card, CARDS.indexOf(card), tmp.c);
        [w, h] = cardSize(card);
      } else {
        tmp.c.copy(exhibit!.center);
        ({ w, h } = exhibit!);
      }
      // Putting it back leaves the portrait view looking at where it was pinned.
      pn.x = THREE.MathUtils.clamp(tmp.c.x - BOARD.center.x, -pn.max, pn.max);
      pn.v = 0;
      const vf = camera.fov * DEG;
      const fill = card ? 0.8 : 0.7;
      // Small exhibits are allowed closer than cards, which never need it.
      const d = Math.max(h / (fill * 2 * Math.tan(vf / 2)), w / (fill * 2 * Math.tan(vf / 2) * camera.aspect), card ? 0.42 : 0.2);
      // Mostly square to the board, keeping a hint of the board-view angle.
      tmp.dir.copy(CAMERA.board.position).sub(tmp.c).normalize().lerp(new THREE.Vector3(0, 0, 1), 0.7).normalize();
      tmp.pos.copy(tmp.c).addScaledVector(tmp.dir, d);
      tmp.tgt.copy(tmp.c);
      tmp.pos.x += p.sx * 0.02;
      tmp.pos.y -= p.sy * 0.012;
    } else {
      // Narrow screens can't take in the board and the window together, so
      // the camera turns square to the board and comes in close.
      const x = BOARD.center.x + pn.x;
      tmp.c.set(x, BOARD.center.y, BOARD_FRONT_Z + dist);
      tmp.pos.lerpVectors(CAMERA.board.position, tmp.c, portrait);
      tmp.c.set(x, BOARD.center.y, 0);
      tmp.tgt.lerpVectors(CAMERA.board.target, tmp.c, portrait);
      tmp.pos.x += p.sx * 0.14;
      tmp.pos.y -= p.sy * 0.07;
      tmp.tgt.x += p.sx * 0.03;
    }
    // Breathing: a camera on a person, not a tripod.
    if (!reduced.current) {
      tmp.pos.y += Math.sin(t * 0.9) * 0.0025;
      tmp.pos.x += Math.sin(t * 0.53) * 0.002;
    }

    // A drag follows the finger closely; everything else eases in.
    const rate = !s.entered ? 1.2 : s.mode === "board" ? (pn.dragging || Math.abs(pn.v) > 0.01 ? 12 : 2.2) : 3;
    const f = 1 - Math.exp(-dt * rate);
    camera.position.lerp(tmp.pos, f);
    look.current.lerp(tmp.tgt, f);
    camera.lookAt(look.current);
  });

  return null;
}
