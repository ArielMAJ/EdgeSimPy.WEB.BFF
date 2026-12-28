import { z } from "zod";
import { UserInputError } from "../../errors";
import ScenarioResolver from "../../graphql/resolvers/Scenario/scenario.resolver";
import type { Scenario as SavedScenario } from "../../graphql/resolvers/Scenario/types/scenario.types";
import type { RequestContext } from "../../services/authentication/session.service";
import {
  DEFAULT_SETTINGS,
  ScenarioSettings,
  buildScenario,
} from "../../services/scenarios/build";
import {
  SERVER_MODELS,
  ServerModel,
  addServer,
  addUser,
  isCloud,
  isWalking,
  placesForUsers,
  removeItem,
  setMovement,
} from "../../services/scenarios/edit";
import { parseScenario } from "../../services/scenarios/json";
import { createRandom } from "../../services/scenarios/random";
import { resizeCity, sizeOf } from "../../services/scenarios/resize";
import {
  PARTS,
  settingsOf,
  shufflePart,
} from "../../services/scenarios/shuffle";
import {
  Point,
  Scenario,
  countItems,
  findItem,
  itemsOf,
  samePoint,
} from "../../services/scenarios/types";
import { findProblems } from "../../services/scenarios/validate";
import { readText, writeText } from "../../services/storage/contents";
import {
  AddTool,
  PAGE,
  compact,
  idOf,
  linkTo,
  offset,
  requireMine,
  requireSomething,
  scope,
  search,
} from "./shared";

const MOST_BYTES = 10 * 1024 * 1024;
/** Longer lists only fill the attention of the assistant */
const MOST_LISTED = 100;
const MOST_USERS = 300;
/** The largest city that the app draws has about 2 thousand */
const MOST_ITEMS = 8000;
const MOST_REFERENCES = 40_000;

const whole = (min: number, max: number) => z.number().int().min(min).max(max);
const seed = whole(0, 4_294_967_295);
const name = z.string().trim().min(1).max(100);
const description = z.string().max(2000);
const place = z
  .tuple([z.number(), z.number()])
  .describe("One of the `places` of get_scenario, as [x, y]");

const settings = {
  walking: z
    .number()
    .min(0)
    .max(1)
    .describe("Share of the users that walk around, 0 to 1"),
  pause: whole(1, 200).describe("Steps that who walks rests in each place"),
  service_size: z
    .enum(["light", "mixed", "heavy"])
    .describe("CPU and memory that the services need"),
  tolerance: z
    .enum(["strict", "mixed", "relaxed"])
    .describe(
      "Delay that users accept: strict needs a server nearby, relaxed can use the cloud"
    ),
};

