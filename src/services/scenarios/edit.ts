import { Random, between, pick } from "./random";
import {
  ACCESS_PATTERN,
  Item,
  Point,
  RANDOM_ACCESS_PATTERN,
  Reference,
  Scenario,
  findItem,
  isReference,
  itemsOf,
  ref,
  samePoint,
} from "./types";

export const SERVER_MODELS = {
  E5430: {
    cpu: 8,
    memory: 16384,
    disk: 131072,
    max: 265,
    idle: 0.6264,
    provider: 1,
  },
  E5507: {
    cpu: 8,
    memory: 8192,
    disk: 131072,
    max: 218,
    idle: 0.3073,
    provider: 2,
  },
  E5645: {
    cpu: 12,
    memory: 16384,
    disk: 131072,
    max: 200,
    idle: 0.3155,
    provider: 3,
  },
  CLOUD: {
    cpu: 9999,
    memory: 9999999,
    disk: 99999999,
    max: 1000,
    idle: 0.2,
    provider: 3,
  },
} as const;
export type ServerModel = keyof typeof SERVER_MODELS;

export const clone = (scenario: Scenario): Scenario =>
  JSON.parse(JSON.stringify(scenario));

export const nextId = (scenario: Scenario, type: string): number =>
  itemsOf(scenario, type).reduce(
    (highest, item) => Math.max(highest, item.attributes.id),
    0
  ) + 1;

const push = (scenario: Scenario, type: string, item: Item): Reference => {
  (scenario[type] ??= []).push(item);
  return ref(type, item.attributes.id);
};

export const link = (
  item: Item | undefined,
  field: string,
  reference: Reference
) => {
  if (item) (item.relationships[field] ??= []).push(reference);
};

export const stationAt = (scenario: Scenario, at: Point) =>
  itemsOf(scenario, "BaseStation").find((station) =>
    samePoint(station.attributes.coordinates, at)
  );

/** Coordinates people can be at. The far away one of the cloud is left out. */
export function placesForUsers(scenario: Scenario): Point[] {
  const cloudStations = new Set(
    itemsOf(scenario, "EdgeServer")
      .filter(isCloud)
      .map((server) => server.relationships.base_station?.id)
  );
  return itemsOf(scenario, "BaseStation")
    .filter((station) => !cloudStations.has(station.attributes.id))
    .map((station) => station.attributes.coordinates);
}

export const isCloud = (server: Item): boolean =>
  String(server.attributes.model_name ?? "")
    .toLowerCase()
    .includes("cloud");

// Adding

export function addServer(
  original: Scenario,
  at: Point,
  model: ServerModel
): Scenario {
  const scenario = clone(original);
  insertServer(scenario, at, model);
  return scenario;
}

export function insertServer(
  scenario: Scenario,
  at: Point,
  model: ServerModel
): Item {
  const station = stationAt(scenario, at);
  if (!station) throw new Error("There is no base station at this place.");
  const spec = SERVER_MODELS[model];
  const id = nextId(scenario, "EdgeServer");
  const item: Item = {
    attributes: {
      id,
      available: true,
      model_name: model,
      cpu: spec.cpu,
      memory: spec.memory,
      disk: spec.disk,
      cpu_demand: 0,
      memory_demand: 0,
      disk_demand: 0,
      coordinates: at,
      max_concurrent_layer_downloads: 3,
      active: true,
      power_model_parameters: {
        max_power_consumption: spec.max,
        static_power_percentage: spec.idle,
      },
      infrastructure_provider: spec.provider,
    },
    relationships: {
      power_model: "LinearServerPowerModel",
      base_station: ref("BaseStation", station.attributes.id),
      network_switch: station.relationships.network_switch,
      services: [],
      container_layers: [],
      container_images: [],
      container_registries: [],
    },
  };
  const reference = push(scenario, "EdgeServer", item);
  link(station, "edge_servers", reference);
  link(
    findItem(
      scenario,
      "NetworkSwitch",
      station.relationships.network_switch?.id
    ),
    "edge_servers",
    reference
  );
  return item;
}

