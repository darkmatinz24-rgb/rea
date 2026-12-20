const MAX_BYTES = 100 * 1024 * 1024;
const MAX_ROUTE_POINTS = 100_000;
const MAX_MARKERS = 2_000;

function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function isName(value, max = 200) { return typeof value === "string" && value.trim().length > 0 && value.length <= max; }
function isVector(value) { return isRecord(value) && [value.x, value.y, value.z].every(Number.isFinite); }
function isQuaternion(value) {
  if (!isRecord(value) || ![value.x, value.y, value.z, value.w].every(Number.isFinite)) return false;
  const length = Math.hypot(value.x, value.y, value.z, value.w);
  return length > 0.999 && length < 1.001;
}

export function validateEnvironmentManifest(input) {
  if (!isRecord(input) || input.packageVersion !== 1) throw new Error("Unsupported environment package manifest.");
  if (!isName(input.packageId) || !isName(input.name, 160)) throw new Error("Environment package identity is invalid.");
  if (!["stage", "prop", "directed"].includes(input.kind)) throw new Error("Environment package kind is unsupported.");
  if (!Number.isFinite(Date.parse(input.createdAt))) throw new Error("Environment package timestamp is invalid.");
  const axis = input.coordinateSystem;
  if (!isRecord(axis) || axis.handedness !== "right" || axis.upAxis !== "Y" || axis.linearUnit !== "meter") throw new Error("Environment package must use right-handed, Y-up coordinates in meters.");
  const geometry = input.geometry;
  if (!isRecord(geometry) || !isName(geometry.fileName, 180) || /[\\/]/.test(geometry.fileName) ||
      geometry.format !== "glb" || geometry.mimeType !== "model/gltf-binary" ||
      !Number.isSafeInteger(geometry.byteLength) || geometry.byteLength < 1 || geometry.byteLength > MAX_BYTES) {
    throw new Error("Environment geometry descriptor is invalid or exceeds the 100 MB limit.");
  }
  if (!Array.isArray(input.routes) || !Array.isArray(input.cameraMarkers) || !Array.isArray(input.tags)) throw new Error("Environment routes, camera markers and tags must be arrays.");
  if (input.routes.length > 500 || input.cameraMarkers.length > MAX_MARKERS || input.tags.length > 100) throw new Error("Environment metadata exceeds supported limits.");
  const routeIds = new Set(); let pointCount = 0;
  for (const route of input.routes) {
    if (!isRecord(route) || !isName(route.id, 120) || routeIds.has(route.id) || !isName(route.name, 160) ||
        !["vehicle", "actor", "camera", "general"].includes(route.purpose) || typeof route.loop !== "boolean" ||
        !Array.isArray(route.points) || route.points.length < 2) throw new Error("Environment route metadata is invalid.");
    routeIds.add(route.id); pointCount += route.points.length;
    if (pointCount > MAX_ROUTE_POINTS || !route.points.every(isVector)) throw new Error("Environment route points are invalid or exceed the supported limit.");
  }
  const markerIds = new Set();
  for (const marker of input.cameraMarkers) {
    if (!isRecord(marker) || !isName(marker.id, 120) || markerIds.has(marker.id) || !isName(marker.name, 160) ||
        !isVector(marker.position) || !isQuaternion(marker.rotation)) throw new Error("Environment camera marker is invalid.");
    markerIds.add(marker.id);
    if (marker.lensMm !== undefined && (!Number.isFinite(marker.lensMm) || marker.lensMm < 8 || marker.lensMm > 400)) throw new Error("Camera marker lens must be between 8 mm and 400 mm.");
    if (marker.shotType !== undefined && !["wide", "medium", "close-up", "aerial", "tracking"].includes(marker.shotType)) throw new Error("Camera marker shot type is unsupported.");
  }
  if (!input.tags.every(tag => isName(tag, 48))) throw new Error("Environment tags are invalid.");
  return input;
}

export async function readEnvironmentPackage(manifestFile, geometryFile) {
  if (!manifestFile || !geometryFile || !/\.json$/i.test(manifestFile.name) || !/\.glb$/i.test(geometryFile.name)) {
    throw new Error("Select both the environment manifest (.json) and its GLB geometry file.");
  }
  if (manifestFile.size <= 0 || manifestFile.size > 2 * 1024 * 1024) throw new Error("Environment manifest is empty or exceeds 2 MB.");
  const manifest = validateEnvironmentManifest(JSON.parse(await manifestFile.text()));
  if (geometryFile.size !== manifest.geometry.byteLength) throw new Error("The selected GLB size does not match the manifest. Choose the matching geometry file.");
  if (geometryFile.size > MAX_BYTES) throw new Error("The environment GLB exceeds the 100 MB import limit.");
  return { manifest, geometryFile };
}

export function cloneEnvironmentMetadata(manifest) {
  return {
    packageId: manifest.packageId, name: manifest.name, kind: manifest.kind,
    routes: manifest.routes.map(route => ({ ...route, points: route.points.map(point => ({ ...point })) })),
    cameraMarkers: manifest.cameraMarkers.map(marker => ({ ...marker, position: { ...marker.position }, rotation: { ...marker.rotation } })),
    tags: [...manifest.tags],
  };
}