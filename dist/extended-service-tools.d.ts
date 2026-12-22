import type { ServiceAccess } from './service-access.js';
/**
 * The small callback surface keeps these tools independent of the plugin
 * entrypoint.  `call` is the already configured, JSON-parsing gog runner.
 */
export type ExtendedAccount = (value: unknown) => string;
export type ExtendedCall = (argv: string[]) => Promise<unknown>;
export type ExtendedTool = (name: string, parameters: unknown, execute: (params: Record<string, unknown>) => Promise<unknown>, description?: string) => void;
/**
 * Registers the intentionally narrow additions not shared with index.ts.
 *
 * The caller supplies the same account, call, and tool callbacks used by the
 * main entrypoint.  OAuth scopes are selected by service-access.ts: Classroom
 * includes classroom.courses.readonly, Apps Script includes
 * script.projects.readonly, and Search Console includes webmasters.readonly.
 */
export declare function registerExtendedServiceTools(serviceAccess: Readonly<ServiceAccess>, account: ExtendedAccount, call: ExtendedCall, tool: ExtendedTool): void;