export interface NewUser {
  at: Point;
  cpu: number;
  memory: number;
  /** Highest delay the user accepts, in milliseconds */
  sla: number;
  image?: string;
}

/** Adds a user together with the application and service they use. */
export function addUser(original: Scenario, user: NewUser): Scenario {
  const scenario = clone(original);
  insertUser(scenario, user);
  return scenario;
}

export function insertUser(scenario: Scenario, user: NewUser): Item {
  const station = stationAt(scenario, user.at);
  if (!station) throw new Error("There is no base station at this place.");
  const images = itemsOf(scenario, "ContainerImage").filter(
    (image) => image.attributes.name !== "registry"
  );
  const image =
    images.find((candidate) => candidate.attributes.name === user.image) ??
    images[0];
  if (!image) throw new Error("Add a container image before adding users.");

  const userId = nextId(scenario, "User");
  const appId = nextId(scenario, "Application");
  const serviceId = nextId(scenario, "Service");
  const patternId = nextId(scenario, ACCESS_PATTERN);

  push(scenario, "Service", {
    attributes: {
      id: serviceId,
      label: image.attributes.name,
      state: 0,
      // It becomes available once a server finishes preparing it
      _available: false,
      cpu_demand: user.cpu,
      memory_demand: user.memory,
      image_digest: image.attributes.digest,
      privacy_requirement: 0,
      drop: false,
    },
    relationships: { application: ref("Application", appId), server: null },
  });
  push(scenario, "Application", {
    attributes: { id: appId, label: "" },
    relationships: {
      services: [ref("Service", serviceId)],
      users: [ref("User", userId)],
    },
  });
  push(scenario, ACCESS_PATTERN, {
    attributes: {
      id: patternId,
      duration_values: ["Infinity"],
      interval_values: [0],
      history: [
        {
          start: 1,
          end: "Infinity",
          duration: "Infinity",
          waiting_time: 0,
          access_time: 0,
          interval: 0,
          next_access: "Infinity",
        },
      ],
    },
    relationships: {
      user: ref("User", userId),
      app: ref("Application", appId),
    },
  });
  const item: Item = {
    attributes: {
      id: userId,
      coordinates: user.at,
      coordinates_trace: stayTrace(user.at),
      delays: { [appId]: null },
      delay_slas: { [appId]: user.sla },
      communication_paths: {},
      making_requests: { [appId]: { "1": true } },
      providers_trust: { "1": 2, "2": 2, "3": 2 },
    },
    relationships: {
      access_patterns: { [appId]: ref(ACCESS_PATTERN, patternId) },
      mobility_model: "pathway",
      applications: [ref("Application", appId)],
      base_station: ref("BaseStation", station.attributes.id),
    },
  };
  link(station, "users", push(scenario, "User", item));
  return item;
}

// Movement

/** Long enough for the longest run, so EdgeSimPy never has to invent a route. */
export const TRACE_LENGTH = 2001;

export const stayTrace = (at: Point): Point[] => Array(TRACE_LENGTH).fill(at);

/** Neighbours of each place, following the network links. */
export function neighbours(scenario: Scenario): Map<string, Point[]> {
  const placeOfSwitch = new Map<number, Point>();
  const places = placesForUsers(scenario);
  for (const station of itemsOf(scenario, "BaseStation")) {
    const at = station.attributes.coordinates as Point;
    if (places.some((place) => samePoint(place, at))) {
      placeOfSwitch.set(station.relationships.network_switch?.id, at);
    }
  }
  const result = new Map<string, Point[]>();
  const connect = (from: Point, to: Point) => {
    const key = from.join();
    result.set(key, [...(result.get(key) ?? []), to]);
  };
  for (const networkLink of itemsOf(scenario, "NetworkLink")) {
    const [a, b] = (networkLink.relationships.nodes ?? []).map(
      (node: Reference) => placeOfSwitch.get(node.id)
    );
    if (a && b) {
      connect(a, b);
      connect(b, a);
    }
  }
  return result;
}

