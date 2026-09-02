#!/usr/bin/env node

import { defineCommand, runMain } from "citty";
import { render, renderToString } from "ink";
import { createElement } from "react";
import { createApplicationRuntime } from "./bootstrap.js";
import { LlmConfigError, loadLlmConfig } from "./config.js";
import { DataStoreError } from "./storage/index.js";
import { App } from "./tui/app.js";

const main = defineCommand({
  meta: {
    name: "daijob",
    version: "0.0.1",
    description: "Your personal job-search agent",
  },

  async run() {
    try {
      const runtime = await createApplicationRuntime(loadLlmConfig());
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        const output = renderToString(
          createElement(App, {
            ...runtime,
            viewport: {
              columns: process.stdout.columns ?? 80,
              rows: process.stdout.rows ?? 24,
            },
          }),
        );
        process.stdout.write(`${output}\n`);
        return;
      }

      const { waitUntilExit } = render(createElement(App, runtime), {
        alternateScreen: true,
        exitOnCtrlC: false,
      });
      await waitUntilExit();
    } catch (error) {
      if (error instanceof LlmConfigError || error instanceof DataStoreError) {
        console.error(`\n${error.message}\n`);
        process.exitCode = 1;
        return;
      }

      throw error;
    }
  },
});

void runMain(main);
