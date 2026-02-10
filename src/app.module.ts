import { Module } from "@nestjs/common";

import { RunCommand } from "./commands/run.command.js";
import { StartCommand } from "./commands/start.command.js";
import { DeepAgentFactory } from "./services/deep-agent.factory.js";
import { SandboxWorkspaceService } from "./services/sandbox-workspace.service.js";
import { ShellExecutorService } from "./services/shell-executor.service.js";
import { TdaiOrchestratorService } from "./services/tdai-orchestrator.service.js";

@Module({
  providers: [
    StartCommand,
    RunCommand,
    TdaiOrchestratorService,
    DeepAgentFactory,
    SandboxWorkspaceService,
    ShellExecutorService,
  ],
})
export class AppModule {}