export function addScenarioTools(add: AddTool, context: RequestContext): void {
  const scenarios = new ScenarioResolver();

  const open = async (id: string) => {
    const saved = await scenarios.scenario(context, id);
    if (!saved.ready) {
      throw new UserInputError("The file of this scenario was not saved.");
    }
    return { saved, city: read(await readText(saved.filePath)) };
  };

  /** Refuses what can't be simulated, as nobody sees it before running. */
  const write = async (id: string, path: string, city: Scenario) => {
    const text = JSON.stringify(city);
    await writeText(path, text, MOST_BYTES);
    return scenarios.completeScenario(
      context,
      id,
      Buffer.byteLength(text),
      countItems(city)
    );
  };

  const createWith = async (
    about: { name: string; description: string },
    city: Scenario
  ) => {
    requireRunnable(city);
    const { scenario } = await scenarios.createScenario(context, about);
    try {
      return describe(await write(scenario.id, scenario.filePath, city), city);
    } catch (error) {
      // Without its file it is only in the way, and takes a place
      await scenarios.deleteScenario(context, scenario.id).catch(() => {});
      throw error;
    }
  };

  add("list_scenarios", {
    title: "List scenarios",
    kind: "looks",
    description:
      "Cities that can be simulated, newest first, with how much each one has.",
    input: { scope, search, offset },
    run: async (given) => {
      const found = await scenarios.scenarios(context, {
        ...given,
        limit: PAGE,
      });
      return {
        scenarios: found.map(brief),
        ...(found.length === PAGE && { next_offset: given.offset + PAGE }),
      };
    },
  });

  add("get_scenario", {
    title: "Read a scenario",
    kind: "looks",
    description:
      "A city in detail: its places, servers and users, how much the services need and the " +
      "servers have, and what is wrong with it.",
    input: {
      id: idOf("scenario"),
      with_file_link: z
        .boolean()
        .default(false)
        .describe(
          "Also a link to download the EdgeSimPy file, which works for one hour"
        ),
    },
    run: async ({ id, with_file_link }) => {
      const { saved, city } = await open(id);
      return {
        ...describe(saved, city),
        ...(with_file_link && { file: await scenarios.downloadUrl(saved) }),
      };
    },
  });

  add("create_scenario", {
    title: "Create a scenario",
    kind: "adds",
    description:
      "Draws a city from a few numbers. The same numbers and seed always draw the same " +
      "city, so other seeds are other cities of the same kind, good to repeat an experiment.",
    input: {
      name,
      description: description.default(""),
      columns: whole(1, 10).default(DEFAULT_SETTINGS.columns),
      rows: whole(1, 10).default(DEFAULT_SETTINGS.rows),
      servers: whole(1, 100)
        .default(DEFAULT_SETTINGS.servers)
        .describe("Edge servers, at most one for each place (columns × rows)"),
      users: whole(1, MOST_USERS)
        .default(DEFAULT_SETTINGS.users)
        .describe("Each one uses one service"),
      walking: settings.walking.default(DEFAULT_SETTINGS.walking),
      pause: settings.pause.default(DEFAULT_SETTINGS.pause),
      service_size: settings.service_size.default(DEFAULT_SETTINGS.serviceSize),
      tolerance: settings.tolerance.default(DEFAULT_SETTINGS.tolerance),
      cloud: z
        .boolean()
        .default(DEFAULT_SETTINGS.cloud)
        .describe("A far away server with room for everything"),
      cloud_delay: whole(10, 1000)
        .default(DEFAULT_SETTINGS.cloudDelay)
        .describe("Delay of the link to the cloud, in milliseconds"),
      seed: seed.default(DEFAULT_SETTINGS.seed),
    },
    run: async ({ name, description, service_size, cloud_delay, ...given }) => {
      const places = given.columns * given.rows;
      if (given.servers > places) {
        throw new UserInputError(
          `This city has ${places} places, so it can have up to ${places} servers.`
        );
      }
      const city = buildScenario({
        ...given,
        serviceSize: service_size,
        cloudDelay: cloud_delay,
      });
      return createWith({ name, description }, city);
    },
  });

  add("import_scenario", {
    title: "Import a scenario",
    kind: "adds",
    description:
      "Saves an EdgeSimPy input file that already exists. To make a new city, create_scenario " +
      "is simpler.",
    input: {
      name,
      description: description.default(""),
      file: z.string().min(2).max(3_500_000).describe("The whole JSON"),
    },
    run: async ({ name, description, file }) =>
      createWith({ name, description }, read(file)),
  });

  add("change_scenario", {
    title: "Change a scenario",
    kind: "changes",
    description:
      "Changes a city of the person, or with `save_as` makes a changed copy of any, which is " +
      "better when it already has simulations: they keep the results, but not the old city.",
    input: {
      id: idOf("scenario"),
      save_as: name
        .optional()
        .describe("Name of the copy. The original stays as it was"),
      name: name.optional(),
      description: description.optional(),
      columns: whole(1, 10).optional(),
      rows: whole(1, 10).optional(),
      add_servers: z
        .array(
          z.strictObject({
            at: place,
            model: z.enum(["E5430", "E5507", "E5645"]).describe(
              (["E5430", "E5507", "E5645"] as ServerModel[])
                .map((model) => {
                  const { cpu, memory, max } = SERVER_MODELS[model];
                  return `${model}: ${cpu} CPUs, ${memory} MB, ${max} W`;
                })
                .join("; ")
            ),
          })
        )
        .max(50)
        .default([]),
      remove_servers: z
        .array(whole(1, 1e9))
        .max(100)
        .default([])
        .describe("Ids"),
      add_users: z
        .array(
          z.strictObject({
            at: place,
            cpu: whole(1, 64).default(1),
            memory: whole(128, 65_536).default(1024).describe("In MB"),
            max_delay: whole(1, 5000).describe(
              "The most that the user accepts, in milliseconds"
            ),
            walks: z.boolean().default(false),
          })
        )
        .max(MOST_USERS)
        .default([]),
      remove_users: z
        .array(whole(1, 1e9))
        .max(MOST_USERS)
        .default([])
        .describe("Ids"),
      draw_again: z
        .array(z.enum(PARTS))
        .max(PARTS.length)
        .default([])
        .describe(
          "Parts to draw again: where servers are, where users are, what services need and " +
            "how much delay is accepted (needs), or the walks"
        ),
      service_size: settings.service_size.optional(),
      tolerance: settings.tolerance.optional(),
      seed: seed.default(1).describe("Of what is drawn again"),
    },
    run: async (given) => {
      const { id, save_as, seed, draw_again, service_size, tolerance } = given;
      const { saved, city: before } = await open(id);
      if (!save_as) requireMine(saved);
      if ((service_size || tolerance) && !draw_again.includes("needs")) {
        throw new UserInputError(
          "`service_size` and `tolerance` need `draw_again` with `needs`."
        );
      }
      const city = change(before, given);
      const isSame = city === before;
      if (save_as) {
        return createWith(
          {
            name: save_as,
            description: given.description ?? saved.description,
          },
          city
        );
      }
      if (isSame) requireSomething({ a: given.name, b: given.description });
      else requireRunnable(city);
      let now = saved;
      if (given.name !== undefined || given.description !== undefined) {
        now = await scenarios.updateScenario(context, id, {
          name: given.name ?? saved.name,
          description: given.description ?? saved.description,
        });
      }
      if (!isSame) now = await write(id, saved.filePath, city);
      return describe(now, city);
    },
  });

  function change(
    before: Scenario,
    given: {
      columns?: number;
      rows?: number;
      add_servers: { at: [number, number]; model: ServerModel }[];
      remove_servers: number[];
      add_users: {
        at: [number, number];
        cpu: number;
        memory: number;
        max_delay: number;
        walks: boolean;
      }[];
      remove_users: number[];
      draw_again: (typeof PARTS)[number][];
      service_size?: ScenarioSettings["serviceSize"];
      tolerance?: ScenarioSettings["tolerance"];
      seed: number;
    }
  ): Scenario {
    let city = before;
    const random = createRandom(given.seed);
    if (given.columns !== undefined || given.rows !== undefined) {
      const size = sizeOf(city);
      if (!size) {
        throw new UserInputError(
          "The size of this city can't be changed, as it isn't a grid."
        );
      }
      city = resizeCity(city, {
        columns: given.columns ?? size.columns,
        rows: given.rows ?? size.rows,
      });
    }
    for (const [type, ids] of [
      ["EdgeServer", given.remove_servers],
      ["User", given.remove_users],
    ] as const) {
      for (const one of ids) {
        const item = findItem(city, type, one);
        if (!item) throw new UserInputError(`There is no ${type} ${one}.`);
        if (item.relationships.container_registries?.length) {
          throw new UserInputError(
            `Server ${one} has the images of all the services, so it has to stay.`
          );
        }
        city = removeItem(city, type, one);
      }
    }
    const requirePlace = (at: Point) => {
      if (!placesForUsers(city).some((place) => samePoint(place, at))) {
        throw new UserInputError(`There is no place at ${at.join(", ")}.`);
      }
    };
    for (const { at, model } of given.add_servers) {
      requirePlace(at);
      city = addServer(city, at, model);
    }
    for (const { at, max_delay, walks, ...needs } of given.add_users) {
      requirePlace(at);
      city = addUser(city, { at, sla: max_delay, ...needs });
      const added = itemsOf(city, "User").at(-1)!.attributes.id;
      if (walks) city = setMovement(city, added, true, random);
    }
    const drawing: ScenarioSettings = {
      ...settingsOf(city),
      ...(given.service_size && { serviceSize: given.service_size }),
      ...(given.tolerance && { tolerance: given.tolerance }),
    };
    for (const part of given.draw_again) {
      city = shufflePart(city, part, drawing, random);
    }
    return city;
  }
}

