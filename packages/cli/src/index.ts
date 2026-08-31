#!/usr/bin/env node

import { defineCommand, runMain } from "citty";

const main = defineCommand({
  meta: {
    name: "daijob",
    version: "0.0.1",
    description: "Your personal job-search agent",
  },

  run() {
    console.log("daijob — your personal job-search agent");
  },
});

runMain(main);
