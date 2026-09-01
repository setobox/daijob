#!/usr/bin/env node

import { createEchoAgent } from "@daijob/agent";
import { defineCommand, runMain } from "citty";
import { render } from "ink";
import { createElement } from "react";
import { App } from "./tui/app.js";

const main = defineCommand({
  meta: {
    name: "daijob",
    version: "0.0.1",
    description: "Your personal job-search agent",
  },

  async run() {
    const agent = createEchoAgent();
    const { waitUntilExit } = render(createElement(App, { agent }));
    await waitUntilExit();
  },
});

void runMain(main);
