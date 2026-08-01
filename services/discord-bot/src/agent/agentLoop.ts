import type OpenAI from 'openai';
import type { ChatClient, OpenRouterChatParams } from '../ai/client';
import { costUsdMicros, type OpenRouterUsage } from '../ai/cost';
import { SYSTEM_PROMPT } from './systemPrompt';
import type { McpBridge, McpToolDef } from '../mcp/mcpClient';
import { classifyBrowse } from './browseIntent';

export type AskResult = {
  text: string;
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
  costUsdMicros: number;
  rounds: number;
};

export type PrefetchedTool = {
  name: string;
  args: Record<string, unknown>;
  resultText: string;
};

const MAX_ROUNDS = 8;
const MAX_TOOL_RESULT_CHARS = 8000;

export function toAiTools(defs: McpToolDef[]): OpenAI.Chat.Completions.ChatCompletionTool[] {
  return defs.map((d) => ({ type: 'function', function: { name: d.name, description: d.description, parameters: d.inputSchema } }));
}

/**
 * Build synthetic assistant tool_calls + tool result messages so the model sees
 * the same shape as a normal tool round (better grounding than a prose note).
 */
export function prefetchMessages(prefetched: PrefetchedTool[]): OpenAI.Chat.Completions.ChatCompletionMessageParam[] {
  if (prefetched.length === 0) return [];
  const toolCalls = prefetched.map((p, i) => ({
    id: `prefetch_${p.name}_${i}`,
    type: 'function' as const,
    function: { name: p.name, arguments: JSON.stringify(p.args) }
  }));
  const assistant: OpenAI.Chat.Completions.ChatCompletionMessageParam = {
    role: 'assistant',
    content: null,
    tool_calls: toolCalls
  } as OpenAI.Chat.Completions.ChatCompletionMessageParam;
  const tools: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = prefetched.map((p, i) => ({
    role: 'tool',
    tool_call_id: `prefetch_${p.name}_${i}`,
    content: p.resultText.slice(0, MAX_TOOL_RESULT_CHARS)
  }));
  return [assistant, ...tools];
}

async function resolveBrowsePrefetch(
  mcp: Pick<McpBridge, 'callTool'>,
  question: string
): Promise<PrefetchedTool[]> {
  const intent = classifyBrowse(question);
  if (intent.kind === 'none') return [];

  const name = intent.kind === 'find_items' ? 'find_items' : 'find_hunting_places';
  const args = intent.args as Record<string, unknown>;
  try {
    const result = await mcp.callTool(name, args);
    const text = result.text.slice(0, MAX_TOOL_RESULT_CHARS);
    return [{ name, args, resultText: result.isError ? `Tool failed: ${text}` : text }];
  } catch (err) {
    return [{ name, args, resultText: `Tool failed: ${String(err)}` }];
  }
}

export async function runAsk(deps: {
  ai: ChatClient;
  mcp: Pick<McpBridge, 'callTool'>;
  tools: OpenAI.Chat.Completions.ChatCompletionTool[];
  model: string;
  maxOutputTokens: number;
  question: string;
  askerName: string;
  userContext?: string | null;
  /** Explicit prefetch; when omitted, browse intent may auto-prefetch catalog tools. */
  prefetchedTools?: PrefetchedTool[];
  /** Disable auto browse routing (unit tests that need a clean path). */
  skipBrowsePrefetch?: boolean;
}): Promise<AskResult> {
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [{ role: 'system', content: SYSTEM_PROMPT }];
  if (deps.userContext) messages.push({ role: 'system', content: deps.userContext });
  messages.push({ role: 'user', content: `${deps.askerName} asks: ${deps.question}` });

  const prefetched =
    deps.prefetchedTools ??
    (deps.skipBrowsePrefetch ? [] : await resolveBrowsePrefetch(deps.mcp, deps.question));
  messages.push(...prefetchMessages(prefetched));

  let inputTokens = 0,
    outputTokens = 0,
    cacheRead = 0,
    micros = 0,
    rounds = 0;

  const trace = process.env.AGENT_TRACE === '1' ? (msg: string): void => console.error(`[agent-trace] ${msg}`) : undefined;

  const finish = (text: string): AskResult => ({
    text,
    inputTokens,
    outputTokens,
    cacheCreationTokens: 0,
    cacheReadTokens: cacheRead,
    costUsdMicros: micros,
    rounds
  });

  const answerToolCall = async (tc: OpenAI.Chat.Completions.ChatCompletionMessageToolCall): Promise<string> => {
    if (tc.type !== 'function') return 'Tool failed: unsupported tool call type';

    let args: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(tc.function.arguments || '{}');
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return 'Tool failed: invalid tool arguments';
      args = parsed as Record<string, unknown>;
    } catch {
      return 'Tool failed: invalid tool arguments';
    }

    try {
      const result = await deps.mcp.callTool(tc.function.name, args);
      const text = result.text.slice(0, MAX_TOOL_RESULT_CHARS);
      return result.isError ? `Tool failed: ${text}` : text;
    } catch (err) {
      return `Tool failed: ${String(err)}`;
    }
  };

  while (rounds < MAX_ROUNDS) {
    rounds += 1;
    const roundStartedAt = Date.now();
    trace?.(`round ${rounds}: calling completions.create`);
    const response = await deps.ai.chat.completions.create({
      model: deps.model,
      max_tokens: deps.maxOutputTokens,
      tools: deps.tools,
      messages,
      reasoning: { enabled: false }
    } as OpenRouterChatParams);

    const choice = response.choices?.[0];
    trace?.(`round ${rounds}: finish_reason=${choice?.finish_reason ?? 'none'} in ${Date.now() - roundStartedAt}ms`);

    const usage = response.usage as OpenRouterUsage | undefined;
    inputTokens += usage?.prompt_tokens ?? 0;
    outputTokens += usage?.completion_tokens ?? 0;
    cacheRead += usage?.prompt_tokens_details?.cached_tokens ?? 0;
    micros += costUsdMicros(usage);

    const message = choice?.message;
    if (!message) return finish('I could not produce an answer.');

    const toolCalls = message.tool_calls ?? [];
    if (!toolCalls.length) return finish(message.content?.trim() || 'I could not produce an answer.');

    messages.push(message);
    for (const tc of toolCalls) {
      messages.push({ role: 'tool', tool_call_id: tc.id, content: await answerToolCall(tc) });
    }
  }

  return finish('I ran out of steps answering that — try a more specific question.');
}
