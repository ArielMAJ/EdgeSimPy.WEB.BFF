import i18n from "./words";
import { type Item, type Scenario, isReference } from "./types";

/**
 * Python writes infinity as a bare word, which JSON doesn't have. It is kept as text
 * here, and the simulator turns it back into a number.
 */
export function parseScenario(text: string): Scenario {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    try {
      data = JSON.parse(quoteInfinity(text));
    } catch {
      throw new Error(i18n.t("files.notJson"));
    }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(i18n.t("files.notObject"));
  }
  const scenario: Scenario = {};
  for (const [type, items] of Object.entries(data)) {
    if (type === "Simulator" || type === "Topology") continue;
    if (
      !Array.isArray(items) ||
      items.some((item) => typeof item?.attributes?.id !== "number")
    ) {
      throw new Error(i18n.t("files.notList", { type }));
    }
    scenario[type] = items.map((item) => ({
      ...item,
      relationships: item.relationships ?? {},
    }));
    for (const item of scenario[type]) {
      const wrong = wrongShape(type, item);
      if (wrong) throw new Error(`${type} ${item.attributes.id}: ${wrong}`);
    }
  }
  return scenario;
}

const isPoint = (value: unknown) =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every((part) => typeof part === "number");
const isObject = (value: unknown) =>
  !!value && typeof value === "object" && !Array.isArray(value);

type Shape = "point" | "points" | "object" | "references";

const mustBe = (field: string, shape: Shape): string =>
  i18n.t("files.mustBe", { field, what: i18n.t(`files.shapes.${shape}`) });

/** Fields the app reads, and what they must be when they are there. */
const SHAPES: [string, (value: unknown) => boolean, Shape][] = [
  ["attributes.coordinates", isPoint, "point"],
  [
    "attributes.coordinates_trace",
    (value) => Array.isArray(value) && value.every(isPoint),
    "points",
  ],
  ["attributes.delay_slas", isObject, "object"],
  ["attributes.making_requests", isObject, "object"],
  ["relationships.access_patterns", isObject, "object"],
  ...["applications", "services", "users", "nodes", "edge_servers"].map(
    (name): [string, (value: unknown) => boolean, Shape] => [
      `relationships.${name}`,
      (value) => Array.isArray(value) && value.every(isReference),
      "references",
    ]
  ),
];

/** Says what is wrong with an item that would break the app, or null. */
export function wrongShape(type: string, item: Item): string | null {
  if (!isObject(item.relationships)) return mustBe("relationships", "object");
  for (const [path, isRight, shape] of SHAPES) {
    const [group, field] = path.split(".") as ["attributes", string];
    const value = item[group][field];
    const optional =
      value === undefined || (value === null && !NEEDED.has(type));
    if (!optional && !isRight(value)) {
      return mustBe(field, shape);
    }
  }
  return null;
}

/** Things on the map, which can't have an empty place */
const NEEDED = new Set(["User", "EdgeServer", "BaseStation", "NetworkSwitch"]);

/** Quotes Infinity outside of text, leaving names that contain the word alone. */
export function quoteInfinity(text: string): string {
  return text.replace(/"(?:[^"\\]|\\.)*"|-?\bInfinity\b|\bNaN\b/g, (match) =>
    match.startsWith('"') ? match : match === "NaN" ? "null" : `"${match}"`
  );
}
