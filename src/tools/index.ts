import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { READ_SPECS } from './read.js';
import { WRITE_SPECS } from './write.js';
import { buildTool, runSpec } from './spec.js';
import type { ToolSpec } from './spec.js';
import { CHANNEL_TOOL, CHANNEL_TOOL_NAME, searchChannelMessages } from './channels.js';
import type { CallToolResult } from './types.js';

export const ALL_SPECS: ToolSpec[] = [...READ_SPECS, ...WRITE_SPECS];

/**
 * Read tools that do not call the Dialpad API (so need no Dialpad key).
 * dialpad_search_channel_messages reads Cititec's captured copy of channel messages from Postgres.
 */
const LOCAL_TOOLS: ReadonlyArray<{ tool: Tool; run: (args: Record<string, unknown>) => Promise<CallToolResult> }> = [
  { tool: CHANNEL_TOOL, run: (args) => searchChannelMessages(args) },
];

export const ALL_TOOLS: Tool[] = [...ALL_SPECS.map(buildTool), ...LOCAL_TOOLS.map((t) => t.tool)];

/** For the MCP host's `read_tools`: GET tools, the stats export request and the channel message search. */
export const READ_TOOL_NAMES: readonly string[] = [
  ...ALL_SPECS.filter((s) => s.kind !== 'write').map((s) => s.name),
  CHANNEL_TOOL_NAME,
];

/** For the MCP host's `write_tools`: every call is an approval-gated proposal. */
export const WRITE_TOOL_NAMES: readonly string[] = ALL_SPECS.filter((s) => s.kind === 'write').map((s) => s.name);

/** Tools that return personal information (call logs, transcripts, contacts, exports) or internal URLs: admin-gate them. */
export const SENSITIVE_TOOL_NAMES: ReadonlySet<string> = new Set(ALL_SPECS.filter((s) => s.sensitive).map((s) => s.name));

const SPEC_BY_NAME = new Map(ALL_SPECS.map((s) => [s.name, s]));
const LOCAL_BY_NAME = new Map(LOCAL_TOOLS.map((t) => [t.tool.name, t]));

export async function dispatchToolCall(name: string, args: Record<string, unknown>): Promise<CallToolResult> {
  const local = LOCAL_BY_NAME.get(name);
  if (local) return local.run(args);
  const spec = SPEC_BY_NAME.get(name);
  if (!spec) return { content: [{ type: 'text', text: `Unknown tool: ${name}` }], isError: true };
  return runSpec(spec, args);
}
