import {
  ServerModel,
  insertServer,
  insertUser,
  neighbours,
  nextId,
  walkTrace,
} from "./edit";
import { Random, between, createRandom, pick } from "./random";
import { Point, Scenario, ref } from "./types";

export type ServiceSize = "light" | "mixed" | "heavy";
export type Tolerance = "strict" | "mixed" | "relaxed";

export interface ScenarioSettings {
  columns: number;
  rows: number;
  servers: number;
  users: number;
  /** Share of the users that walk around, 0 to 1 */
  walking: number;
  /** Steps a walking user rests in each place */
  pause: number;
  serviceSize: ServiceSize;
  tolerance: Tolerance;
  cloud: boolean;
  /** Delay of the link to the cloud, in milliseconds */
  cloudDelay: number;
  seed: number;
}

export const DEFAULT_SETTINGS: ScenarioSettings = {
  columns: 4,
  rows: 4,
  servers: 6,
  users: 20,
  walking: 0.5,
  pause: 8,
  serviceSize: "mixed",
  tolerance: "mixed",
  cloud: true,
  cloudDelay: 100,
  seed: 1,
};

const LINK_DELAY = 10;

export const SIZES: Record<ServiceSize, [cpu: number, memory: number][]> = {
  light: [
    [1, 1024],
    [2, 1024],
  ],
  mixed: [
    [1, 1024],
    [2, 2048],
    [4, 4096],
  ],
  heavy: [
    [4, 4096],
    [6, 6144],
    [8, 8192],
  ],
};

const IMAGES: [name: string, layerSizes: number[]][] = [
  ["registry", [2, 7]],
  ["alpine", [3]],
  ["nginx", [30, 25]],
  ["python", [48, 12, 17]],
  ["redis", [27, 8]],
];

/** Creates a complete scenario that EdgeSimPy can run as it is. */
export function buildScenario(settings: ScenarioSettings): Scenario {
  const random = createRandom(settings.seed);
  const scenario: Scenario = {
    NetworkSwitch: [],
    NetworkLink: [],
    BaseStation: [],
    User: [],
    ContainerLayer: [],
    ContainerImage: [],
    Service: [],
    ContainerRegistry: [],
    Application: [],
    EdgeServer: [],
    CircularDurationAndIntervalAccessPattern: [],
  };

  const places = hexagonalGrid(settings.columns, settings.rows);
  places.forEach((place) => insertPlace(scenario, place));
  connectNeighbours(scenario, places);

  shuffle(random, places)
    .slice(0, Math.min(settings.servers, places.length))
    .forEach((place) => {
      const models: ServerModel[] = ["E5430", "E5507", "E5645"];
      insertServer(scenario, place, pick(random, models));
    });
  if (settings.cloud) insertCloud(scenario, places, settings.cloudDelay);
  insertImages(scenario, random);

  const map = neighbours(scenario);
  const names = IMAGES.slice(1).map(([name]) => name);
  const walkers = Math.round(settings.users * settings.walking);
  for (let index = 0; index < settings.users; index++) {
    const [cpu, memory] = pick(random, SIZES[settings.serviceSize]);
    const at = pick(random, places);
    const user = insertUser(scenario, {
      at,
      cpu,
      memory,
      sla: toleratedDelay(settings, random),
      image: pick(random, names),
    });
    if (index < walkers) {
      user.attributes.coordinates_trace = walkTrace(
        at,
        map,
        random,
        settings.pause
      );
    }
  }
  return scenario;
}

export function toleratedDelay(
  { tolerance, cloudDelay }: Pick<ScenarioSettings, "tolerance" | "cloudDelay">,
  random: Random
) {
  const strict = () => between(random, 30, 45);
  // Enough for the wireless hop, the city network and the link to the cloud
  const relaxed = () => cloudDelay + between(random, 60, 120);
  if (tolerance === "strict") return strict();
  if (tolerance === "relaxed") return relaxed();
  return random() < 0.5 ? strict() : relaxed();
}

export function hexagonalGrid(columns: number, rows: number): Point[] {
  const places: Point[] = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) places.push([x * 2 + (y % 2), y]);
  }
  return places;
}

