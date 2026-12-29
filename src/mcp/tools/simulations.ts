import { waitUntil } from "@vercel/functions";
import { z } from "zod";
import { ApolloError, UserInputError } from "../../errors";
import AlgorithmResolver from "../../graphql/resolvers/Algorithm/algorithm.resolver";
import RunResolver from "../../graphql/resolvers/Run/run.resolver";
import { Run, RunStatus } from "../../graphql/resolvers/Run/types/run.types";
import ScenarioResolver from "../../graphql/resolvers/Scenario/scenario.resolver";
import UsageResolver from "../../graphql/resolvers/Usage/usage.resolver";
import type { RequestContext } from "../../services/authentication/session.service";
import { requireConfirmedUser } from "../../services/authentication/session.service";
import { readText } from "../../services/storage/contents";
import { compare, nameOf } from "../comparison";
import config from "../../config";
import {
  AddTool,
  PAGE,
  compact,
  idOf,
  linkTo,
  offset,
  round,
  scope,
  search,
} from "./shared";

/** Each one is a request to save it and another to start it */
const MOST_AT_A_TIME = 25;
const MOST_COMPARED = 50;
/** For admins, who have no limit */
const MOST_TOGETHER = 5;
/** Claude waits up to 5 minutes, but what is between it and here can wait less */
const LONGEST_WAIT = 45;
const LOOK_EVERY_MS = 3000;
/** Enough for a refusal to arrive. The simulation goes on */
const REFUSAL_MS = 1500;
const DEFAULT_SEED = 428_956_419;

const ids = (most: number) =>
  z
    .array(z.string().min(1).max(64))
    .min(1)
    .max(most)
    .describe("Ids of the simulations");
const step = z.number().int().min(0).max(2000);

const isOver = ({ status }: Run) =>
  status === RunStatus.succeeded || status === RunStatus.failed;
