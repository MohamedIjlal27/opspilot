import { z } from 'zod';
import { CoreClient } from './core-client';
import { ToolError } from './errors';
import { Role, ToolDef, tools as defaultTools } from './tools';

export type ToolResult =
  | { ok: true; tool: string; data: unknown }
  | { ok: false; tool: string; error: { code: string; message: string } };

/** Executes a model-requested tool call. Never throws: failures become structured results the model can relay. */
export class ToolRunner {
  private readonly byName: Map<string, ToolDef>;

  constructor(
    private readonly core: CoreClient,
    defs: ToolDef[] = defaultTools,
  ) {
    this.byName = new Map(defs.map((d) => [d.name, d]));
  }

  /** What the model is allowed to see for this role (names + descriptions only). */
  listFor(role: Role) {
    return [...this.byName.values()]
      .filter((t) => t.allowedRoles.includes(role))
      .map(({ name, description }) => ({ name, description }));
  }

  /** Specs handed to the model, including a JSON Schema derived from the same zod schema that validates the call. */
  specsFor(role: Role) {
    return [...this.byName.values()]
      .filter((t) => t.allowedRoles.includes(role))
      .map((t) => ({ name: t.name, description: t.description, inputSchema: z.toJSONSchema(t.input) as Record<string, unknown> }));
  }

  async run(name: string, rawInput: unknown, role: Role): Promise<ToolResult> {
    try {
      const def = this.byName.get(name);
      if (!def) throw new ToolError('UNKNOWN_TOOL', `no such tool: ${name}`);
      if (!def.allowedRoles.includes(role)) throw new ToolError('FORBIDDEN', `tool not available to role ${role}`);
      const input = def.input.safeParse(rawInput);
      if (!input.success) {
        throw new ToolError('INVALID_INPUT', input.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
      }
      return { ok: true, tool: name, data: await def.run(input.data, this.core) };
    } catch (e) {
      const err = e instanceof ToolError ? e : new ToolError('UPSTREAM_ERROR', 'unexpected tool failure');
      return { ok: false, tool: name, error: { code: err.code, message: err.message } };
    }
  }
}