/** A walk between neighbouring places, resting `pause` steps in each one. */
export function walkTrace(
  start: Point,
  map: Map<string, Point[]>,
  random: Random,
  pause: number
): Point[] {
  const trace: Point[] = [];
  let current = start;
  let previous: Point | null = null;
  // Different first pauses, so users don't all move in the same step
  let remaining = between(random, 1, Math.max(1, pause));
  while (trace.length < TRACE_LENGTH) {
    trace.push(current);
    if (--remaining > 0) continue;
    const options = map.get(current.join()) ?? [];
    const onward = options.filter((option) => !samePoint(option, previous));
    if (options.length) {
      const next: Point = pick(random, onward.length ? onward : options);
      previous = current;
      current = next;
    }
    remaining = Math.max(1, pause);
  }
  return trace;
}

export const isWalking = (user: Item): boolean =>
  (user.attributes.coordinates_trace ?? []).some(
    (point: Point) => !samePoint(point, user.attributes.coordinates)
  );

export function setMovement(
  original: Scenario,
  userId: number,
  walking: boolean,
  random: Random,
  pause = 8
): Scenario {
  const scenario = clone(original);
  const user = findItem(scenario, "User", userId);
  if (!user) return original;
  const at = user.attributes.coordinates;
  user.attributes.coordinates_trace = walking
    ? walkTrace(at, neighbours(scenario), random, pause)
    : stayTrace(at);
  return scenario;
}

// Changing and removing

export function moveUser(
  original: Scenario,
  userId: number,
  at: Point
): Scenario {
  const scenario = clone(original);
  const user = findItem(scenario, "User", userId);
  const station = stationAt(scenario, at);
  if (!user || !station) return original;
  dropReferences(scenario, "User", new Set([userId]), ["BaseStation"]);
  link(station, "users", ref("User", userId));
  user.attributes.coordinates = at;
  user.attributes.coordinates_trace = stayTrace(at);
  user.relationships.base_station = ref("BaseStation", station.attributes.id);
  return scenario;
}

export function replaceItem(
  original: Scenario,
  type: string,
  id: number,
  item: Item
): Scenario {
  const scenario = clone(original);
  const before = findItem(scenario, type, id);
  if (!before) return original;
  scenario[type] = scenario[type].map((current) =>
    current === before ? item : current
  );
  updateOtherSides(scenario, type, before, item);
  return scenario;
}

/** Relationships that both items mention, and the name each one gives it. */
const TWO_SIDED: [string, string, string, string][] = [
  ["Service", "application", "Application", "services"],
  ["Service", "server", "EdgeServer", "services"],
  ["User", "applications", "Application", "users"],
  ["User", "base_station", "BaseStation", "users"],
  ["EdgeServer", "base_station", "BaseStation", "edge_servers"],
  ["EdgeServer", "network_switch", "NetworkSwitch", "edge_servers"],
  ["BaseStation", "network_switch", "NetworkSwitch", "base_station"],
];

const referencesIn = (item: Item, field: string): Reference[] =>
  [item.relationships[field] ?? []].flat().filter(isReference);

/** When an item stops or starts mentioning another, the other one does the same. */
function updateOtherSides(
  scenario: Scenario,
  type: string,
  before: Item,
  after: Item
) {
  const self = ref(type, after.attributes.id);
  const isSelf = (value: any) =>
    isReference(value) && value.class === type && value.id === self.id;
  const sides = TWO_SIDED.flatMap(([a, aField, b, bField]) => [
    [a, aField, b, bField],
    [b, bField, a, aField],
  ]).filter(([owner]) => owner === type);

  for (const [, field, otherType, otherField] of sides) {
    const had = referencesIn(before, field);
    const has = referencesIn(after, field);
    const isIn = (list: Reference[], { id }: Reference) =>
      list.some((reference) => reference.id === id);
    for (const gone of had.filter((reference) => !isIn(has, reference))) {
      const other = findItem(scenario, otherType, gone.id);
      if (!other) continue;
      const value = other.relationships[otherField];
      if (Array.isArray(value)) {
        other.relationships[otherField] = value.filter((x) => !isSelf(x));
      } else if (isSelf(value)) other.relationships[otherField] = null;
    }
    for (const added of has.filter((reference) => !isIn(had, reference))) {
      const other = findItem(scenario, otherType, added.id);
      if (!other) continue;
      const value = other.relationships[otherField];
      if (Array.isArray(value)) {
        if (!value.some(isSelf)) value.push(self);
      } else if (value === undefined && otherField.endsWith("s")) {
        other.relationships[otherField] = [self];
      } else if (!isSelf(value)) {
        // It can only have one, so the one it had loses it
        const previous = isReference(value)
          ? findItem(scenario, value.class, value.id)
          : undefined;
        const list = previous?.relationships[field];
        if (previous && Array.isArray(list)) {
          previous.relationships[field] = list.filter(
            (x) => !(isReference(x) && x.id === added.id)
          );
        }
        other.relationships[otherField] = self;
      }
    }
  }
}