const isGoing = ({ status }: Run) =>
  status === RunStatus.queued || status === RunStatus.running;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function addSimulationTools(
  add: AddTool,
  context: RequestContext
): void {
  const runs = new RunResolver();
  const usage = new UsageResolver();

  const findAll = (ids: string[]) =>
    Promise.all([...new Set(ids)].map((id) => runs.run(context, id)));

  /**
   * Starts as many as there is room for. On Vercel each one only answers when it ends, so
   * it goes on after the answer of the tool. The others wait for the next call.
   */
  const startSome = async (waiting: Run[]): Promise<string | undefined> => {
    if (!waiting.length) return undefined;
    const { runsAtOnce } = await usage.usage(context);
    const room = Math.min(runsAtOnce.limit ?? MOST_TOGETHER, MOST_TOGETHER);
    const chosen = waiting.slice(0, Math.max(0, room - runsAtOnce.used));
    const problems = await Promise.all(
      chosen.map((run) => {
        const started = runs.startRun(context, run.id).then(
          () => undefined,
          (error) => {
            // Another call already started it
            if (error instanceof ApolloError) {
              return error.extensions.code === "CONFLICT"
                ? undefined
                : error.message;
            }
            console.error("[MCP] A simulation didn't start:", error);
            return "It could not start. Try again soon.";
          }
        );
        waitUntil(started);
        return Promise.race([started, sleep(REFUSAL_MS).then(() => undefined)]);
      })
    );
    return problems.find(Boolean);
  };

  const progressOf = (found: Run[], problem?: string) => {
    const count = (is: (run: Run) => boolean) => found.filter(is).length;
    const over = count(isOver);
    return {
      finished: over,
      going: count(isGoing),
      waiting: found.length - over - count(isGoing),
      ...(problem && { problem }),
      simulations: found.map(line),
      next:
        over === found.length
          ? "All of them ended. Use compare_simulations with these ids."
          : "Call wait_for_simulations with these ids, until all of them end. It also starts the ones that wait for room.",
    };
  };

  add("start_simulations", {
    title: "Start simulations",
    kind: "adds",
    description:
      `Runs each algorithm in each scenario with each seed, up to ${MOST_AT_A_TIME} ` +
      "simulations in one call. That is a benchmark: use the same scenarios, steps and " +
      "seeds for all the algorithms. Each simulation uses one credit when it starts. It " +
      "answers at once: then use wait_for_simulations.",
    input: {
      scenario_ids: z
        .array(z.string().min(1).max(64))
        .min(1)
        .max(MOST_AT_A_TIME),
      algorithms: z
        .array(
          z.strictObject({
            id: z.string().min(1).max(64),
            version: z
              .number()
              .int()
              .min(1)
              .optional()
              .describe("The last one, if not said"),
          })
        )
        .min(1)
        .max(MOST_AT_A_TIME),
      seeds: z
        .array(z.number().int().min(0).max(4_294_967_295))
        .min(1)
        .max(MOST_AT_A_TIME)
        .default([DEFAULT_SEED])
        .describe(
          "Of what is random in the algorithm. The city doesn't change with it"
        ),
      steps: z.number().int().min(1).max(2000).default(60),
      stop_when_placed: z
        .boolean()
        .default(false)
        .describe("Ends as soon as every service has a server"),
    },
    run: async ({
      scenario_ids,
      algorithms,
      seeds,
      steps,
      stop_when_placed,
    }) => {
      const all = [...new Set(scenario_ids)].flatMap((scenarioId) =>
        [...new Set(seeds)].flatMap((seed) =>
          algorithms.map(({ id, version }) => ({
            scenarioId,
            algorithm: id,
            algorithmVersion: version,
            maxSteps: steps,
            seed,
            stopWhenPlaced: stop_when_placed,
          }))
        )
      );
      if (all.length > MOST_AT_A_TIME) {
        throw new UserInputError(
          `This is ${all.length} simulations. Start up to ${MOST_AT_A_TIME} in each call.`
        );
      }
      await requireConfirmedUser(context);
      const { credits, savedRuns } = await usage.usage(context);
      if (credits !== null && credits < all.length) {
        throw new UserInputError(
          `This needs ${all.length} credits, and there are ${credits}.`
        );
      }
      if (
        savedRuns.limit !== null &&
        savedRuns.limit - savedRuns.used < all.length
      ) {
        throw new UserInputError(
          `There is room to save ${Math.max(0, savedRuns.limit - savedRuns.used)} more simulations, and this is ${all.length}. Delete old ones first.`
        );
      }
      // Before saving any, or a wrong id would leave the ones before it waiting
      await Promise.all([
        ...[...new Set(scenario_ids)].map((id) =>
          new ScenarioResolver().scenario(context, id)
        ),
        ...algorithms.map(({ id, version }) => {
          const reader = new AlgorithmResolver();
          return version
            ? reader.algorithmCode(context, id, version)
            : reader.algorithm(context, id);
        }),
      ]);
      const created: Run[] = [];
      let problem: string | undefined;
      for (const input of all) {
        try {
          created.push(await runs.createRun(context, input));
        } catch (error) {
          if (!created.length || !(error instanceof ApolloError)) throw error;
          problem = `Only ${created.length} of ${all.length} were created: ${error.message}`;
          break;
        }
      }
      const refused = await startSome(created);
      const now = await findAll(created.map(({ id }) => id));
      return progressOf(now, problem ?? refused);
    },
  });

  add("wait_for_simulations", {
    title: "Wait for simulations",
    kind: "adds",
    description:
      "Follows simulations until they end, for up to `seconds`, and starts the ones of the " +
      "person that wait for room. Call it again while some didn't end.",
    input: {
      ids: ids(MOST_AT_A_TIME),
      seconds: z.number().int().min(0).max(LONGEST_WAIT).default(30),
    },
    run: async ({ ids, seconds }) => {
      const until = Date.now() + seconds * 1000;
      let found = await findAll(ids);
      let problem: string | undefined;
      for (;;) {
        const waiting = found.filter(
          (run) => run.status === RunStatus.created && run.mine
        );
        if (waiting.length) {
          problem = await startSome(waiting);
          // Without credits, or over the limit of the day, waiting doesn't help
          if (problem && !found.some(isGoing)) break;
        }
        if (found.every(isOver) || Date.now() + LOOK_EVERY_MS > until) break;
        await sleep(LOOK_EVERY_MS);
        const over = new Map(found.filter(isOver).map((run) => [run.id, run]));
        const again = await findAll(
          found.filter((run) => !isOver(run)).map(({ id }) => id)
        );
        const news = new Map(again.map((run) => [run.id, run]));
        found = found.map(({ id }) => over.get(id) ?? news.get(id)!);
      }
      return progressOf(found, problem);
    },
  });

  add("compare_simulations", {
    title: "Compare simulations",
    kind: "looks",
    description:
      "Compares algorithms with the simulations that ended: in each city, the mean of each " +
      "measure, how much it changes between simulations, and which algorithm was the best. " +
      "Also gives the link of the page that shows it.",
    input: { ids: ids(MOST_COMPARED) },
    run: async ({ ids }) => {
      const found = await findAll(ids);
      const right = found.filter(
        (run) => run.status === RunStatus.succeeded && run.summary
      );
      if (!right.length) {
        throw new UserInputError(
          "None of these simulations has results. Use wait_for_simulations first."
        );
      }
      const missing = found.filter((run) => !right.includes(run));
      return {
        ...compare(right),
        ...(missing.length && { not_compared: missing.map(line) }),
        link: `${config.APP_URL}/compare?ids=${right.map(({ id }) => id).join()}`,
      };
    },
  });

  add("list_simulations", {
    title: "List simulations",
    kind: "looks",
    description:
      "Simulations that were created, newest first, with their main results.",
    input: {
      scope: scope.default("mine" as any),
      search,
      offset,
      scenario_id: z.string().max(64).optional(),
      algorithm_id: z.string().max(64).optional(),
    },
    run: async ({ scenario_id, algorithm_id, ...given }) => {
      const found = await runs.runs(
        context,
        { ...given, limit: PAGE },
        scenario_id,
        algorithm_id
      );
      return {
        simulations: found.map(line),
        ...(found.length === PAGE && { next_offset: given.offset + PAGE }),
      };
    },
  });

  add("inspect_simulation", {
    title: "Look inside a simulation",
    kind: "looks",
    description:
      "What happened in each step: requests late or waiting, services placed and moved, and " +
      "what the algorithm wrote in the log. Good to find out why an algorithm did well or not.",
    input: {
      id: idOf("simulation"),
      from_step: step.default(0),
      to_step: step.default(2000),
      service: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe("Only what happened with this one"),
    },
    run: async ({ id, from_step, to_step, service }) => {
      const run = await runs.run(context, id);
      if (run.status !== RunStatus.succeeded) {
        return {
          ...line(run),
          note: "There is nothing to look at until it succeeds.",
        };
      }
      const trace = JSON.parse(await readText(run.tracePath)) as Trace;
      const frames = trace.frames.filter(
        ({ step }) => step >= from_step && step <= to_step
      );
      return {
        ...line(run),
        steps: sample(frames, MOST_STEPS).map(({ step, stats }) => ({
          step,
          late: stats.late,
          waiting: stats.waiting,
          answered: stats.answered,
          average_delay_ms: stats.averageDelay && round(stats.averageDelay, 1),
          placed: stats.placed,
          moving: stats.moving,
          edge_cpu_use: round(stats.edgeCpuUse, 2),
          power_w: round(stats.power, 0),
        })),
        ...first(
          "events",
          frames.flatMap(({ step, events }) =>
            events
              .filter((event) => !service || event.service === service)
              .map((event) => compact({ step, ...event }))
          )
        ),
        ...first(
          "decisions",
          frames.flatMap(({ step, decisions }) =>
            decisions
              .filter(
                (text) => !service || new RegExp(`\\b${service}\\b`).test(text)
              )
              .map((text) => `${step}: ${text}`)
          )
        ),
        at_the_end: atTheEnd(trace, frames.at(-1), service),
      };
    },
  });
}