function read(text: string): Scenario {
  let city: Scenario;
  try {
    city = parseScenario(text);
  } catch (error) {
    throw new UserInputError((error as Error).message);
  }
  // Looking for what is missing compares each reference with every item
  const items = Object.values(city).flat();
  const references = items.reduce(
    (sum, { relationships }) =>
      sum +
      Object.values(relationships).reduce(
        (all, one) =>
          all + (one && typeof one === "object" ? Object.keys(one).length : 1),
        0
      ),
    0
  );
  if (items.length > MOST_ITEMS || references > MOST_REFERENCES) {
    throw new UserInputError("This scenario is too large to be read here.");
  }
  return city;
}

function requireRunnable(city: Scenario): void {
  const errors = findProblems(city).filter(({ level }) => level === "error");
  if (errors.length) {
    throw new UserInputError(
      "Nothing was saved, as this can't be simulated:\n" +
        errors
          .slice(0, 10)
          .map(({ message }) => message)
          .join("\n")
    );
  }
}

const countOf = (scenario: SavedScenario, type: string): number =>
  scenario.counts.find((one) => one.type === type)?.count ?? 0;

export const brief = (scenario: SavedScenario) =>
  compact({
    id: scenario.id,
    name: scenario.name,
    description: scenario.description,
    servers: countOf(scenario, "EdgeServer"),
    users: countOf(scenario, "User"),
    services: countOf(scenario, "Service"),
    ready: scenario.ready ? undefined : false,
    owner: scenario.mine ? "the person" : scenario.ownerName,
    visibility: scenario.visibility,
    link: linkTo("scenarios", scenario.id),
  });

