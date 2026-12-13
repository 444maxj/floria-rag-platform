import { Canvas, useFrame } from "@react-three/fiber";
import { useRef, useMemo } from "react";
import * as THREE from "three";
import { colorOf } from "../lib/colors";

interface NodeData {
  position: [number, number, number];
  docId: string;
  docIndex: number;
  page: number;
}

function Sphere({
  nodes,
  activeCitations,
  busy,
}: {
  nodes: NodeData[];
  activeCitations: { docId: string; page: number }[];
  busy: boolean;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const rigRef = useRef<THREE.Group>(null);
  const coreRef = useRef<THREE.Mesh>(null);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colors = useMemo(() => {
    const arr = new Float32Array(nodes.length * 3);
    nodes.forEach((n, i) => {
      const col = colorOf(n.docIndex);
      const c = new THREE.Color(col.bg);
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    });
    return arr;
  }, [nodes]);

  useFrame(({ clock, mouse }) => {
    if (!meshRef.current || !rigRef.current) return;
    const t = clock.getElapsedTime();
    rigRef.current.rotation.y = t * 0.08;
    rigRef.current.rotation.x = mouse.y * 0.3;

    if (coreRef.current) {
      coreRef.current.rotation.y = t * (busy ? 2 : 0.4);
      coreRef.current.rotation.x = t * 0.3;
    }

    nodes.forEach((n, i) => {
      const isCited = activeCitations.some(
        (a) => a.docId === n.docId && a.page === n.page
      );
      const s = isCited ? 1.5 : 0.5;
      dummy.position.set(...n.position);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      meshRef.current!.setMatrixAt(i, dummy.matrix);
    });
    meshRef.current.instanceMatrix.needsUpdate = true;
    if (colors.length) {
      meshRef.current.instanceColor!.needsUpdate = true;
    }
  });

  return (
    <group ref={rigRef}>
      {/* Core wireframe */}
      <mesh ref={coreRef}>
        <icosahedronGeometry args={[0.6, 1]} />
        <meshBasicMaterial color="#ffffff" wireframe opacity={0.12} transparent />
      </mesh>

      {/* Page nodes */}
      <instancedMesh ref={meshRef} args={[undefined, undefined, nodes.length]}>
        <sphereGeometry args={[1, 8, 8]} />
        <meshBasicMaterial vertexColors />
        <instancedBufferAttribute
          attach="instanceColor"
          args={[colors, 3]}
        />
      </instancedMesh>
    </group>
  );
}

interface Props {
  docs: { id: string; name: string; pages: number }[];
  activeCitations: { docId: string; page: number }[];
  busy: boolean;
}

export function Constellation({ docs, activeCitations, busy }: Props) {
  const nodes = useMemo<NodeData[]>(() => {
    const result: NodeData[] = [];
    docs.forEach((doc, di) => {
      const totalPages = doc.pages || 10;
      for (let pg = 1; pg <= totalPages; pg++) {
        const phi = Math.acos(1 - (2 * pg) / (totalPages + 1));
        const theta = Math.PI * (1 + Math.sqrt(5)) * pg + di * 1.5;
        const r = 2 + di * 0.4;
        result.push({
          position: [
            r * Math.sin(phi) * Math.cos(theta),
            r * Math.sin(phi) * Math.sin(theta),
            r * Math.cos(phi),
          ],
          docId: doc.id,
          docIndex: di,
          page: pg,
        });
      }
    });
    return result;
  }, [docs]);

  if (nodes.length === 0) return null;

  return (
    <Canvas
      camera={{ position: [0, 0, 7], fov: 50 }}
      style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
      gl={{ alpha: true, antialias: true }}
    >
      <ambientLight intensity={0.5} />
      <Sphere nodes={nodes} activeCitations={activeCitations} busy={busy} />
    </Canvas>
  );
}
