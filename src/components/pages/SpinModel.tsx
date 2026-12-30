"use client";
import { Canvas } from "@react-three/fiber";
import { Environment, Lightformer, OrbitControls } from "@react-three/drei";
import { useReducedMotion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import type { PreviewMesh } from "@/lib/pages/mesh";

/** The model in its filament colours, turning until you take hold of it. `colours` is by the file's colour number. */
export default function SpinModel({ mesh, colours, fallback }: { mesh: PreviewMesh; colours: Record<number, string>; fallback: string }) {
  const still = useReducedMotion();
  const [held, setHeld] = useState(false);
  const parts = useMemo(() => {
    const side = Math.max(...mesh.mm, 1e-6);
    return mesh.parts.map(({ n, at }) => {
      const raw = Uint8Array.from(atob(at), (c) => c.charCodeAt(0));
      const q = new Uint16Array(raw.buffer);
      const p = new Float32Array(q.length);
      // Longest side 1, middle of it at 0, and up is up (printers use z, three.js y).
      for (let i = 0; i < q.length; i += 3) {
        p[i] = q[i] / 65535 - mesh.mm[0] / side / 2;
        p[i + 1] = q[i + 2] / 65535 - mesh.mm[2] / side / 2;
        p[i + 2] = mesh.mm[1] / side / 2 - q[i + 1] / 65535;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(p, 3));
      g.computeVertexNormals();
      return { n, g };
    });
  }, [mesh]);
  useEffect(() => () => parts.forEach((x) => x.g.dispose()), [parts]);
  // Far enough back that no corner leaves the picture as it turns.
  const reach = Math.hypot(...mesh.mm) / Math.max(...mesh.mm, 1e-6) / 2;
  const back = reach / Math.sin((15 * Math.PI) / 180);
  return (
    <Canvas dpr={[1, 2]} camera={{ fov: 32, near: 0.05, far: 30, position: [back * 0.52, back * 0.42, back * 0.74] }} gl={{ antialias: true, alpha: true }} role="img" aria-label="The model in 3D. Drag to turn it." fallback={<p>Your browser can&apos;t show 3D.</p>}>
      <hemisphereLight args={["#ffffff", "#4a4060", 1.1]} />
      <directionalLight position={[3, 5, 4]} intensity={1.7} />
      <directionalLight position={[-4, 2, -3]} intensity={0.7} color="#cfe4ff" />
      <Environment resolution={64}>
        <Lightformer form="rect" intensity={2.2} position={[0, 5, -6]} scale={[12, 4, 1]} />
        <Lightformer form="rect" intensity={1.4} position={[-6, 2, 2]} rotation-y={Math.PI / 2} scale={[8, 3, 1]} />
      </Environment>
      {parts.map(({ n, g }) => (
        <mesh key={n} geometry={g}>
          <meshStandardMaterial color={colours[n] ?? fallback} roughness={0.5} side={THREE.DoubleSide} />
        </mesh>
      ))}
      <OrbitControls enablePan={false} enableZoom={false} autoRotate={!still && !held} autoRotateSpeed={1.6} onStart={() => setHeld(true)} />
    </Canvas>
  );
}
