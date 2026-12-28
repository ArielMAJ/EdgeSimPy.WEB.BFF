import { hexagonalGrid, insertLink, insertPlace, touches } from "./build";
import {
  clone,
  dropReferences,
  isWalking,
  neighbours,
  placesForUsers,
  stationAt,
  stayTrace,
  walkTrace,
} from "./edit";
import { createRandom } from "./random";
import { put } from "./shuffle";
import {
  Item,
  Point,
  Reference,
  Scenario,
  itemsOf,
  ref,
  samePoint,
} from "./types";

export interface CitySize {
  columns: number;
  rows: number;
}

const columnOf = ([x, y]: Point) => (x - (y % 2)) / 2;
const isInside = (at: Point, { columns, rows }: CitySize) =>
  columnOf(at) < columns && at[1] < rows;

/** How many places it has each way, or null when they don't follow the usual grid. */
export function sizeOf(scenario: Scenario): CitySize | null {
  const places = placesForUsers(scenario);
  const fits = places.every(
    ([x, y]) =>
      Number.isInteger(x) &&
      Number.isInteger(y) &&
      y >= 0 &&
      x >= y % 2 &&
      x % 2 === y % 2
  );
  if (!places.length || !fits) return null;
  return {
    columns: Math.max(...places.map(columnOf)) + 1,
    rows: Math.max(...places.map(([, y]) => y)) + 1,
  };
}

/**
 * Adds or removes places at the right and at the bottom, and keeps the rest. What was in
 * a place that is gone moves to the closest one.
 */
export function resizeCity(original: Scenario, size: CitySize): Scenario {
  const before = sizeOf(original);
  if (!before) return original;
  if (before.columns === size.columns && before.rows === size.rows) {
    return original;
  }
  const scenario = clone(original);
  const gone = placesForUsers(scenario).filter((at) => !isInside(at, size));
  const kept = placesForUsers(scenario).filter((at) => isInside(at, size));
  if (!kept.length) return original;

  addPlaces(
    scenario,
    kept,
    hexagonalGrid(size.columns, size.rows).filter((at) => !isInside(at, before))
  );
  if (gone.length) removePlaces(scenario, gone, kept);
  return scenario;
}

function addPlaces(scenario: Scenario, kept: Point[], added: Point[]) {
  const all = [...kept];
  for (const at of added) {
    const id = insertPlace(scenario, at);
    for (const other of all) {
      const near = switchAt(scenario, other);
      if (near && touches(at, other)) insertLink(scenario, near, id);
    }
    all.push(at);
  }
}

function removePlaces(scenario: Scenario, gone: Point[], kept: Point[]) {
  const isGone = (at: Point) => gone.some((place) => samePoint(place, at));
  const closest = (at: Point) =>
    kept.reduce((best, place) =>
      distance(place, at) < distance(best, at) ? place : best
    );

  const walkers = new Set(itemsOf(scenario, "User").filter(isWalking));
  for (const type of ["EdgeServer", "User"]) {
    for (const item of itemsOf(scenario, type)) {
      const at: Point = item.attributes.coordinates;
      if (isGone(at)) put(scenario, type, item, closest(at));
    }
  }
  moveFarLinks(scenario, gone, closest);

  const stations = gone.map((at) => stationAt(scenario, at)!);
  const switches = gone.map((at) => switchAt(scenario, at)!);
  const links = itemsOf(scenario, "NetworkLink").filter((link) =>
    nodesOf(link).some((node) => switches.includes(node.id))
  );
  remove(scenario, "NetworkLink", links.map(idOf));
  remove(scenario, "BaseStation", stations.map(idOf));
  remove(scenario, "NetworkSwitch", switches);

  const map = neighbours(scenario);
  for (const user of itemsOf(scenario, "User")) {
    const at: Point = user.attributes.coordinates;
    const trace: Point[] = user.attributes.coordinates_trace ?? [];
    // They pass by switches that may be gone, and are found again when it runs
    user.attributes.communication_paths = {};
    if (!trace.some(isGone)) continue;
    user.attributes.coordinates_trace = walkers.has(user)
      ? walkTrace(at, map, createRandom(idOf(user)), PAUSE)
      : stayTrace(at);
  }
}

const PAUSE = 8;

/** The cloud isn't in the grid, and must go on connected to the city. */
function moveFarLinks(
  scenario: Scenario,
  gone: Point[],
  closest: (at: Point) => Point
) {
  const city = placesForUsers(scenario).map((at) => switchAt(scenario, at));
  for (const at of gone) {
    const from = switchAt(scenario, at);
    for (const link of itemsOf(scenario, "NetworkLink")) {
      const nodes = nodesOf(link);
      if (!nodes.some((node) => node.id === from)) continue;
      if (nodes.every((node) => city.includes(node.id))) continue;
      link.relationships.nodes = nodes.map((node) =>
        node.id === from
          ? ref("NetworkSwitch", switchAt(scenario, closest(at))!)
          : node
      );
    }
  }
}

function remove(scenario: Scenario, type: string, ids: number[]) {
  const all = new Set(ids);
  scenario[type] = itemsOf(scenario, type).filter(
    (item) => !all.has(idOf(item))
  );
  dropReferences(scenario, type, all);
}

const idOf = (item: Item): number => item.attributes.id;
const nodesOf = (link: Item): Reference[] => link.relationships.nodes ?? [];
const switchAt = (scenario: Scenario, at: Point): number | undefined =>
  stationAt(scenario, at)?.relationships.network_switch?.id;
/** As it looks on the map, where a step to the side is as long as one down */
const distance = ([x, y]: Point, [otherX, otherY]: Point) =>
  Math.hypot((x - otherX) / 2, y - otherY);
