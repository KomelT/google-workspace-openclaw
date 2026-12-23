import type { ServiceAccess } from './service-access.js';
import type { ExtendedAccount, ExtendedCall, ExtendedTool } from './extended-service-tools.js';
/**
 * Additional gog v0.48.2 Chat operations. `gog chat dm space` is only
 * exposed as a clearly labeled write because it may create a space.
 */
export declare function registerChatExtraTools(serviceAccess: Readonly<ServiceAccess>, account: ExtendedAccount, call: ExtendedCall, tool: ExtendedTool): void;
