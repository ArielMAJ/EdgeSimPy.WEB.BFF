import i18n from "./words";
import { isCloud } from "./edit";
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
} from "./types";

export interface Problem {
  /** Errors stop a simulation. Warnings make its results misleading. */
  level: "error" | "warning";
  message: string;
  item?: Reference;
}

const KNOWN_TYPES = new Set([
  "NetworkSwitch",
  "NetworkLink",
  "BaseStation",
  "User",
  "ContainerLayer",
  "ContainerImage",
  "Service",
  "ContainerRegistry",
  "Application",
  "EdgeServer",
  "NetworkFlow",
  ACCESS_PATTERN,
  RANDOM_ACCESS_PATTERN,
]);

export function findProblems(scenario: Scenario): Problem[] {
  const problems: Problem[] = [];
  const report =
    (level: Problem["level"]) =>
    (message: string, type?: string, item?: Item) =>
      problems.push({
        level,
        message,
        item:
          type && item ? { class: type, id: item.attributes.id } : undefined,
      });
  const error = report("error");
  const warn = report("warning");

  for (const [type, message] of [
    ["EdgeServer", "addServer"],
    ["User", "addUser"],
    ["Service", "addService"],
    ["BaseStation", "addStation"],
    ["ContainerRegistry", "addRegistry"],
  ] as const) {
    if (!itemsOf(scenario, type).length) error(i18n.t(`problems.${message}`));
  }

  for (const [type, items] of Object.entries(scenario)) {
    if (!KNOWN_TYPES.has(type)) {
      error(i18n.t("problems.unknownType", { type }));
      continue;
    }
    const seen = new Set<number>();
    for (const item of items) {
      const { id } = item.attributes;
      if (seen.has(id))
        error(
          i18n.t("problems.repeated", { item: `${type} ${id}` }),
          type,
          item
        );
      seen.add(id);
      for (const missing of missingReferences(scenario, item)) {
        error(
          i18n.t("problems.missing", {
            item: `${type} ${id}`,
            other: `${missing.class} ${missing.id}`,
          }),
          type,
          item
        );
      }
    }
  }

  const stations = new Set(
    itemsOf(scenario, "BaseStation").map((s) =>
      String(s.attributes.coordinates)
    )
  );
  for (const station of itemsOf(scenario, "BaseStation")) {
    if (!station.relationships.network_switch) {
      error(
        i18n.t("problems.stationSwitch", { id: station.attributes.id }),
        "BaseStation",
        station
      );
    }
  }
  for (const server of itemsOf(scenario, "EdgeServer")) {
    if (!server.relationships.base_station) {
      error(
        i18n.t("problems.serverStation", { id: server.attributes.id }),
        "EdgeServer",
        server
      );
    }
  }

  for (const user of itemsOf(scenario, "User")) {
    const { id, coordinates, coordinates_trace: trace = [] } = user.attributes;
    const lost = [coordinates, ...trace].find(
      (point: Point) => !stations.has(String(point))
    );
    if (lost) {
      error(
        i18n.t("problems.lostUser", { id, at: String(lost) }),
        "User",
        user
      );
    }
    for (const app of user.relationships.applications ?? []) {
      const incomplete =
        user.attributes.delay_slas?.[app.id] == null ||
        !user.relationships.access_patterns?.[app.id] ||
        !user.attributes.making_requests?.[app.id];
      if (incomplete) {
        error(i18n.t("problems.userNeeds", { id, app: app.id }), "User", user);
      }
    }
    if (!user.relationships.applications?.length) {
      error(i18n.t("problems.userNoApp", { id }), "User", user);
    }
  }

  for (const app of itemsOf(scenario, "Application")) {
    const { id } = app.attributes;
    if (!app.relationships.users?.length) {
      error(i18n.t("problems.appNoUsers", { id }), "Application", app);
    }
    if (!app.relationships.services?.length) {
      error(i18n.t("problems.appNoServices", { id }), "Application", app);
    }
  }

  checkServices(scenario, error, warn);
  checkNetwork(scenario, error);
  return problems;
}

type Report = (message: string, type?: string, item?: Item) => void;

function checkServices(scenario: Scenario, error: Report, warn: Report) {
  const images = new Set(
    itemsOf(scenario, "ContainerImage").map((image) => image.attributes.digest)
  );
  const servers = itemsOf(scenario, "EdgeServer");
  const pretending: number[] = [];
  let demand = 0;

  for (const service of itemsOf(scenario, "Service")) {
    const { id, cpu_demand: cpu, memory_demand: memory } = service.attributes;
    demand += cpu;
    if (!images.has(service.attributes.image_digest)) {
      error(i18n.t("problems.noImage", { id }), "Service", service);
    }
    if (
      servers.length &&
      !servers.some(
        (server) =>
          server.attributes.cpu >= cpu && server.attributes.memory >= memory
      )
    ) {
      warn(i18n.t("problems.noFit", { id }), "Service", service);
    }
    if (service.attributes._available && !service.relationships.server) {
      pretending.push(id);
    }
  }

  if (pretending.length) {
    warn(i18n.t("problems.pretending", { count: pretending.length }));
  }
  const capacity = servers
    .filter((server) => !isCloud(server))
    .reduce((total, server) => total + server.attributes.cpu, 0);
  if (servers.length && demand > capacity && !servers.some(isCloud)) {
    warn(i18n.t("problems.capacity", { demand, capacity }));
  }
}

function checkNetwork(scenario: Scenario, error: Report) {
  const switches = itemsOf(scenario, "NetworkSwitch");
  if (!switches.length) return;
  const connections = new Map<number, number[]>();
  for (const networkLink of itemsOf(scenario, "NetworkLink")) {
    const [a, b] = networkLink.relationships.nodes ?? [];
    if (!a || !b) continue;
    connections.set(a.id, [...(connections.get(a.id) ?? []), b.id]);
    connections.set(b.id, [...(connections.get(b.id) ?? []), a.id]);
  }
  const reached = new Set([switches[0].attributes.id]);
  const pending = [...reached];
  while (pending.length) {
    for (const next of connections.get(pending.pop()!) ?? []) {
      if (!reached.has(next)) {
        reached.add(next);
        pending.push(next);
      }
    }
  }
  const alone = switches.find((item) => !reached.has(item.attributes.id));
  if (alone) {
    error(
      i18n.t("problems.unreachable", { id: alone.attributes.id }),
      "NetworkSwitch",
      alone
    );
  }
}

function missingReferences(scenario: Scenario, item: Item): Reference[] {
  return Object.values(item.relationships)
    .flatMap((value) =>
      isReference(value)
        ? [value]
        : value && typeof value === "object"
          ? Object.values(value).filter(isReference)
          : []
    )
    .filter(
      (reference) =>
        reference.class !== "Topology" &&
        !findItem(scenario, reference.class, reference.id)
    );
}
