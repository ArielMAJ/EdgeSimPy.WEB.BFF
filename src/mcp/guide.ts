import { UserInputError } from "../errors";
import reference from "./edgesimpy.json";

interface Member {
  type?: string;
  text?: string;
  signature?: string;
  onClass?: boolean;
}
const CLASSES = reference as Record<
  string,
  {
    text?: string;
    attributes: Record<string, Member>;
    methods: Record<string, Member>;
  }
>;

/** The simulator checks these rules, in `src/simulation/rules.py` of EdgeSimPy.API. */
export const GUIDE = `\
An algorithm is one Python file with a function \`algorithm(parameters)\`. It runs once in every \
step of the simulation, and decides where services run. \`parameters["current_step"]\` says which one.

What usually matters:
- \`esp.Service.all()\`: \`server\` (None while it isn't in one), \`being_provisioned\`, \
\`cpu_demand\`, \`memory_demand\`, \`application.users\`, and \`provision(server)\`, which places or moves it. \
Moving takes some steps, and the service doesn't answer meanwhile.
- \`esp.EdgeServer.all()\`: \`cpu\`, \`memory\`, \`cpu_demand\`, \`memory_demand\`, \
\`has_capacity_to_host(service)\`, \`network_switch\`, \`base_station\`, \`get_power_consumption()\`. \
\`model_name\` has "cloud" in the far away one, which has room for everything and a high delay.
- \`esp.User.all()\`: \`base_station\`, \`coordinates\`, \`applications\`, \`delays[str(app.id)]\` and \
\`delay_slas[str(app.id)]\`, which is the most that the user accepts, in milliseconds.
- \`esp.Topology.first()\`: the network, a graph of networkx whose links have \`delay\`.
- \`logger.info("...")\` of loguru writes why something was decided. inspect_simulation shows it in its step.

Rules:
- Modules: abc, bisect, collections, copy, dataclasses, datetime, decimal, edge_sim_py, enum, \
fractions, functools, heapq, itertools, json, logging, loguru, math, mesa, networkx, numpy, operator, \
queue, random, re, statistics, string, textwrap, time, types, typing, typing_extensions, uuid.
- No files, network, other programs, eval, exec or asynchronous code.
- Up to 100,000 characters. A run is stopped when it takes too long.
- Skip services with \`being_provisioned\`, and check the capacity before each \`provision\`.
- Use \`random\` or \`numpy.random\` as they are: the seed of the simulation is already set.

An example that works:

\`\`\`python
"""Places each service in the server with the most room."""

import edge_sim_py as esp
from loguru import logger


def algorithm(parameters):
    for service in esp.Service.all():
        if service.server or service.being_provisioned:
            continue

        servers = [s for s in esp.EdgeServer.all() if s.has_capacity_to_host(service)]
        if not servers:
            logger.info(f"No room for service {service.id}")
            continue

        best = max(servers, key=lambda s: s.cpu - s.cpu_demand)
        logger.info(f"Service {service.id} goes to server {best.id}")
        service.provision(best)
\`\`\`

For all the attributes and methods of a class, call this again with \`about\`. There are: \
${Object.keys(CLASSES).join(", ")}. get_algorithm shows the code of the ones that come with the system.`;

export function referenceOf(name: string): string {
  const known = Object.keys(CLASSES).find(
    (one) => one.toLowerCase() === name.trim().toLowerCase()
  );
  if (!known) {
    throw new UserInputError(
      `There is no ${name}. Choose one of: ${Object.keys(CLASSES).join(", ")}.`
    );
  }
  const { text = "", attributes, methods } = CLASSES[known];
  const lines = [
    `${known}. ${text}`,
    "",
    "Attributes:",
    ...Object.entries(attributes).map(
      ([attribute, { type, text }]) =>
        `- ${attribute}${type ? `: ${type}` : ""}${text ? `. ${text}` : ""}`
    ),
    "",
    "Methods:",
    ...Object.entries(methods).map(
      ([method, { signature = "()", text, onClass }]) =>
        `- ${onClass ? `${known}.` : ""}${method}${signature}${text ? `. ${text}` : ""}`
    ),
  ];
  return lines.join("\n");
}
