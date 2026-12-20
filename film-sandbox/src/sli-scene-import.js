import * as THREE from "three";

const LIMITS = Object.freeze({ vertices: 300_000, faces: 200_000, triangles: 600_000 });

function assertFiniteArray(values, label) {
  if (!values || typeof values.length !== "number") throw new Error(label + " is missing.");
  for (const value of values) if (!Number.isFinite(value)) throw new Error(label + " contains a non-finite value.");
}

function projectLoop(points, dropAxis) {
  return points.map((point) => dropAxis === 0
    ? new THREE.Vector2(point.y, point.z)
    : dropAxis === 1 ? new THREE.Vector2(point.x, point.z) : new THREE.Vector2(point.x, point.y));
}

function faceProjectionAxis(points) {
  const normal = new THREE.Vector3();
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i], b = points[(i + 1) % points.length];
    normal.x += (a.y - b.y) * (a.z + b.z);
    normal.y += (a.z - b.z) * (a.x + b.x);
    normal.z += (a.x - b.x) * (a.y + b.y);
  }
  const absolute = [Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z)];
  const axis = absolute.indexOf(Math.max(...absolute));
  if (absolute[axis] < 1e-12) throw new Error("SLI face cannot be projected for triangulation.");
  return axis;
}

function triangulateFace(mesh, face) {
  const loops = [face.outerLoop, ...(face.holes || [])];
  const flatIndices = loops.flat();
  const points = flatIndices.map((index) => new THREE.Vector3(
    mesh.positions[index * 3], mesh.positions[index * 3 + 1], mesh.positions[index * 3 + 2]
  ));
  const outerCount = loops[0].length;
  const axis = faceProjectionAxis(points.slice(0, outerCount));
  const contour = projectLoop(points.slice(0, outerCount), axis);
  let offset = outerCount;
  const holes = loops.slice(1).map((loop) => {
    const projected = projectLoop(points.slice(offset, offset + loop.length), axis);
    offset += loop.length;
    return projected;
  });
  const triangles = THREE.ShapeUtils.triangulateShape(contour, holes);
  if (!triangles.length) throw new Error("SLI face triangulation produced no triangles.");
  const cornerByVertex = new Map();
  let cursor = 0;
  for (const loop of loops) for (const vertexIndex of loop) {
    cornerByVertex.set(vertexIndex, cursor++);
  }
  return triangles.map((triangle) => {
    // ShapeUtils may rotate a triangle's starting corner while preserving its
    // winding. Canonicalize that cyclic start so source vertex identity order
    // remains stable without reversing the triangulator's winding.
    const start = triangle.reduce(
      (best, value, index) => value < triangle[best] ? index : best,
      0,
    );
    const ordered = [...triangle.slice(start), ...triangle.slice(0, start)];
    return ordered.map((localIndex) => {
      const vertexIndex = flatIndices[localIndex];
      return { vertexIndex, cornerIndex: cornerByVertex.get(vertexIndex) };
    });
  });
}

function makeMaterial(document) {
  const color = document?.baseColor || [0.72, 0.75, 0.8, 1];
  return new THREE.MeshStandardMaterial({
    name: document?.name || "SLI Imported Material",
    color: new THREE.Color().setRGB(color[0], color[1], color[2]),
    opacity: color[3],
    transparent: color[3] < 1,
    metalness: document?.metallic ?? 0,
    roughness: document?.roughness ?? 1,
  });
}

