#!/usr/bin/env node

import "reflect-metadata";

import { CommandFactory } from "nest-commander";

import { AppModule } from "./app.module.js";

async function bootstrap(): Promise<void> {
  await CommandFactory.run(AppModule, {
    cliName: "tdai",
    version: "0.1.0",
    logger: ["error", "warn"],
    serviceErrorHandler: (error) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[tdai] ${message}`);
      process.exit(1);
    },
  });
}

void bootstrap();
