// The one model call: Claude Haiku writes the SQL. Everything around it (the guard, the run, the chart) is plain code.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { Usage } from "./budget.js";
import { ASK_MODEL, Generated, systemPrompt } from "./prompt.js";

export type Retry = { sql: string; error: string };
export type Generate = (question: string, retry?: Retry) => Promise<{ out: Generated; usage: Usage }>;

export function claude(client: Anthropic, overview: string): Generate {
  const system = systemPrompt(overview);
  return async (question, retry) => {
    const messages: Anthropic.MessageParam[] = [{ role: "user", content: `<question>\n${question}\n</question>` }];
    if (retry) {
      // One correction: the model sees its own query and exactly why it was refused or failed.
      messages.push(
        { role: "assistant", content: JSON.stringify({ can_answer: true, reason: "", title: "", sql: retry.sql, money: false, parts: [] }) },
        { role: "user", content: `That query did not work: ${retry.error}\nWrite a corrected query for the same question.` },
      );
    }
    const res = await client.messages.parse({
      model: ASK_MODEL,
      max_tokens: 1500, // measured: about 350 output tokens at this effort. The ceiling bounds the cost of one call
      output_config: { effort: "low", format: zodOutputFormat(Generated) },
      system,
      messages,
    });
    if (res.stop_reason === "refusal") throw new Error(`The model declined: ${res.stop_details?.category ?? "no category"}`);
    if (res.stop_reason === "max_tokens") throw new Error("The reply hit max_tokens");
    if (!res.parsed_output) throw new Error("The reply did not match the schema");
    return { out: res.parsed_output, usage: res.usage };
  };
}