function makeMeshGeometry(meshDocument) {
  const vertexCount = meshDocument.positions.length / 3;
  if (!Number.isInteger(vertexCount) || vertexCount < 3 || vertexCount > LIMITS.vertices) {
    throw new Error("SLI mesh exceeds the supported vertex budget.");
  }
  if (!Array.isArray(meshDocument.faces) || meshDocument.faces.length > LIMITS.faces) {
    throw new Error("SLI mesh exceeds the supported face budget.");
  }
  assertFiniteArray(meshDocument.positions, "SLI mesh positions");
  if (!Array.isArray(meshDocument.vertexIds) || meshDocument.vertexIds.length !== vertexCount ||
      new Set(meshDocument.vertexIds).size !== vertexCount || meshDocument.vertexIds.some((id) => typeof id !== "string" || !id)) {
    throw new Error("SLI mesh vertex identities are invalid.");
  }
  const positions = [];
  const sourceVertices = [];
  const sourceCorners = [];
  const sourceFaces = [];
  const faceMaterialIds = [];
  for (let faceIndex = 0; faceIndex < meshDocument.faces.length; faceIndex += 1) {
    const face = meshDocument.faces[faceIndex];
    const loops = [face.outerLoop, ...(face.holes || [])];
    const faceVertices = new Set();
    for (const loop of loops) {
      if (!Array.isArray(loop) || loop.length < 3 || loop.some((index) => !Number.isInteger(index) || index < 0 || index >= vertexCount)) {
        throw new Error("SLI face contains an invalid boundary loop.");
      }
      const local = new Set();
      for (let i = 0; i < loop.length; i += 1) {
        const index = loop[i];
        if (local.has(index) || faceVertices.has(index) || index === loop[(i + 1) % loop.length]) {
          throw new Error("SLI face boundary contains repeated vertices.");
        }
        local.add(index);
        faceVertices.add(index);
      }
    }
    const triangles = triangulateFace(meshDocument, face);
    for (const triangle of triangles) {
      faceMaterialIds.push(face.materialId ?? null);
      for (const corner of triangle) {
        const offset = corner.vertexIndex * 3;
        positions.push(meshDocument.positions[offset], meshDocument.positions[offset + 1], meshDocument.positions[offset + 2]);
        sourceVertices.push(corner.vertexIndex);
        sourceCorners.push(corner.cornerIndex);
        sourceFaces.push(faceIndex);
      }
    }
  }
  if (positions.length / 3 > LIMITS.triangles * 3) throw new Error("SLI triangulated scene exceeds the triangle budget.");
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const layers = Array.isArray(meshDocument.attributes) ? meshDocument.attributes : [];
  const edgeAttributeLayers = [];
  const cornerCount = meshDocument.faces.reduce((sum, face) =>
    sum + face.outerLoop.length + (face.holes || []).reduce((n, hole) => n + hole.length, 0), 0);
  const faceCount = meshDocument.faces.length;
  for (const layer of layers) {
    if (!layer || !ArrayBuffer.isView(layer.data) || !Number.isInteger(layer.itemSize) || layer.itemSize < 1 || layer.itemSize > 16) {
      throw new Error("SLI mesh attribute metadata is invalid.");
    }
    if (layer.domain === "edge") {
      edgeAttributeLayers.push({ name: layer.name, itemSize: layer.itemSize, semantic: layer.semantic || "custom" });
      continue;
    }
    if (!["vertex", "corner", "face"].includes(layer.domain)) {
      throw new Error("SLI mesh attribute domain is unsupported.");
    }
    const domainCount = layer.domain === "vertex" ? vertexCount : layer.domain === "face" ? faceCount : cornerCount;
    if (layer.data.length !== domainCount * layer.itemSize) {
      throw new Error("SLI render attribute length does not match its declared domain.");
    }
    assertFiniteArray(layer.data, "SLI mesh attribute " + layer.name);
    const sourceMap = layer.domain === "vertex" ? sourceVertices : layer.domain === "face" ? sourceFaces : sourceCorners;
    const Ctor = layer.data.constructor;
    const output = new Ctor(sourceMap.length * layer.itemSize);
    for (let i = 0; i < sourceMap.length; i += 1) {
      const sourceOffset = sourceMap[i] * layer.itemSize;
      for (let component = 0; component < layer.itemSize; component += 1) {
        output[i * layer.itemSize + component] = layer.data[sourceOffset + component];
      }
    }
    const semanticNames = { normal: "normal", tangent: "tangent", uv: "uv", color: "color" };
    const attributeName = semanticNames[layer.semantic] || layer.name;
    if (geometry.getAttribute(attributeName)) throw new Error("SLI mesh contains duplicate render attribute semantics: " + attributeName);
    geometry.setAttribute(attributeName, new THREE.BufferAttribute(output, layer.itemSize, Boolean(layer.normalized)));
  }
  geometry.userData.sliEdgeAttributeLayers = edgeAttributeLayers;
  if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
  if (Array.isArray(meshDocument.morphTargets) && meshDocument.morphTargets.length) {
    geometry.morphAttributes.position = meshDocument.morphTargets.map((target) => {
      if (!(target.positionDeltas instanceof Float32Array) || target.positionDeltas.length !== vertexCount * 3) {
        throw new Error("SLI morph target position data is invalid.");
      }
      assertFiniteArray(target.positionDeltas, "SLI morph target");
      const deltas = new Float32Array(sourceVertices.length * 3);
      for (let i = 0; i < sourceVertices.length; i += 1) {
        const sourceOffset = sourceVertices[i] * 3;
        deltas.set(target.positionDeltas.subarray(sourceOffset, sourceOffset + 3), i * 3);
      }
      const attribute = new THREE.Float32BufferAttribute(deltas, 3);
      attribute.name = target.name;
      return attribute;
    });
    geometry.morphTargetsRelative = true;
  }
  const vertexIds = Array.isArray(meshDocument.vertexIds) ? meshDocument.vertexIds : [];
  geometry.userData.sliVertexIds = sourceVertices.map((index) => vertexIds[index] ?? String(index));
  geometry.userData.sliFaceIds = sourceFaces.map((index) => meshDocument.faces[index]?.id ?? String(index));
  geometry.userData.sliSourceVertexIndices = sourceVertices;
  geometry.userData.sliSourceCornerIndices = sourceCorners;
  geometry.userData.sliSourceFaceIndices = sourceFaces;
  return { geometry, faceMaterialIds };
}

