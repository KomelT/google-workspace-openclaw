declare module 'openclaw/plugin-sdk/plugin-entry' {
  export function definePluginEntry<T>(entry:T):T;
  export type AnyAgentTool = { name:string; description:string; parameters:unknown; execute:(toolCallId:string, params:Record<string,unknown>)=>Promise<unknown> };
  export interface OpenClawPluginApi {
    pluginConfig?: unknown;
    registerTool(tool: AnyAgentTool): void;
    registerHttpRoute(route: unknown): void;
    registerService?(service: { id: string; start(): void | Promise<void> }): void;
    logger?: { info?: (...args: any[]) => void; warn?: (...args: any[]) => void };
  }
}
declare module 'openclaw/plugin-sdk/core' { export function jsonResult(value: unknown): unknown; }
