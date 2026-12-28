import {
  SIZES,
  ScenarioSettings,
  DEFAULT_SETTINGS,
  shuffle,
  toleratedDelay,
} from "./build";
import {
  clone,
  dropReferences,
  isCloud,
  isWalking,
  link,
  neighbours,
  placesForUsers,
  stationAt,
  stayTrace,
  walkTrace,
} from "./edit";
import { Random, pick } from "./random";
import { Item, Point, Scenario, findItem, itemsOf, ref } from "./types";

/** What can be drawn again without touching the rest of a city */
export const PARTS = ["servers", "users", "needs", "walks"] as const;
export type Part = (typeof PARTS)[number];

/** Whether there is something of this part to draw */
export const canShuffle = (scenario: Scenario, part: Part): boolean =>
  part === "servers"
    ? itemsOf(scenario, "EdgeServer").some((server) => !isCloud(server))
    : part === "walks"
      ? itemsOf(scenario, "User").some(isWalking)
      : itemsOf(scenario, "User").length > 0;

/** Draws one part of a city again, and leaves the rest as it is. */
export function shufflePart(
  original: Scenario,
  part: Part,
  settings: ScenarioSettings,
  random: Random
): Scenario {
  const scenario = clone(original);
  const places = placesForUsers(scenario);
  if (!places.length) return original;
  const users = itemsOf(scenario, "User");

  if (part === "servers") {
    const order = shuffle(random, places);
    itemsOf(scenario, "EdgeServer")
      .filter((server) => !isCloud(server))
      .forEach((server, index) =>
        // Only share a place when there are more servers than places
        put(scenario, "EdgeServer", server, order[index % order.length])
      );
  }
  if (part === "users" || part === "walks") {
    const map = neighbours(scenario);
    for (const user of users) {
      const walks = isWalking(user);
      if (part === "users") put(scenario, "User", user, pick(random, places));
      else if (!walks) continue;
      const at: Point = user.attributes.coordinates;
      user.attributes.coordinates_trace = walks
        ? walkTrace(at, map, random, settings.pause)
        : stayTrace(at);
    }
  }
  if (part === "needs") {
    for (const service of itemsOf(scenario, "Service")) {
      const [cpu, memory] = pick(random, SIZES[settings.serviceSize]);
      service.attributes.cpu_demand = cpu;
      service.attributes.memory_demand = memory;
    }
    for (const user of users) {
      const accepted = user.attributes.delay_slas ?? {};
      for (const app of Object.keys(accepted)) {
        accepted[app] = toleratedDelay(settings, random);
      }
    }
  }
  return scenario;
}

/** Changes the place of a server or a user */
export function put(scenario: Scenario, type: string, item: Item, at: Point) {
  const station = stationAt(scenario, at);
  if (!station) return;
  const { id } = item.attributes;
  const isServer = type === "EdgeServer";
  const field = isServer ? "edge_servers" : "users";
  dropReferences(scenario, type, new Set([id]), [
    "BaseStation",
    "NetworkSwitch",
  ]);
  item.attributes.coordinates = at;
  item.relationships.base_station = ref("BaseStation", station.attributes.id);
  link(station, field, ref(type, id));
  if (!isServer) return;
  const near = station.relationships.network_switch;
  item.relationships.network_switch = near;
  link(findItem(scenario, "NetworkSwitch", near?.id), field, ref(type, id));
}

/** The closest answers to the questions, for a city that wasn't made with them. */
export function settingsOf(scenario: Scenario): ScenarioSettings {
  const inside = (value: number, max: number) =>
    Math.min(max, Math.max(1, Math.round(value)));
  const places = placesForUsers(scenario);
  const users = itemsOf(scenario, "User");
  const servers = itemsOf(scenario, "EdgeServer");
  const rows = new Set(places.map(([, y]) => y)).size;
  const walking = users.filter(isWalking).length / (users.length || 1);
  const columns = inside(places.length / (rows || 1), 10);
  return {
    ...DEFAULT_SETTINGS,
    columns,
    rows: inside(rows, 10),
    servers: inside(
      servers.filter((server) => !isCloud(server)).length,
      columns * inside(rows, 10)
    ),
    users: inside(users.length, 300),
    walking: walking === 0 ? 0 : walking > 0.75 ? 1 : 0.5,
    cloud: servers.some(isCloud),
  };
}
