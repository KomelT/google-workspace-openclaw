import type { ServiceAccess } from './service-access.js';
import type { ExtendedAccount, ExtendedCall, ExtendedTool } from './extended-service-tools.js';
/** Additional bounded, read-only gog v0.48.2 surfaces. */
export declare function registerSpecialistExtraTools(serviceAccess: Readonly<ServiceAccess>, account: ExtendedAccount, call: ExtendedCall, tool: ExtendedTool): void;
