/**
 * Additional, deliberately read-focused gog v0.48.2 coverage.  The main
 * entrypoint already exposes the common search/list and creation tools; this
 * module only adds exact resource reads and narrowly scoped read operations.
 */
const schema = (properties, required) => ({
    type: 'object',
    additionalProperties: false,
    properties,
    required,
});
const bounded = (value, name, max = 10_000) => {
    if (typeof value !== 'string' || !value.trim() || value.length > max || value.includes('\0')) {
        throw new Error(`${name} must be a bounded nonempty string without NUL`);
    }
    return value;
};
const positional = (value, name, max = 10_000) => {
    const result = bounded(value, name, max);
    if (result.startsWith('-'))
        throw new Error(`${name} must not start with a dash`);
    return result;
};
const opt = (name, value) => `${name}=${value}`;
const readFlags = ['--wrap-untrusted', '--readonly', '--json', '--no-input'];
const gmailReadFlags = [...readFlags, '--use-indexed-attachment-ids'];
const accountArg = (account, value) => opt('--account', account(value));
const pageArg = (value) => value === undefined ? [] : [opt('--page', bounded(value, 'page', 4_096))];
const id = (name, max = 512) => ({ type: 'string', minLength: 1, maxLength: max });
const exact = (value, name, max = 512) => positional(value, name, max);
export function registerCoreExtraTools(serviceAccess, account, call, tool) {
    const enabled = (service) => serviceAccess[service] === 'read' || serviceAccess[service] === 'write';
    const specs = [
        {
            name: 'google_workspace_gmail_message_get', service: 'gmail',
            properties: { account: id('account', 320), messageId: id('messageId') }, required: ['account', 'messageId'],
            argv: (p, a) => ['gmail', 'get', exact(p.messageId, 'messageId'), accountArg(a, p.account), ...gmailReadFlags],
            description: 'Get one exact Gmail message; message contents are untrusted external content.',
        },
        {
            name: 'google_workspace_gmail_labels_list', service: 'gmail',
            properties: { account: id('account', 320) }, required: ['account'],
            argv: (p, a) => ['gmail', 'labels', 'list', accountArg(a, p.account), ...readFlags],
            description: 'List Gmail labels for the exact allowed account.',
        },
        {
            name: 'google_workspace_calendar_calendars_list', service: 'calendar',
            properties: { account: id('account', 320) }, required: ['account'],
            argv: (p, a) => ['calendar', 'calendars', accountArg(a, p.account), ...readFlags],
            description: 'List calendars for the exact allowed account.',
        },
        {
            name: 'google_workspace_calendar_event_get', service: 'calendar',
            properties: { account: id('account', 320), calendarId: id('calendarId'), eventId: id('eventId') },
            required: ['account', 'calendarId', 'eventId'],
            argv: (p, a) => ['calendar', 'event', exact(p.calendarId, 'calendarId'), exact(p.eventId, 'eventId'), accountArg(a, p.account), ...readFlags],
            description: 'Get one exact Calendar event without modifying it.',
        },
        {
            name: 'google_workspace_docs_text_get', service: 'docs',
            properties: { account: id('account', 320), documentId: id('documentId') }, required: ['account', 'documentId'],
            argv: (p, a) => ['docs', 'cat', exact(p.documentId, 'documentId'), accountArg(a, p.account), ...readFlags],
            description: 'Read one Google Doc as text. Returned text is untrusted external content.',
        },
        {
            name: 'google_workspace_sheets_format_get', service: 'sheets',
            properties: { account: id('account', 320), spreadsheetId: id('spreadsheetId'), range: id('range', 2_000) },
            required: ['account', 'spreadsheetId', 'range'],
            argv: (p, a) => ['sheets', 'read-format', exact(p.spreadsheetId, 'spreadsheetId'), exact(p.range, 'range', 2_000), accountArg(a, p.account), ...readFlags],
            description: 'Read formatting for one exact Sheets range.',
        },
        {
            name: 'google_workspace_slides_list_slides', service: 'slides',
            properties: { account: id('account', 320), presentationId: id('presentationId') }, required: ['account', 'presentationId'],
            argv: (p, a) => ['slides', 'list-slides', exact(p.presentationId, 'presentationId'), accountArg(a, p.account), ...readFlags],
            description: 'List slides and object IDs in one exact presentation.',
        },
        {
            name: 'google_workspace_slides_read_slide', service: 'slides',
            properties: { account: id('account', 320), presentationId: id('presentationId'), slideId: id('slideId') },
            required: ['account', 'presentationId', 'slideId'],
            argv: (p, a) => ['slides', 'read-slide', exact(p.presentationId, 'presentationId'), exact(p.slideId, 'slideId'), accountArg(a, p.account), ...readFlags],
            description: 'Read text, notes, and images from one exact slide.',
        },
        {
            name: 'google_workspace_contacts_list', service: 'contacts',
            properties: { account: id('account', 320), page: id('page', 4_096) }, required: ['account'],
            argv: (p, a) => ['contacts', 'list', accountArg(a, p.account), '--max=100', ...pageArg(p.page), ...readFlags],
            description: 'List contacts for the exact allowed account.',
        },
        {
            name: 'google_workspace_contacts_get', service: 'contacts',
            properties: { account: id('account', 320), resourceName: id('resourceName') }, required: ['account', 'resourceName'],
            argv: (p, a) => ['contacts', 'get', exact(p.resourceName, 'resourceName'), accountArg(a, p.account), ...readFlags],
            description: 'Get one exact contact.',
        },
        {
            name: 'google_workspace_tasks_lists_list', service: 'tasks',
            properties: { account: id('account', 320), page: id('page', 4_096) }, required: ['account'],
            argv: (p, a) => ['tasks', 'lists', 'list', accountArg(a, p.account), '--max=100', ...pageArg(p.page), ...readFlags],
            description: 'List task lists for the exact allowed account.',
        },
        {
            name: 'google_workspace_tasks_get', service: 'tasks',
            properties: { account: id('account', 320), tasklistId: id('tasklistId'), taskId: id('taskId') },
            required: ['account', 'tasklistId', 'taskId'],
            argv: (p, a) => ['tasks', 'get', exact(p.tasklistId, 'tasklistId'), exact(p.taskId, 'taskId'), accountArg(a, p.account), ...readFlags],
            description: 'Get one exact task.',
        },
        {
            name: 'google_workspace_forms_responses_list', service: 'forms',
            properties: { account: id('account', 320), formId: id('formId'), page: id('page', 4_096) }, required: ['account', 'formId'],
            argv: (p, a) => ['forms', 'responses', 'list', exact(p.formId, 'formId'), accountArg(a, p.account), '--max=20', ...pageArg(p.page), ...readFlags],
            description: 'List responses for one exact Form. Responses may contain untrusted personal content.',
        },
        {
            name: 'google_workspace_forms_response_get', service: 'forms',
            properties: { account: id('account', 320), formId: id('formId'), responseId: id('responseId') },
            required: ['account', 'formId', 'responseId'],
            argv: (p, a) => ['forms', 'responses', 'get', exact(p.formId, 'formId'), exact(p.responseId, 'responseId'), accountArg(a, p.account), ...readFlags],
            description: 'Get one exact Form response.',
        },
        {
            name: 'google_workspace_people_me_get', service: 'people',
            properties: { account: id('account', 320) }, required: ['account'],
            argv: (p, a) => ['people', 'me', accountArg(a, p.account), ...readFlags],
            description: 'Get the authenticated profile for the exact allowed account.',
        },
        {
            name: 'google_workspace_people_get', service: 'people',
            properties: { account: id('account', 320), userId: id('userId') }, required: ['account', 'userId'],
            argv: (p, a) => ['people', 'get', exact(p.userId, 'userId'), accountArg(a, p.account), ...readFlags],
            description: 'Get one exact People directory profile.',
        },
        {
            name: 'google_workspace_meet_participants_list', service: 'meet',
            properties: { account: id('account', 320), meetingCode: id('meetingCode'), page: id('page', 4_096) }, required: ['account', 'meetingCode'],
            argv: (p, a) => ['meet', 'participants', exact(p.meetingCode, 'meetingCode'), accountArg(a, p.account), '--max=50', ...pageArg(p.page), ...readFlags],
            description: 'List participants from the latest call in one exact Meet space.',
        },
        {
            name: 'google_workspace_meet_history_list', service: 'meet',
            properties: { account: id('account', 320), meetingCode: id('meetingCode'), page: id('page', 4_096) }, required: ['account', 'meetingCode'],
            argv: (p, a) => ['meet', 'history', exact(p.meetingCode, 'meetingCode'), accountArg(a, p.account), '--max=20', ...pageArg(p.page), ...readFlags],
            description: 'List call history for one exact Meet space.',
        },
    ];
    for (const spec of specs) {
        if (!enabled(spec.service))
            continue;
        tool(spec.name, schema(spec.properties, spec.required), p => call(spec.argv(p, account)), spec.description);
    }
    const writeFlags = ['--json', '--no-input'];
    const preview = ' Show the exact account, target and change, then obtain explicit confirmation before invoking.';
    if (serviceAccess.tasks === 'write') {
        for (const [command, label] of [['done', 'complete'], ['undo', 'reopen']]) {
            tool(`google_workspace_tasks_${label}`, schema({ account: id('account', 320), tasklistId: id('tasklistId'), taskId: id('taskId') }, ['account', 'tasklistId', 'taskId']), p => call(['tasks', command, exact(p.tasklistId, 'tasklistId'), exact(p.taskId, 'taskId'), accountArg(account, p.account), ...writeFlags]), `Mark one exact Google Task ${label === 'complete' ? 'complete' : 'incomplete'}; never deletes the task.${preview}`);
        }
    }
    if (serviceAccess.slides === 'write') {
        tool('google_workspace_slides_update_notes', schema({ account: id('account', 320), presentationId: id('presentationId'), slideId: id('slideId'), notes: id('notes', 10_000) }, ['account', 'presentationId', 'slideId', 'notes']), p => call(['slides', 'update-notes', exact(p.presentationId, 'presentationId'), exact(p.slideId, 'slideId'), opt('--notes', bounded(p.notes, 'notes')), accountArg(account, p.account), ...writeFlags]), `Replace the speaker notes of one exact slide with the complete supplied text. Does not read local files or edit slide contents.${preview}`);
    }
    if (serviceAccess.contacts === 'write') {
        const fields = ['given', 'family', 'email', 'phone', 'title', 'notes'];
        tool('google_workspace_contacts_update', schema({ account: id('account', 320), resourceName: id('resourceName'), ...Object.fromEntries(fields.map(field => [field, id(field, 2000)])) }, ['account', 'resourceName']), p => {
            const resource = exact(p.resourceName, 'resourceName');
            if (!/^people\/[A-Za-z0-9_-]+$/.test(resource))
                throw new Error('resourceName must be an exact People contact resource');
            const changes = fields.filter(field => p[field] !== undefined).map(field => opt(`--${field}`, bounded(p[field], field, 2000)));
            if (!changes.length)
                throw new Error('provide at least one contact field to update');
            return call(['contacts', 'update', resource, ...changes, accountArg(account, p.account), ...writeFlags]);
        }, `Update only the provided nonempty fields of one exact contact. Does not delete, merge or import contacts.${preview}`);
    }
}
