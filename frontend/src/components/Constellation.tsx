import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { DocInfo, Source } from "../lib/api";
import { colorOf } from "../lib/colors";

interface Props {
  docs: DocInfo[];
  sources?: Source[];
  activeCitations: { docId: string; page: number }[];
  busy: boolean;
  onSelectSource?: (docId: string, page: number, text?: string) => void;
}

interface NodePayload {
  id: string;
  docId?: string;
  docName: string;
  docIndex: number;
  page: number;
  text?: string;
  label: string;
  color: string;
}

interface OrbitItem {
  mesh: THREE.Mesh;
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  payload: NodePayload;
  radius: number;
  speed: number;
  phase: number;
  zTilt: number;
}

function makeGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, "rgba(255,255,255,1)");
  g.addColorStop(0.22, "rgba(255,255,255,0.65)");
  g.addColorStop(0.55, "rgba(255,255,255,0.16)");
  g.addColorStop(1.0, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function Constellation({
  docs,
  sources = [],
  activeCitations,
  busy,
  onSelectSource,
}: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<NodePayload | null>(null);

  const stateRef = useRef({ docs, sources, activeCitations, busy, onSelectSource });
  stateRef.current = { docs, sources, activeCitations, busy, onSelectSource };

  const rebuildRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const getSize = () => ({
      width: container.clientWidth || 300,
      height: container.clientHeight || 280,
    });

    const { width, height } = getSize();

    // 1. Scene & Camera
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 0.12, 7.2);

    // 2. True-Alpha Transparent Renderer (no EffectComposer opaque pass)
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      premultipliedAlpha: false,
    });
    renderer.setClearColor(0x000000, 0);
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.domElement.style.background = "transparent";
    container.appendChild(renderer.domElement);

    const glowTex = makeGlowTexture();

    // Root Group
    const flowerGroup = new THREE.Group();
    scene.add(flowerGroup);

    // 3. Smooth Rounded Petal Shape + Glowing Edge + Inner Neural Stems
    const petalShape = new THREE.Shape();
    petalShape.moveTo(0, 0.06);
    petalShape.bezierCurveTo(-0.58, 0.68, -0.54, 1.56, 0, 2.12);
    petalShape.bezierCurveTo(0.54, 1.56, 0.58, 0.68, 0, 0.06);

    const petalGeo = new THREE.ShapeGeometry(petalShape, 36);
    const outlineGeo = new THREE.BufferGeometry().setFromPoints(petalShape.getPoints(72));
    const stemGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.36, 0.01),
      new THREE.Vector3(0, 1.32, 0.01),
    ]);
    const dotGeo = new THREE.SphereGeometry(0.062, 16, 16);

    const petalPalette = [
      0xb06bf7, // 0: Top (Purple)
      0x7ee8fa, // 1: Top-Left (Cyan)
      0x9b5de5, // 2: Left (Purple)
      0xf472b6, // 3: Bottom-Left (Pink)
      0xb06bf7, // 4: Bottom (Purple)
      0xf472b6, // 5: Bottom-Right (Pink)
      0x9b5de5, // 6: Right (Purple)
      0x7ee8fa, // 7: Top-Right (Cyan)
    ];

    const petals: { mesh: THREE.Group; index: number }[] = [];
    const disposableMaterials: THREE.Material[] = [];

    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const color = petalPalette[i];

      const pivot = new THREE.Group();
      pivot.rotation.z = angle;

      const petalAssembly = new THREE.Group();
      petalAssembly.rotation.x = 0.2;

      const fillMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      const lineMat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      const stemMat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      const dotMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const dotHaloMat = new THREE.SpriteMaterial({
        map: glowTex,
        color,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      disposableMaterials.push(fillMat, lineMat, stemMat, dotMat, dotHaloMat);

      const petalMesh = new THREE.Mesh(petalGeo, fillMat);
      petalAssembly.add(petalMesh);

      const outline = new THREE.Line(outlineGeo, lineMat);
      outline.position.z = 0.006;
      petalAssembly.add(outline);

      const stemLine = new THREE.Line(stemGeo, stemMat);
      petalAssembly.add(stemLine);

      const dotMesh = new THREE.Mesh(dotGeo, dotMat);
      dotMesh.position.set(0, 1.35, 0.012);
      const dotHalo = new THREE.Sprite(dotHaloMat);
      dotHalo.scale.set(0.55, 0.55, 1);
      dotMesh.add(dotHalo);
      petalAssembly.add(dotMesh);

      pivot.add(petalAssembly);
      flowerGroup.add(pivot);
      petals.push({ mesh: petalAssembly, index: i });
    }

    // 4. Center Socket + Glowing Core + Soft Glow Sprite + 4-Point AI Sparkle
    const coreGroup = new THREE.Group();
    flowerGroup.add(coreGroup);

    const coreGlowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xb06bf7,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreGlow = new THREE.Sprite(coreGlowMat);
    coreGlow.scale.set(1.9, 1.9, 1);
    coreGlow.position.z = -0.02;
    coreGroup.add(coreGlow);

    const socketGeo = new THREE.CircleGeometry(0.36, 48);
    const socketMat = new THREE.MeshBasicMaterial({
      color: 0x161229,
      side: THREE.DoubleSide,
    });
    const socketMesh = new THREE.Mesh(socketGeo, socketMat);
    socketMesh.position.z = 0.04;
    coreGroup.add(socketMesh);

    const ringBorderGeo = new THREE.RingGeometry(0.33, 0.365, 48);
    const ringBorderMat = new THREE.MeshBasicMaterial({
      color: 0x8b5cf6,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ringBorderMesh = new THREE.Mesh(ringBorderGeo, ringBorderMat);
    ringBorderMesh.position.z = 0.045;
    coreGroup.add(ringBorderMesh);

    const innerOrbGeo = new THREE.CircleGeometry(0.18, 48);
    const innerOrbMat = new THREE.MeshBasicMaterial({
      color: 0x9be7ff,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    });
    const innerOrb = new THREE.Mesh(innerOrbGeo, innerOrbMat);
    innerOrb.position.z = 0.05;
    coreGroup.add(innerOrb);

    const sparkleShape = new THREE.Shape();
    sparkleShape.moveTo(0, 0.14);
    sparkleShape.quadraticCurveTo(0, 0, 0.14, 0);
    sparkleShape.quadraticCurveTo(0, 0, 0, -0.14);
    sparkleShape.quadraticCurveTo(0, 0, -0.14, 0);
    sparkleShape.quadraticCurveTo(0, 0, 0, 0.14);

    const sparkleGeo = new THREE.ShapeGeometry(sparkleShape);
    const sparkleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
    });
    const sparkleMesh = new THREE.Mesh(sparkleGeo, sparkleMat);
    sparkleMesh.position.z = 0.055;
    coreGroup.add(sparkleMesh);

    disposableMaterials.push(coreGlowMat, socketMat, ringBorderMat, innerOrbMat, sparkleMat);

    // 5. Subtle 3D Orbital Rings
    const ringGroup = new THREE.Group();
    flowerGroup.add(ringGroup);
    const ringGeos: THREE.BufferGeometry[] = [];

    [0x7ee8fa, 0xf472b6, 0xb06bf7].forEach((col, idx) => {
      const torusGeo = new THREE.TorusGeometry(1.78 + idx * 0.24, 0.008, 12, 100);
      const torusMat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      ringGeos.push(torusGeo);
      disposableMaterials.push(torusMat);
      const ring = new THREE.Mesh(torusGeo, torusMat);
      ring.rotation.x = Math.PI / 2.6 + idx * 0.45;
      ring.rotation.y = idx * 0.6;
      ringGroup.add(ring);
    });

    // 6. Interactive Orbiting Source Nodes
    const nodesGroup = new THREE.Group();
    flowerGroup.add(nodesGroup);
    const nodeCoreGeo = new THREE.SphereGeometry(0.085, 20, 20);
    const nodeRingGeo = new THREE.RingGeometry(0.22, 0.24, 32);
    const nodeCoreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    let nodeItems: OrbitItem[] = [];
    let nodeMaterials: THREE.Material[] = [];

    const buildNodes = () => {
      while (nodesGroup.children.length > 0) {
        nodesGroup.remove(nodesGroup.children[0]);
      }
      nodeMaterials.forEach((m) => m.dispose());
      nodeMaterials = [];
      nodeItems = [];

      const { docs: curDocs, sources: curSources } = stateRef.current;

      const payloads: NodePayload[] =
        curSources.length > 0
          ? curSources.map((s) => {
              const docIdx = s.doc_id
                ? curDocs.findIndex((d) => d.id === s.doc_id)
                : -1;
              const col = colorOf(docIdx >= 0 ? docIdx : s.doc_index);
              return {
                id: `${s.doc_id ?? s.doc_index}-${s.page}`,
                docId: docIdx >= 0 ? s.doc_id : undefined,
                docName: s.doc_name,
                docIndex: s.doc_index,
                page: s.page,
                text: s.highlight ?? s.text,
                label: `D${s.doc_index + 1} · page ${s.page} citée`,
                color: col.bg,
              };
            })
          : Array.from({ length: 5 }, (_, i) => ({
              id: `ambient-${i}`,
              docId: undefined,
              docName: curDocs[i % Math.max(curDocs.length, 1)]?.name ?? "Document",
              docIndex: i,
              page: 1,
              label: "",
              color: i % 2 === 0 ? "#7ee8fa" : "#f472b6",
            }));

      nodeItems = payloads.map((payload, i) => {
        const baseColor = new THREE.Color(payload.color);
        const auraMat = new THREE.SpriteMaterial({
          map: glowTex,
          color: baseColor,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const ringMat = new THREE.MeshBasicMaterial({
          color: baseColor,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        nodeMaterials.push(auraMat, ringMat);

        const sphere = new THREE.Mesh(nodeCoreGeo, nodeCoreMat);
        const aura = new THREE.Sprite(auraMat);
        aura.scale.set(0.62, 0.62, 1);
        sphere.add(aura);

        const ring = new THREE.Mesh(nodeRingGeo, ringMat);
        sphere.add(ring);
        nodesGroup.add(sphere);

        return {
          mesh: sphere,
          ring,
          payload,
          radius: 2.25 + (i % 3) * 0.25,
          speed: (i % 2 === 0 ? 1 : -1) * (0.4 + i * 0.06),
          phase: (i / Math.max(payloads.length, 1)) * Math.PI * 2,
          zTilt: (i - payloads.length / 2) * 0.35,
        };
      });
    };

    rebuildRef.current = buildNodes;
    buildNodes();

    // 7. Hover & Click Raycaster
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2(-99, -99);
    let currentHovered: THREE.Object3D | null = null;

    const updatePointer = (event: PointerEvent | MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const handlePointerMove = (e: PointerEvent) => updatePointer(e);

    const handlePointerLeave = () => {
      pointer.set(-99, -99);
      currentHovered = null;
      renderer.domElement.style.cursor = "default";
      setHovered(null);
    };

    const handleClick = (e: MouseEvent) => {
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(nodesGroup.children, false);
      if (hits.length > 0) {
        const hitItem = nodeItems.find((item) => item.mesh === hits[0].object);
        if (hitItem?.payload.docId) {
          stateRef.current.onSelectSource?.(
            hitItem.payload.docId,
            hitItem.payload.page,
            hitItem.payload.text
          );
        }
      }
    };

    renderer.domElement.addEventListener("pointermove", handlePointerMove);
    renderer.domElement.addEventListener("pointerleave", handlePointerLeave);
    renderer.domElement.addEventListener("click", handleClick);

    const resize = () => {
      const { width: w, height: h } = getSize();
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    // 8. Animation Loop
    const clock = new THREE.Clock();
    let frameId = 0;
    const scaleVec = new THREE.Vector3();

    const animate = () => {
      frameId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      const { activeCitations: active, busy: isBusy } = stateRef.current;
      const speedMult = isBusy ? 2.2 : 1.0;

      flowerGroup.rotation.y = Math.sin(t * 0.45) * 0.42 + t * 0.14 * speedMult;
      flowerGroup.rotation.x = Math.cos(t * 0.35) * 0.16;
      flowerGroup.position.y = Math.sin(t * 1.4) * 0.06;

      petals.forEach(({ mesh, index }) => {
        mesh.rotation.x = 0.2 + Math.sin(t * 1.8 + index * 0.7) * 0.035;
      });

      const pulse = 1 + Math.sin(t * (isBusy ? 5 : 2.5)) * 0.06;
      coreGroup.scale.setScalar(pulse);
      coreGlowMat.opacity = isBusy ? 1.0 : 0.8;

      ringGroup.rotation.z = t * 0.18 * speedMult;
      ringGroup.rotation.x = Math.sin(t * 0.3) * 0.25;

      raycaster.setFromCamera(pointer, camera);
      const intersects = raycaster.intersectObjects(nodesGroup.children, false);
      const hitMesh = intersects.length > 0 ? intersects[0].object : null;

      if (hitMesh !== currentHovered) {
        currentHovered = hitMesh;
        const hitItem = hitMesh ? nodeItems.find((item) => item.mesh === hitMesh) : undefined;
        const isInteractive = Boolean(hitItem?.payload.docId);
        renderer.domElement.style.cursor = isInteractive ? "pointer" : "default";
        setHovered(isInteractive && hitItem ? hitItem.payload : null);
      }

      nodeItems.forEach((item) => {
        const isActive =
          Boolean(item.payload.docId) &&
          active.some(
            (a) => a.docId === item.payload.docId && a.page === item.payload.page
          );
        const isHovered = currentHovered === item.mesh && Boolean(item.payload.docId);

        const effectiveSpeed = isHovered ? item.speed * 0.15 : item.speed * speedMult;
        const angle = t * effectiveSpeed + item.phase;

        item.mesh.position.set(
          Math.cos(angle) * item.radius,
          Math.sin(angle) * item.radius * 0.8,
          Math.sin(angle + item.zTilt) * 0.7
        );

        const targetScale = isHovered ? 1.45 : isActive ? 1.25 : item.payload.docId ? 0.95 : 0.75;
        scaleVec.set(targetScale, targetScale, targetScale);
        item.mesh.scale.lerp(scaleVec, 0.15);

        item.ring.lookAt(camera.position);
        item.ring.material.opacity = isActive || isHovered ? 0.9 : 0.0;
      });

      renderer.clear();
      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(frameId);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerleave", handlePointerLeave);
      renderer.domElement.removeEventListener("click", handleClick);
      glowTex.dispose();
      petalGeo.dispose();
      outlineGeo.dispose();
      stemGeo.dispose();
      dotGeo.dispose();
      socketGeo.dispose();
      ringBorderGeo.dispose();
      innerOrbGeo.dispose();
      sparkleGeo.dispose();
      ringGeos.forEach((g) => g.dispose());
      nodeCoreGeo.dispose();
      nodeRingGeo.dispose();
      nodeCoreMat.dispose();
      disposableMaterials.forEach((m) => m.dispose());
      nodeMaterials.forEach((m) => m.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    rebuildRef.current?.();
  }, [docs, sources]);

  return (
    <div className="relative w-full h-72 flex items-center justify-center select-none">
      {hovered && (
        <span className="pointer-events-none absolute top-0 right-0 z-10 text-[11px] px-2.5 py-0.5 rounded-full bg-purple-500/20 text-lime border border-lime/30">
          {hovered.docName} (p.{hovered.page})
        </span>
      )}
      <div
        ref={mountRef}
        className="w-full h-full"
        aria-label="Constellation 3D Floria des sources"
      />
    </div>
  );
}
