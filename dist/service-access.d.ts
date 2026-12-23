declare const CATALOG: {
    gmail: {
        write: true;
    };
    calendar: {
        mixedReadScopes: string[];
    };
    chat: {
        mixedReadScopes: string[];
    };
    classroom: {
        mixedReadScopes: string[];
    };
    drive: {
        write: true;
        driveBacked: true;
    };
    driveactivity: {};
    drivelabels: {};
    docs: {
        mixedReadScopes: string[];
        driveBacked: true;
    };
    slides: {
        mixedReadScopes: string[];
        driveBacked: true;
    };
    contacts: {
        mixedReadScopes: string[];
    };
    tasks: {
        mixedReadScopes: string[];
    };
    sheets: {
        mixedReadScopes: string[];
        driveBacked: true;
    };
    people: {};
    forms: {
        mixedReadScopes: string[];
    };
    sites: {
        write: true;
        driveBacked: true;
    };
    meet: {
        mixedReadScopes: string[];
    };
    appscript: {
        mixedReadScopes: string[];
    };
    analytics: {};
    searchconsole: {
        mixedReadScopes: string[];
    };
    youtube: {};
    photos: {};
    adsense: {};
    ads: {
        unavailable: string;
    };
    photospicker: {};
    groups: {
        unavailable: string;
    };
    keep: {
        unavailable: string;
    };
    admin: {
        unavailable: string;
    };
};
type Service = keyof typeof CATALOG;
type UnavailableService = {
    [S in Service]: 'unavailable' extends keyof typeof CATALOG[S] ? S : never;
}[Service];
type WriteService = {
    [S in Service]: keyof typeof CATALOG[S] & ('mixedReadScopes' | 'write') extends never ? never : S;
}[Service];
export type ServiceAccess = {
    [S in Service]?: 'off' | (S extends UnavailableService ? never : 'read') | (S extends WriteService ? 'write' : never);
};
export declare function validateServiceAccess(input: unknown): {
    access: Readonly<ServiceAccess>;
    services: ("gmail" | "calendar" | "chat" | "classroom" | "drive" | "driveactivity" | "drivelabels" | "docs" | "slides" | "contacts" | "tasks" | "sheets" | "people" | "forms" | "sites" | "meet" | "appscript" | "analytics" | "searchconsole" | "youtube" | "photos" | "adsense" | "ads" | "photospicker" | "groups" | "keep" | "admin")[];
    scopeArgv: string[];
};
export {};
