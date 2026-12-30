import { notFound } from "next/navigation";
import * as THREE from "three";
import { previewMesh } from "@/lib/pages/mesh";
import { AskPreview, LoaderPreview, LookPreview, MatchPreview } from "./LoaderPreview";

export const metadata = { title: "Print page loading", robots: { index: false } };

/** DEV ONLY: the Benchy loading screen, played with made-up progress, and each step on its own. 404 in production. */
export default async function Page({ searchParams }: { searchParams: Promise<{ match?: string; ask?: string; look?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const q = await searchParams;
  if (q.ask !== undefined) return <AskPreview />;
  // A made-up model: a knot standing up, as a triangle list in mm.
  const knot = new THREE.TorusKnotGeometry(18, 6, 220, 24).toNonIndexed().rotateX(Math.PI / 2).getAttribute("position").array as Float32Array;
  const mesh = previewMesh(Float32Array.from(knot));
  if (q.look !== undefined) return <LookPreview mesh={mesh} />;
  if (q.match !== undefined) {
    // Bands of colour, one for each of the four in the preview.
    const bytes = Buffer.from(mesh.parts[0].at, "base64"), size = Math.floor(bytes.length / 18 / 4) * 18;
    return <MatchPreview mesh={{ ...mesh, parts: [2, 1, 4, 3].map((n, i) => ({ n, at: bytes.subarray(i * size, (i + 1) * size).toString("base64") })) }} />;
  }
  return <LoaderPreview />;
}
