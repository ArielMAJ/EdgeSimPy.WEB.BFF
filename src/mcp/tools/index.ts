import type { McpServer } from "@modelcontextprotocol/server";
import type { ActingFor } from "../../services/authentication/connections.service";
import { addAccountTools } from "./account";
import { addAlgorithmTools } from "./algorithms";
import { addScenarioTools } from "./scenarios";
import { adder, contextOf } from "./shared";
import { addSimulationTools } from "./simulations";

export function addTools(server: McpServer, actingFor: ActingFor): void {
  const add = adder(server, actingFor);
  const context = contextOf(actingFor);
  addSimulationTools(add, context);
  addScenarioTools(add, context);
  addAlgorithmTools(add, context);
  addAccountTools(add, context, actingFor);
}