const MOST_STEPS = 40;
const MOST_LINES = 80;

/** What is used here of the file that the simulator writes for the viewer */
interface Frame {
  step: number;
  servers: [cpu: number, memory: number, disk: number, power: number][];
  services: [status: string, server: number | null, target: number | null][];
  events: {
    type: string;
    service: number;
    from: number | null;
    to: number | null;
  }[];
  decisions: string[];
  stats: {
    answered: number;
    waiting: number;
    late: number;
    averageDelay: number | null;
    placed: number;
    moving: number;
    edgeCpuUse: number;
    power: number;
  };
}
interface Trace {
  entities: {
    servers: {
      id: number;
      name: string;
      cpu: number;
      memory: number;
      cloud: boolean;
    }[];
    services: { id: number }[];
  };
  frames: Frame[];
}

/** Spread over the whole time, with the first and the last. */
export function sample<T>(items: T[], most: number): T[] {
  if (items.length <= most) return items;
  return Array.from(
    { length: most },
    (_, index) => items[Math.round((index * (items.length - 1)) / (most - 1))]
  );
}

const first = (name: string, items: unknown[]) => ({
  [name]: items.slice(0, MOST_LINES),
  ...(items.length > MOST_LINES && {
    [`more_${name}`]: `${items.length - MOST_LINES} more. Ask for fewer steps to see them`,
  }),
});

function atTheEnd({ entities }: Trace, frame?: Frame, service?: number) {
  if (!frame) return undefined;
  if (service) {
    const index = entities.services.findIndex(({ id }) => id === service);
    if (index < 0) throw new UserInputError(`There is no service ${service}.`);
    const [status, server] = frame.services[index];
    return compact({ service, status, server });
  }
  return entities.servers.map(({ id, name, cpu, memory, cloud }, index) => ({
    server: id,
    model: name,
    services: frame.services.filter(([, server]) => server === id).length,
    ...(!cloud && {
      cpu: `${frame.servers[index][0]} of ${cpu}`,
      memory: `${frame.servers[index][1]} of ${memory}`,
    }),
  }));
}

const line = (run: Run) =>
  compact({
    id: run.id,
    status: run.status === RunStatus.created ? "waiting to start" : run.status,
    scenario: run.scenarioName,
    algorithm: `${nameOf(run)} v${run.algorithmVersion}`,
    is_instant: run.isInstant,
    seed: run.seed,
    steps: run.maxSteps,
    error: run.error,
    on_time:
      run.summary?.onTimeRate == null
        ? undefined
        : round(run.summary.onTimeRate),
    average_delay_ms:
      run.summary?.averageDelay == null
        ? undefined
        : round(run.summary.averageDelay, 1),
    owner: run.mine ? undefined : run.ownerName,
    link: linkTo("runs", run.id),
  });
