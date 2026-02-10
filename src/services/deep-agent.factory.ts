import { Injectable } from "@nestjs/common";
import { ChatOpenAI } from "@langchain/openai";
import { createDeepAgent, type DeepAgent } from "deepagents";

import { LocalShellSandbox } from "./local-shell-sandbox.js";

interface DeepAgentBuildOptions {
  name: string;
  model: string;
  systemPrompt: string;
  backend: LocalShellSandbox;
}

@Injectable()
export class DeepAgentFactory {
  public create(options: DeepAgentBuildOptions): DeepAgent {
    const model = new ChatOpenAI({
      model: options.model,
    });

    return createDeepAgent({
      name: options.name,
      model,
      backend: options.backend,
      systemPrompt: options.systemPrompt,
    });
  }
}
