/**
 * This file collects all of our resolver functions and registers them with forge
 */

import Resolver from "@forge/resolver";
import * as host from "./resolvers/host";
import * as query from "./resolvers/query";
import * as sheet from "./resolvers/sheet";
import * as refresh from "./resolvers/refresh";
import * as filter from "./resolvers/filter";
import * as sprint from "./resolvers/sprint";
import * as capacity from "./resolvers/capacity";
import * as fromJira from "./resolvers/fromJira";
import * as csvImport from "./resolvers/importCsv";
import * as realtime from "./resolvers/realtime";

// todo: when u create a new file, add it here like how I did with host
const resolverModules = [
  host,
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

// creates an empty directory using the Forge Resolver class
const resolver = new Resolver();

// define all of your resolvers
for (const handlers of resolverModules) {
  for (const [name, fn] of Object.entries(handlers)) {
    // throws if two files export the same name
    resolver.define(name, fn);
  }
}

export const handler = resolver.getDefinitions();