/** Removes an item, what only existed because of it, and mentions of them. */
export function removeItem(
  original: Scenario,
  type: string,
  id: number
): Scenario {
  const scenario = clone(original);
  const pending: Reference[] = [ref(type, id)];
  while (pending.length) {
    const target = pending.pop()!;
    const item = findItem(scenario, target.class, target.id);
    if (!item) continue;
    scenario[target.class] = scenario[target.class].filter(
      (other) => other !== item
    );
    dropReferences(scenario, target.class, new Set([target.id]));
    pending.push(...orphansOf(scenario, target.class, item));
  }
  return scenario;
}

function orphansOf(scenario: Scenario, type: string, removed: Item) {
  const orphans: Reference[] = [];
  const list = (field: string): Reference[] =>
    [removed.relationships[field] ?? []].flat().filter(isReference);

  if (type === "User") {
    orphans.push(
      ...Object.values(removed.relationships.access_patterns ?? {}).filter(
        isReference
      )
    );
    for (const app of list("applications")) {
      const item = findItem(scenario, app.class, app.id);
      if (item && !item.relationships.users?.length) orphans.push(app);
    }
  }
  if (type === "Application") {
    orphans.push(...list("services"));
    for (const patternType of [ACCESS_PATTERN, RANDOM_ACCESS_PATTERN]) {
      for (const pattern of itemsOf(scenario, patternType)) {
        if (!pattern.relationships.app) {
          orphans.push(ref(patternType, pattern.attributes.id));
        }
      }
    }
    for (const user of itemsOf(scenario, "User")) {
      for (const field of ["delays", "delay_slas", "making_requests"]) {
        delete user.attributes[field]?.[removed.attributes.id];
      }
      delete user.attributes.communication_paths?.[removed.attributes.id];
      delete user.relationships.access_patterns?.[removed.attributes.id];
      if (!user.relationships.applications?.length) {
        orphans.push(ref("User", user.attributes.id));
      }
    }
  }
  if (type === "Service" && removed.relationships.application) {
    const app = removed.relationships.application;
    const item = findItem(scenario, app.class, app.id);
    if (item && !item.relationships.services?.length) orphans.push(app);
  }
  if (type === "EdgeServer") {
    orphans.push(
      ...list("container_registries"),
      ...list("container_images"),
      ...list("container_layers")
    );
  }
  return orphans;
}

export function dropReferences(
  scenario: Scenario,
  type: string,
  ids: Set<number>,
  onlyIn = Object.keys(scenario)
) {
  const isGone = (value: any) =>
    isReference(value) && value.class === type && ids.has(value.id);
  for (const holder of onlyIn) {
    for (const item of itemsOf(scenario, holder)) {
      for (const [field, value] of Object.entries(item.relationships)) {
        if (Array.isArray(value)) {
          item.relationships[field] = value.filter((entry) => !isGone(entry));
        } else if (isGone(value)) {
          item.relationships[field] = null;
        } else if (value && typeof value === "object" && !isReference(value)) {
          for (const [key, entry] of Object.entries(value)) {
            if (isGone(entry)) delete value[key as keyof typeof value];
          }
        }
      }
    }
  }
}