/** Builds a detached, validated Three.js group. Caller attaches it only after the full build succeeds. */
export function createSliSceneGroup(snapshot) {
  if (!snapshot || snapshot.schemaVersion !== 3 || typeof snapshot.id !== "string" ||
      !snapshot.scene || !Array.isArray(snapshot.scene.objects) ||
      !Array.isArray(snapshot.meshes) || !Array.isArray(snapshot.materials)) {
    throw new Error("Unsupported or incomplete SLI project scene snapshot.");
  }
  if (snapshot.scene.objects.length > 100_000 || snapshot.meshes.length > 50_000 || snapshot.materials.length > 50_000) {
    throw new Error("SLI project scene exceeds the import object budget.");
  }
  const meshById = new Map(snapshot.meshes.map((mesh) => [mesh.id, mesh]));
  const materialById = new Map(snapshot.materials.map((material) => [material.id, material]));
  const objectById = new Map();
  const objectDocuments = new Map(snapshot.scene.objects.map((object) => [object.id, object]));
  if (objectDocuments.size !== snapshot.scene.objects.length) throw new Error("SLI scene object IDs must be unique.");
  for (const object of snapshot.scene.objects) {
    const ancestors = new Set([object.id]);
    let parentId = object.parentId ?? null;
    while (parentId !== null) {
      if (ancestors.has(parentId)) throw new Error("SLI scene hierarchy contains a parent cycle.");
      ancestors.add(parentId);
      const parent = objectDocuments.get(parentId);
      if (!parent) throw new Error("SLI scene object references an unknown parent.");
      parentId = parent.parentId ?? null;
    }
  }
  const root = new THREE.Group();
  root.name = "SLI Project — " + (snapshot.name || snapshot.id);
  root.userData.sliProject = { id: snapshot.id, name: snapshot.name, projectRevision: snapshot.projectRevision, sceneRevision: snapshot.scene.revision };
  const nodes = [];
  for (const object of snapshot.scene.objects) {
    if (!object || typeof object.id !== "string" || objectById.has(object.id)) throw new Error("SLI scene contains a missing or duplicate object ID.");
    const node = new THREE.Group();
    node.name = object.name || object.id;
    node.visible = object.visible !== false;
    node.position.fromArray(object.transform?.position || [0, 0, 0]);
    node.quaternion.fromArray(object.transform?.rotation || [0, 0, 0, 1]);
    node.scale.fromArray(object.transform?.scale || [1, 1, 1]);
    if (![...node.position.toArray(), ...node.quaternion.toArray(), ...node.scale.toArray()].every(Number.isFinite)) {
      throw new Error("SLI scene object has a non-finite transform.");
    }
    node.userData.sliObject = { id: object.id, kind: object.kind, parentId: object.parentId ?? null, locked: Boolean(object.locked) };
    objectById.set(object.id, node);
    nodes.push({ object, node });
  }
  const materialCache = new Map();
  const resolveMaterial = (id) => {
    if (materialCache.has(id)) return materialCache.get(id);
    const document = materialById.get(id);
    if (!document) throw new Error("SLI scene references an unavailable material: " + id);
    const material = makeMaterial(document);
    materialCache.set(id, material);
    return material;
  };
  for (const { object, node } of nodes) {
    if (object.kind === "mesh") {
      const meshDocument = meshById.get(object.meshId);
      if (!meshDocument) throw new Error("SLI scene references an unavailable mesh: " + object.meshId);
      const { geometry, faceMaterialIds } = makeMeshGeometry(meshDocument);
      const materialIds = [...new Set([
        ...(Array.isArray(object.materialIds) ? object.materialIds : []),
        ...faceMaterialIds.filter(Boolean),
      ])];
      const materials = materialIds.length ? materialIds.map(resolveMaterial) : [makeMaterial(null)];
      const materialIndex = new Map(materialIds.map((id, index) => [id, index]));
      let groupStart = 0;
      while (groupStart < faceMaterialIds.length) {
        const current = faceMaterialIds[groupStart] ?? materialIds[0] ?? null;
        let groupEnd = groupStart + 1;
        while (groupEnd < faceMaterialIds.length && (faceMaterialIds[groupEnd] ?? materialIds[0] ?? null) === current) groupEnd += 1;
        geometry.addGroup(groupStart * 3, (groupEnd - groupStart) * 3, current === null ? 0 : (materialIndex.get(current) ?? 0));
        groupStart = groupEnd;
      }
      const mesh = new THREE.Mesh(geometry, materials);
      mesh.name = object.name || "SLI Mesh";
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.sliMeshId = meshDocument.id;
      mesh.userData.sliObjectId = object.id;
      node.add(mesh);
    }
  }
  for (const { object, node } of nodes) {
    const parent = object.parentId === null ? root : objectById.get(object.parentId);
    if (!parent) throw new Error("SLI scene object references an unavailable parent.");
    parent.add(node);
  }
  return root;
}

export function disposeSliSceneGroup(root) {
  if (!root) return;
  root.traverse((node) => {
    if (node.geometry) node.geometry.dispose();
    const materials = Array.isArray(node.material) ? node.material : node.material ? [node.material] : [];
    for (const material of materials) material.dispose();
  });
}