function describe(saved: SavedScenario, city: Scenario) {
  const servers = itemsOf(city, "EdgeServer");
  const users = itemsOf(city, "User");
  const services = itemsOf(city, "Service");
  const total = (items: typeof servers, field: string) =>
    items.reduce(
      (sum, { attributes }) => sum + (Number(attributes[field]) || 0),
      0
    );
  const edge = servers.filter((server) => !isCloud(server));
  const slas = users
    .flatMap(({ attributes }) => Object.values(attributes.delay_slas ?? {}))
    .map(Number)
    .filter(Number.isFinite);
  const places = placesForUsers(city);
  return {
    ...brief(saved),
    ...sizeOf(city),
    places: places.slice(0, MOST_LISTED),
    edge_servers: edge.slice(0, MOST_LISTED).map(({ attributes }) => ({
      id: attributes.id,
      model: attributes.model_name,
      at: attributes.coordinates,
      cpu: attributes.cpu,
      memory: attributes.memory,
    })),
    has_cloud: servers.length > edge.length,
    users_walking: users.filter(isWalking).length,
    accepted_delay_ms: slas.length
      ? { lowest: Math.min(...slas), highest: Math.max(...slas) }
      : undefined,
    demand: {
      cpu: total(services, "cpu_demand"),
      memory: total(services, "memory_demand"),
    },
    edge_capacity: { cpu: total(edge, "cpu"), memory: total(edge, "memory") },
    user_ids: users
      .slice(0, MOST_LISTED)
      .map(({ attributes }) => attributes.id),
    problems: findProblems(city)
      .slice(0, 20)
      .map(({ level, message }) => `${level}: ${message}`),
  };
}
