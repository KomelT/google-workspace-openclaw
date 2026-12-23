import type { ServiceAccess } from './service-access.js';
import type { ExtendedAccount, ExtendedCall, ExtendedTool } from './extended-service-tools.js';
export declare function registerCoreExtraTools(serviceAccess: Readonly<ServiceAccess>, account: ExtendedAccount, call: ExtendedCall, tool: ExtendedTool): void;