/** A place has a base station for its users and a switch for the network. */
export function insertPlace(scenario: Scenario, at: Point) {
  const id = Math.max(
    nextId(scenario, "BaseStation"),
    nextId(scenario, "NetworkSwitch")
  );
  scenario.NetworkSwitch.push({
    attributes: {
      id,
      coordinates: at,
      active: true,
      power_model_parameters: {
        chassis_power: 60,
        ports_power_consumption: { "125": 1, "12.5": 0.3 },
      },
    },
    relationships: {
      power_model: "ConteratoNetworkPowerModel",
      edge_servers: [],
      links: [],
      base_station: ref("BaseStation", id),
    },
  });
  scenario.BaseStation.push({
    attributes: { id, coordinates: at, wireless_delay: 10 },
    relationships: {
      users: [],
      edge_servers: [],
      network_switch: ref("NetworkSwitch", id),
    },
  });
  return id;
}

export function insertLink(
  scenario: Scenario,
  from: number,
  to: number,
  delay = LINK_DELAY,
  bandwidth = 12.5
) {
  scenario.NetworkLink.push({
    attributes: {
      id: nextId(scenario, "NetworkLink"),
      delay,
      bandwidth,
      bandwidth_demand: 0,
      active: true,
    },
    relationships: {
      topology: ref("Topology", 1),
      active_flows: [],
      applications: [],
      nodes: [ref("NetworkSwitch", from), ref("NetworkSwitch", to)],
    },
  });
}

function connectNeighbours(scenario: Scenario, places: Point[]) {
  places.forEach((place, from) => {
    places.forEach((other, to) => {
      if (from < to && touches(place, other)) {
        insertLink(scenario, from + 1, to + 1);
      }
    });
  });
}

/** Whether two places of the grid are side by side */
export const touches = ([x, y]: Point, [otherX, otherY]: Point): boolean =>
  (y === otherY && Math.abs(x - otherX) === 2) ||
  (Math.abs(y - otherY) === 1 && Math.abs(x - otherX) === 1);

function insertCloud(scenario: Scenario, places: Point[], delay: number) {
  const middle = Math.max(...places.map(([x]) => x)) / 2;
  const closest = places.reduce((best, place, index) => {
    const distance = Math.abs(place[0] - middle) + place[1];
    const [x, y] = places[best];
    return distance < Math.abs(x - middle) + y ? index : best;
  }, 0);
  const at: Point = [Math.round(middle), -50];
  const id = insertPlace(scenario, at);
  insertLink(scenario, closest + 1, id, delay, 125);
  insertServer(scenario, at, "CLOUD");
}

/** Puts the registry, with every image, in the first server. */
function insertImages(scenario: Scenario, random: Random) {
  const host = scenario.EdgeServer[0];
  if (!host) return;
  const server = ref("EdgeServer", host.attributes.id);

  for (const [name, layerSizes] of IMAGES) {
    const digests = layerSizes.map((size) => {
      const id = scenario.ContainerLayer.length + 1;
      const digest = `sha256:${hexadecimal(random)}`;
      scenario.ContainerLayer.push({
        attributes: { id, digest, size, instruction: `ADD ${name}` },
        relationships: { server },
      });
      host.relationships.container_layers.push(ref("ContainerLayer", id));
      return digest;
    });
    const id = scenario.ContainerImage.length + 1;
    scenario.ContainerImage.push({
      attributes: {
        id,
        name,
        tag: "",
        digest: `sha256:${hexadecimal(random)}`,
        layers_digests: digests,
        architecture: "",
      },
      relationships: { server },
    });
    host.relationships.container_images.push(ref("ContainerImage", id));
  }
  const size = scenario.ContainerLayer.reduce(
    (total, layer) => total + layer.attributes.size,
    0
  );
  scenario.ContainerRegistry.push({
    attributes: { id: 1, cpu_demand: 1, memory_demand: 1024 },
    relationships: { server },
  });
  host.relationships.container_registries.push(ref("ContainerRegistry", 1));
  Object.assign(host.attributes, {
    cpu_demand: 1,
    memory_demand: 1024,
    disk_demand: size,
  });
}

const hexadecimal = (random: Random) =>
  Array.from({ length: 64 }, () => Math.floor(random() * 16).toString(16)).join(
    ""
  );

export function shuffle<T>(random: Random, items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
