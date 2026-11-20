/**
 * This file collects all of our resolver functions and registers them with forge
 */

import Resolver from "@forge/resolver";
import * as query from "./resolvers/query";
import * as sheet from "./resolvers/sheet";
import * as refresh from "./resolvers/refresh";
import * as filter from "./resolvers/filter";
import * as sprint from "./resolvers/sprint";
import * as capacity from "./resolvers/capacity";
import * as fromJira from "./resolvers/fromJira";
import * as csvImport from "./resolvers/importCsv";
import * as realtime from "./resolvers/realtime";

/** Every resolver file. A new one has to be added here to be callable. */
const resolverModules = [
  query,
  sheet,
  refresh,
  filter,
  sprint,
  capacity,
  fromJira,
  csvImport,
  realtime,
];

/** Forge resolver that every resolver module registers its functions on. */
const resolver = new Resolver();

for (const handlers of resolverModules) {
  for (const [name, fn] of Object.entries(handlers)) {
    // throws if two files export the same name
    resolver.define(name, fn);
  }
}

/** Entry point Forge calls for every invoke() from the frontend. */
export const handler = resolver.getDefinitions();
