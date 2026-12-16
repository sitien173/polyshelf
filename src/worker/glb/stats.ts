import { type Document, NodeIO } from "@gltf-transform/core";

export type ModelStats = {
  vertices: number;
  triangles: number;
  materials: number;
  textures: number;
  bbox: { x: number; y: number; z: number };
  sizeBytes: number;
};

function primitiveTriangles(mode: number, indices: number): number {
  if (mode === 4) return Math.floor(indices / 3);
  if (mode === 5 || mode === 6) return Math.max(indices - 2, 0);
  return 0;
}

function countGeometry(doc: Document) {
  let vertices = 0;
  let triangles = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const position = prim.getAttribute("POSITION");
      vertices += position?.getCount() ?? 0;
      const count = prim.getIndices()?.getCount() ?? position?.getCount() ?? 0;
      triangles += primitiveTriangles(prim.getMode(), count);
    }
  }
  return { vertices, triangles };
}

/** Counts the geometry and measures the scene bounds in glTF units (meters). */
export async function glbStats(buf: Buffer): Promise<ModelStats> {
  const doc = await new NodeIO().readBinary(new Uint8Array(buf));
  const root = doc.getRoot();
  const { vertices, triangles } = countGeometry(doc);

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const scene of root.listScenes()) {
    scene.traverse((node) => {
      const mesh = node.getMesh();
      if (!mesh) return;
      const world = node.getWorldMatrix();
      for (const prim of mesh.listPrimitives()) {
        const position = prim.getAttribute("POSITION");
        if (!position) continue;
        const lo = position.getMin([0, 0, 0]);
        const hi = position.getMax([0, 0, 0]);
        for (let i = 0; i < 8; i++) {
          const p = [
            i & 1 ? hi[0] : lo[0],
            i & 2 ? hi[1] : lo[1],
            i & 4 ? hi[2] : lo[2],
          ];
          for (let axis = 0; axis < 3; axis++) {
            const v =
              world[axis] * p[0] +
              world[4 + axis] * p[1] +
              world[8 + axis] * p[2] +
              world[12 + axis];
            min[axis] = Math.min(min[axis], v);
            max[axis] = Math.max(max[axis], v);
          }
        }
      }
    });
  }
  const size = (axis: number) =>
    Number.isFinite(min[axis]) ? max[axis] - min[axis] : 0;

  return {
    vertices,
    triangles,
    materials: root.listMaterials().length,
    textures: root.listTextures().length,
    bbox: { x: size(0), y: size(1), z: size(2) },
    sizeBytes: buf.length,
  };
}
