#!/usr/bin/env node

import { defineCommand, runMain } from "citty";
import { render } from "ink";
import { createElement } from "react";
import { createApplicationAgent } from "./bootstrap.js";
import { LlmConfigError, loadLlmConfig } from "./config.js";
import { App } from "./tui/app.js";

const main = defineCommand({
  meta: {
    name: "daijob",
    version: "0.0.1",
    description: "Your personal job-search agent",
  },

  async run() {
    try {
      const agent = createApplicationAgent(loadLlmConfig());
      const { waitUntilExit } = render(createElement(App, { agent }));
      await waitUntilExit();
    } catch (error) {
      if (error instanceof LlmConfigError) {
        console.error(`\n${error.message}\n`);
        process.exitCode = 1;
        return;
      }

      throw error;
    }
  },
});

void runMain(main);
