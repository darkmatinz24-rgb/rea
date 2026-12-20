import * as THREE from "three";
import RAPIER from "rapier";

const PHYSICS_CHECKPOINT_VERSION = 1;
const FIXED_STEP = 1 / 60;
const MAX_SUBSTEPS = 13;
const DEFAULT_SETTINGS = {
  type: "dynamic",
  mass: 1,
  friction: 0.7,
  restitution: 0.05,
};
const clamp = (value, min, max) =>
  Math.min(max, Math.max(min, Number(value) || 0));

export async function createPhysicsSystem() {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = FIXED_STEP;
  const eventQueue = new RAPIER.EventQueue(true);
  const bodies = new Map();
  const actorProxies = new Map();
  const actorColliderOwners = new Map();
  const propColliderOwners = new Map();
  const actorPropContacts = new Map();
  const impactEvents = [];
  let staticBodies = [];
  let accumulator = 0;
  let simulationTime = 0;
  let enabled = false;

  function destroyStaticBodies() {
    for (const body of staticBodies) world.removeRigidBody(body);
    staticBodies = [];
  }

  function setEnvironment(meshes = [], imported = false) {
    destroyStaticBodies();
    if (!imported || !meshes.length) {
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(5000, 0.1, 5000)
          .setTranslation(0, -0.1, 0)
          .setFriction(0.9),
        body,
      );
      staticBodies.push(body);
      return;
    }
    for (const mesh of meshes) {
      const geometry = mesh?.geometry;
      const position = geometry?.attributes?.position;
      if (!position || position.count < 3) continue;
      mesh.updateWorldMatrix(true, false);
      const vertices = new Float32Array(position.count * 3);
      const point = new THREE.Vector3();
      for (let i = 0; i < position.count; i++) {
        point
          .set(position.getX(i), position.getY(i), position.getZ(i))
          .applyMatrix4(mesh.matrixWorld);
        vertices[i * 3] = point.x;
        vertices[i * 3 + 1] = point.y;
        vertices[i * 3 + 2] = point.z;
      }
      let indices;
      if (geometry.index) indices = Uint32Array.from(geometry.index.array);
      else {
        if (position.count % 3 !== 0) continue;
        indices = new Uint32Array(position.count);
        for (let i = 0; i < position.count; i++) indices[i] = i;
      }
      if (indices.length < 3 || indices.length % 3 !== 0) continue;
      try {
        const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
        world.createCollider(
          RAPIER.ColliderDesc.trimesh(vertices, indices)
            .setFriction(0.9)
            .setRestitution(0),
          body,
        );
        staticBodies.push(body);
      } catch (error) {
        console.warn(
          "Skipping unsupported environment collision mesh:",
          mesh.name,
          error,
        );
      }
    }
    if (!staticBodies.length) {
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      const bounds = new THREE.Box3();
      for (const mesh of meshes)
        bounds.union(new THREE.Box3().setFromObject(mesh));
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(
          Math.max(1, size.x / 2),
          0.1,
          Math.max(1, size.z / 2),
        ).setTranslation(center.x, bounds.min.y - 0.1, center.z),
        body,
      );
      staticBodies.push(body);
    }
  }

  function getLocalBounds(model) {
    model.updateWorldMatrix(true, true);
    const inverseRoot = model.matrixWorld.clone().invert();
    const bounds = new THREE.Box3();
    const relative = new THREE.Matrix4();
    const point = new THREE.Vector3();
    let found = false;
    model.traverse((node) => {
      if (!node.isMesh || !node.geometry?.attributes?.position) return;
      const geometry = node.geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      if (!geometry.boundingBox || geometry.boundingBox.isEmpty()) return;
      relative.multiplyMatrices(inverseRoot, node.matrixWorld);
      const box = geometry.boundingBox;
      for (let mask = 0; mask < 8; mask++) {
        point
          .set(
            mask & 1 ? box.max.x : box.min.x,
            mask & 2 ? box.max.y : box.min.y,
            mask & 4 ? box.max.z : box.min.z,
          )
          .applyMatrix4(relative);
        bounds.expandByPoint(point);
      }
      found = true;
    });
    return found ? bounds : null;
  }

  function bodyCenter(model, localCenter) {
    return localCenter
      .clone()
      .multiply(model.scale)
      .applyQuaternion(model.quaternion)
      .add(model.position);
  }

  function addProp(prop, settings = {}) {
    if (
      !prop?.model ||
      prop.attachment ||
      prop.model.userData.isBackgroundPlane
    )
      return null;
    removeProp(prop.id);
    const localBounds = getLocalBounds(prop.model);
    if (!localBounds || localBounds.isEmpty()) return null;
    const config = {
      ...DEFAULT_SETTINGS,
      ...(prop.physics || {}),
      ...settings,
    };
    const scale = prop.model.scale;
    const half = localBounds
      .getSize(new THREE.Vector3())
      .multiply(
        new THREE.Vector3(
          Math.abs(scale.x),
          Math.abs(scale.y),
          Math.abs(scale.z),
        ),
      )
      .multiplyScalar(0.5);
    half.set(
      Math.max(0.05, half.x),
      Math.max(0.05, half.y),
      Math.max(0.05, half.z),
    );
    const centerLocal = localBounds.getCenter(new THREE.Vector3());
    const center = bodyCenter(prop.model, centerLocal);
    const rotation = prop.model.quaternion;
    const desc =
      config.type === "fixed"
        ? RAPIER.RigidBodyDesc.fixed()
        : RAPIER.RigidBodyDesc.dynamic()
            .setCanSleep(true)
            .setCcdEnabled(true)
            .setLinearDamping(0.04)
            .setAngularDamping(0.08);
    desc.setTranslation(center.x, center.y, center.z);
    desc.setRotation({
      x: rotation.x,
      y: rotation.y,
      z: rotation.z,
      w: rotation.w,
    });
    const body = world.createRigidBody(desc);
    const colliderDesc = RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z)
      .setFriction(clamp(config.friction, 0, 2))
      .setRestitution(clamp(config.restitution, 0, 1));
    if (config.type !== "fixed")
      colliderDesc.setMass(clamp(config.mass, 0.1, 10000));
    colliderDesc
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
      .setCollisionGroups(0x00040003);
    const collider = world.createCollider(colliderDesc, body);
    propColliderOwners.set(collider.handle, prop.id);
    bodies.set(prop.id, {
      prop,
      body,
      collider,
      centerLocal,
      initialTranslation: { x: center.x, y: center.y, z: center.z },
      initialRotation: {
        x: rotation.x,
        y: rotation.y,
        z: rotation.z,
        w: rotation.w,
      },
      settings: config,
      savedSleeping: false,
    });
    prop.physics = { ...config };
    return bodies.get(prop.id);
  }

  function removeProp(id) {
    const record = bodies.get(id);
    if (!record) return false;
    propColliderOwners.delete(record.collider.handle);
    for (const contacts of actorPropContacts.values()) contacts.delete(id);
    world.removeRigidBody(record.body);
    bodies.delete(id);
    return true;
  }

  function addActorProxy(actorId, bounds) {
    if (typeof actorId !== "string" || !actorId || !bounds?.isBox3 || bounds.isEmpty())
      return false;
    removeActorProxy(actorId);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const radius = Math.max(0.12, Math.min(0.55, Math.max(size.x, size.z) * 0.25));
    const halfHeight = Math.max(0.05, size.y * 0.5 - radius);
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(center.x, center.y, center.z),
    );
    const collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(halfHeight, radius)
        .setSensor(true)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
        .setCollisionGroups(0x00020004),
      body,
    );
    const proxy = { actorId, body, collider, radius, halfHeight };
    actorProxies.set(actorId, proxy);
    actorColliderOwners.set(collider.handle, actorId);
    actorPropContacts.set(actorId, new Set());
    return true;
  }

  function updateActorProxy(actorId, bounds) {
    const proxy = actorProxies.get(actorId);
    if (!proxy || !bounds?.isBox3 || bounds.isEmpty()) return false;
    const center = bounds.getCenter(new THREE.Vector3());
    proxy.body.setNextKinematicTranslation({ x: center.x, y: center.y, z: center.z });
    return true;
  }

  function removeActorProxy(actorId) {
    const proxy = actorProxies.get(actorId);
    if (!proxy) return false;
    actorColliderOwners.delete(proxy.collider.handle);
    actorProxies.delete(actorId);
    actorPropContacts.delete(actorId);
    world.removeRigidBody(proxy.body);
    return true;
  }

  function processCollisionEvents() {
    eventQueue.drainCollisionEvents((handleA, handleB, started) => {
      const actorId = actorColliderOwners.get(handleA) || actorColliderOwners.get(handleB);
      const propId = propColliderOwners.get(handleA) || propColliderOwners.get(handleB);
      const otherPropId = propColliderOwners.get(handleA) && propColliderOwners.get(handleB)
        ? (propColliderOwners.get(handleA) === propId ? propColliderOwners.get(handleB) : propColliderOwners.get(handleA))
        : null;
      if (actorId && propId) {
        const contacts = actorPropContacts.get(actorId);
        if (started) contacts?.add(propId);
        else contacts?.delete(propId);
      } else if (started && propId) {
        impactEvents.push({
          propId,
          otherPropId,
          time: simulationTime,
          source: "rapier-collision",
        });
        if (impactEvents.length > 128) impactEvents.shift();
      }
    });
  }

  function isActorTouchingProp(actorId, propId) {
    return actorPropContacts.get(actorId)?.has(propId) || false;
  }

  function getPropPosition(id, target = new THREE.Vector3()) {
    const record = bodies.get(id);
    if (!record) return null;
    const position = record.body.translation();
    return target.set(position.x, position.y, position.z);
  }

  function drainImpactEvents() {
    return impactEvents.splice(0, impactEvents.length);
  }

  function updateProp(prop) {
    const record = bodies.get(prop?.id);
    if (!record) return false;
    const settings = { ...record.settings };
    removeProp(prop.id);
    return !!addProp(prop, settings);
  }

  function updateSettings(id, settings) {
    const record = bodies.get(id);
    if (!record) return false;
    record.settings = { ...record.settings, ...settings };
    record.prop.physics = { ...record.settings };
    record.collider.setFriction(clamp(record.settings.friction, 0, 2));
    record.collider.setRestitution(clamp(record.settings.restitution, 0, 1));
    if (record.settings.type === "fixed")
      record.body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
    else {
      record.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      record.collider.setMass(clamp(record.settings.mass, 0.1, 10000));
    }
    record.savedSleeping = false;
    return true;
  }

  function dropProp(id, height = 3) {
    const record = bodies.get(id);
    if (!record || record.settings.type === "fixed") return false;
    const current = record.body.translation();
    record.body.setTranslation(
      { x: current.x, y: current.y + clamp(height, 0.5, 20), z: current.z },
      true,
    );
    record.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    record.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    record.body.wakeUp();
    record.savedSleeping = false;
    return true;
  }

  function attachProp(id, position, rotation) {
    const record = bodies.get(id);
    if (!record || record.settings.type === "fixed" ||
        !position || !rotation ||
        ![position.x, position.y, position.z, rotation.x, rotation.y, rotation.z, rotation.w].every(Number.isFinite))
      return false;
    if (!record.attached) {
      record.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
      record.attached = true;
    }
    record.body.setNextKinematicTranslation({ x: position.x, y: position.y, z: position.z });
    record.body.setNextKinematicRotation({ x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w });
    record.body.wakeUp();
    record.savedSleeping = false;
    return true;
  }

  function releaseProp(id, velocity = { x: 0, y: 0, z: 0 }) {
    const record = bodies.get(id);
    if (!record || record.settings.type === "fixed" ||
        !velocity || ![velocity.x, velocity.y, velocity.z].every(Number.isFinite) ||
        Math.hypot(velocity.x, velocity.y, velocity.z) > 20)
      return false;
    record.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    record.body.setLinvel({ x: velocity.x, y: velocity.y, z: velocity.z }, true);
    record.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    record.attached = false;
    record.body.wakeUp();
    record.savedSleeping = false;
    return true;
  }

  function resetProp(id) {
    const record = bodies.get(id);
    if (!record) return false;
    record.attached = false;
    record.body.setBodyType(
      record.settings.type === "fixed"
        ? RAPIER.RigidBodyType.Fixed
        : RAPIER.RigidBodyType.Dynamic,
      true,
    );
    record.body.setTranslation(record.initialTranslation, true);
    record.body.setRotation(record.initialRotation, true);
    record.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    record.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    record.body.wakeUp();
    record.savedSleeping = false;
    return true;
  }

  function resetAllProps() {
    for (const id of bodies.keys()) resetProp(id);
    simulationTime = 0;
    accumulator = 0;
    impactEvents.length = 0;
    checkpoints.length = 0;
    actorPropContacts.forEach((contacts) => contacts.clear());
    eventQueue.drainCollisionEvents(() => {});
    syncAllVisuals();
    return bodies.size;
  }

  function syncVisual(record) {
    const t = record.body.translation();
    const q = record.body.rotation();
    const model = record.prop.model;
    model.quaternion.set(q.x, q.y, q.z, q.w);
    const offset = record.centerLocal
      .clone()
      .multiply(model.scale)
      .applyQuaternion(model.quaternion);
    model.position.set(t.x - offset.x, t.y - offset.y, t.z - offset.z);
    model.updateWorldMatrix(true, true);
    record.prop.collisionBox?.setFromObject(model);
  }

  let lastTimeScale = 1;

  function step(delta, timeScale = 1) {
    if (!enabled) return;
    const safeDelta = Math.min(Math.max(0, Number(delta) || 0), FIXED_STEP * MAX_SUBSTEPS);
    lastTimeScale = clamp(timeScale, 0, 4);
    accumulator = Math.min(
      accumulator + safeDelta * lastTimeScale,
      FIXED_STEP * MAX_SUBSTEPS,
    );
    let count = 0;
    while (accumulator >= FIXED_STEP && count < MAX_SUBSTEPS) {
      fixedStepOnce();
      accumulator -= FIXED_STEP;
      count++;
    }
    for (const record of bodies.values()) {
      syncVisual(record);
      if (record.body.isSleeping()) {
        if (!record.savedSleeping) {
          record.savedSleeping = true;
          record.prop.onPhysicsSleep?.();
        }
      } else record.savedSleeping = false;
    }
  }

  const PHYSICS_CHECKPOINT_VERSION = 1;
  const MAX_CHECKPOINTS = 24;
  const checkpoints = [];

  function fixedStepOnce() {
    world.timestep = FIXED_STEP;
    world.step(eventQueue);
    simulationTime += FIXED_STEP;
    processCollisionEvents();
  }

  function syncAllVisuals() {
    for (const record of bodies.values()) {
      syncVisual(record);
      record.savedSleeping = record.body.isSleeping();
    }
  }

  function captureCheckpoint() {
    const props = [...bodies.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, record]) => {
      const t = record.body.translation();
      const q = record.body.rotation();
      const v = record.body.linvel();
      const w = record.body.angvel();
      return {
        id,
        translation: { x: t.x, y: t.y, z: t.z },
        rotation: { x: q.x, y: q.y, z: q.z, w: q.w },
        linearVelocity: { x: v.x, y: v.y, z: v.z },
        angularVelocity: { x: w.x, y: w.y, z: w.z },
        attached: !!record.attached,
        sleeping: record.body.isSleeping(),
      };
    });
    const checkpoint = {
      schemaVersion: PHYSICS_CHECKPOINT_VERSION,
      simulationTime,
      accumulator,
      gravity: { x: world.gravity.x, y: world.gravity.y, z: world.gravity.z },
      props,
      actors: [...actorProxies.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, proxy]) => {
        const position = proxy.body.translation();
        return { id, position: { x: position.x, y: position.y, z: position.z },
          contacts: [...(actorPropContacts.get(id) || [])].sort() };
      }),
    };
    checkpoints.push(checkpoint);
    if (checkpoints.length > MAX_CHECKPOINTS) checkpoints.shift();
    return JSON.parse(JSON.stringify(checkpoint));
  }

  function restoreCheckpoint(checkpoint) {
    if (!checkpoint || checkpoint.schemaVersion !== PHYSICS_CHECKPOINT_VERSION ||
        !Number.isFinite(checkpoint.simulationTime) || checkpoint.simulationTime < 0 ||
        !Number.isFinite(checkpoint.accumulator) || checkpoint.accumulator < 0 ||
        checkpoint.accumulator >= FIXED_STEP ||
        !checkpoint.gravity || ![checkpoint.gravity.x, checkpoint.gravity.y, checkpoint.gravity.z].every(Number.isFinite) ||
        !Array.isArray(checkpoint.props) || !Array.isArray(checkpoint.actors)) return false;
    const ids = checkpoint.props.map((item) => item?.id);
    if (ids.some((id) => typeof id !== "string") ||
        new Set(ids).size !== ids.length || ids.length !== bodies.size ||
        [...bodies.keys()].some((id) => !ids.includes(id))) return false;
    const actorIds = checkpoint.actors.map((item) => item?.id);
    if (actorIds.some((id) => typeof id !== "string") ||
        new Set(actorIds).size !== actorIds.length || actorIds.length !== actorProxies.size ||
        [...actorProxies.keys()].some((id) => !actorIds.includes(id))) return false;
    for (const actor of checkpoint.actors) {
      if (!actor.position || Object.values(actor.position).some((number) => !Number.isFinite(number)) ||
          !Array.isArray(actor.contacts) || actor.contacts.some((id) => typeof id !== "string" || !bodies.has(id)) ||
          new Set(actor.contacts).size !== actor.contacts.length) return false;
    }
    for (const state of checkpoint.props) {
      const vectors = [state.translation, state.rotation, state.linearVelocity, state.angularVelocity];
      if (vectors.some((value) => !value || Object.values(value).some((number) => !Number.isFinite(number)))) return false;
      if (typeof state.attached !== "boolean" || typeof state.sleeping !== "boolean") return false;
    }
    for (const state of checkpoint.props) {
      const record = bodies.get(state.id);
      const type = record.settings.type === "fixed"
        ? RAPIER.RigidBodyType.Fixed
        : state.attached ? RAPIER.RigidBodyType.KinematicPositionBased : RAPIER.RigidBodyType.Dynamic;
      record.body.setBodyType(type, true);
      record.attached = state.attached;
      record.body.setTranslation(state.translation, true);
      record.body.setRotation(state.rotation, true);
      record.body.setLinvel(state.linearVelocity, true);
      record.body.setAngvel(state.angularVelocity, true);
      if (state.sleeping) record.body.sleep();
      else record.body.wakeUp();
      record.savedSleeping = state.sleeping;
    }
    world.gravity = { ...checkpoint.gravity };
    simulationTime = checkpoint.simulationTime;
    accumulator = checkpoint.accumulator;
    impactEvents.length = 0;
    eventQueue.drainCollisionEvents(() => {});
    for (const actor of checkpoint.actors) {
      const proxy = actorProxies.get(actor.id);
      proxy.body.setTranslation(actor.position, true);
      const contacts = actorPropContacts.get(actor.id);
      contacts.clear();
      for (const propId of actor.contacts) contacts.add(propId);
    }
    syncAllVisuals();
    return true;
  }

  function restoreNearestCheckpoint(targetTime) {
    if (!Number.isFinite(targetTime) || targetTime < 0) return null;
    const checkpoint = [...checkpoints].reverse().find((item) => item.simulationTime <= targetTime);
    if (!checkpoint || !restoreCheckpoint(checkpoint)) return null;
    return JSON.parse(JSON.stringify(checkpoint));
  }

  function advanceFixedSteps(stepCount) {
    if (!enabled || !Number.isInteger(stepCount) || stepCount < 0 || stepCount > 3600) return false;
    accumulator = 0;
    for (let i = 0; i < stepCount; i++) fixedStepOnce();
    syncAllVisuals();
    return true;
  }

  function getCheckpointInfo() {
    return {
      schemaVersion: PHYSICS_CHECKPOINT_VERSION,
      count: checkpoints.length,
      capacity: MAX_CHECKPOINTS,
      oldestTime: checkpoints[0]?.simulationTime ?? null,
      newestTime: checkpoints.at(-1)?.simulationTime ?? null,
      fixedStep: FIXED_STEP,
    };
  }

  function setGravity(value) {
    const gravity = clamp(value, 0, 30);
    world.gravity = { x: 0, y: -gravity, z: 0 };
    for (const record of bodies.values()) record.body.wakeUp();
    return gravity;
  }

  function setEnabled(value) {
    enabled = !!value;
    accumulator = 0;
    simulationTime = 0;
    impactEvents.length = 0;
    checkpoints.length = 0;
    actorPropContacts.forEach((contacts) => contacts.clear());
    lastTimeScale = 1;
  }

  function getState() {
    return {
      enabled,
      gravity: Math.abs(world.gravity.y),
      bodyCount: bodies.size,
      staticColliderCount: staticBodies.length,
      timeScale: lastTimeScale,
      accumulator,
    };
  }

  return {
    addProp,
    removeProp,
    addActorProxy,
    updateActorProxy,
    removeActorProxy,
    isActorTouchingProp,
    getPropPosition,
    drainImpactEvents,
    captureCheckpoint,
    restoreCheckpoint,
    restoreNearestCheckpoint,
    advanceFixedSteps,
    getCheckpointInfo,
    updateProp,
    updateSettings,
    resetProp,
    resetAllProps,
    dropProp,
    attachProp,
    releaseProp,
    setEnvironment,
    setGravity,
    setEnabled,
    step,
    getState,
    get bodies() {
      return bodies;
    },
  };
}
