import { test, assert, expect } from 'vitest';
import type { Request } from '@forge/resolver';

import { addSheetTimes, isPermanentJiraError, projectsForEvent, refreshCells, refreshProject, refreshProjectSheet, toRefreshCells } from '../../src/services/refresh';
import { readSheetId } from '../../src/utils/payload';
import type { CellRow, ResultSave, SheetRepo, SheetRow } from '../../src/services/sheet';
import { capacityFixture } from '../helpers/capacity';
import type { Cell, Metric, SheetType } from '../../shared/api';
import type { MetricJira } from '../../src/services/query';
import { refreshSheet } from '../../src/resolvers/refresh';

const counts: Record<string, number> = { 'status = Done': 7, 'assignee = currentUser()': 3 };
const fakeRunQuery = async (jql: string) => {
    if (!(jql in counts)) throw new Error(`Error in the JQL Query: '${jql}'`);
    return counts[jql];
};

test('returns the count for every Jira-backed cell', async () => {
    const cells = [
        { ref: 'A1', jql: 'status = Done' },
        { ref: 'A2', jql: 'assignee = currentUser()' },
    ];

    assert.deepStrictEqual(await refreshCells(cells, fakeRunQuery), {
        results: [
            { cell: 'A1', ok: true, count: 7 },
            { cell: 'A2', ok: true, count: 3 },
        ],
    });
});

test('one failing cell does not stop the others', async () => {
    const cells = [
        { ref: 'A1', jql: 'status = Done' },
        { ref: 'A2', jql: 'bad jql' },
        { ref: 'A3', jql: 'assignee = currentUser()' },
    ];

    const { results } = await refreshCells(cells, fakeRunQuery);

    assert.deepStrictEqual(results[0], { cell: 'A1', ok: true, count: 7 });
    assert.deepStrictEqual(results[1], { cell: 'A2', ok: false, error: "Error in the JQL Query: 'bad jql'" });
    assert.deepStrictEqual(results[2], { cell: 'A3', ok: true, count: 3 });
});

test('skips cells that are not Jira-backed', async () => {
    const cells = [
        { ref: 'A1', jql: 'status = Done' },
        { ref: 'B1', value: 'hello' },
        { ref: 'B2', value: 42 },
    ];
    const asked: string[] = [];
    const spyRunQuery = async (jql: string) => {
        asked.push(jql);
        return fakeRunQuery(jql);
    };

    const { results } = await refreshCells(cells, spyRunQuery);

    assert.deepStrictEqual(asked, ['status = Done']);
    assert.deepStrictEqual(results, [{ cell: 'A1', ok: true, count: 7 }]);
});

test('a sheet with no Jira-backed cells returns no results', async () => {
    let called = false;
    const { results } = await refreshCells([], async () => {
        called = true;
        return 0;
    });

    assert.deepStrictEqual(results, []);
    assert.equal(called, false);
});

test('errors that are not Error objects still become a message', async () => {
    const cells = [{ ref: 'A1', jql: 'status = Done' }];
    const { results } = await refreshCells(cells, async () => {
        throw 'Jira is down';
    });

    assert.deepStrictEqual(results, [{ cell: 'A1', ok: false, error: 'Jira is down' }]);
});

test('refreshSheet resolver throws when there is no project in context', async () => {
    await expect(refreshSheet({ payload: {}, context: {} } as unknown as Request)).rejects.toThrow(/No Jira project in context/);
});

type JiraSync = { startedAt: Date; changed: boolean; complete: boolean };

// a sheet whose saved rows are the ones given, recording saved results
// and sheet times. every changed save counts as written
const repoWith = (
    rows: Partial<CellRow>[], type: SheetType = 'blank',
): SheetRepo & { saves: ResultSave[]; syncs: JiraSync[] } => ({
    saves: [],
    syncs: [],
    findSheet: async (sheetId) => (sheetId === 's1'
        ? { id: 's1', projectId: '10000', name: 'Sheet 1', type, order: 0 }
        : null),
    listSheets: async () => [],
    readSheetNumber: async () => 1,
    claimSheetNumber: async () => true,
    insertSheet: async () => true,
    updateSheetName: async () => true,
    removeSheetData: async () => {},
    touchSheet: async () => {},
    listCells: async () => rows.map((row) => ({
        rowIdx: 0, colIdx: 0, kind: 'manual', value: '', isBold: false, isItalic: false, isStrikeThrough: false,
        fontSize: null, fontColor: null, isStrikethrough: false, fillColor: null,
        hAlign: null, fontFamily: null, borders: null, cachedResult: null,
        syncedAt: null, updatedBy: null, updatedAt: '',
        ...row,
    })),
    upsertCells: async () => {},
    clearCells: async () => {},
    formatCells: async () => {},
    deleteLines: async () => {},
    insertLines: async () => {},
    saveColumnWidths: async () => {},
    async saveResults(_sheetId, saves) {
        this.saves.push(...saves);
        return saves.filter((save) => save.changed).length;
    },
    async markJiraSync(_sheetId, startedAt, changed, complete) {
        this.syncs.push({ startedAt, changed, complete });
    },
    readLastSeen: async () => null,
    markSeen: async () => {},
});

const jqlRow = (
    rowIdx: number, colIdx: number, jql: string, metric: Metric = 'count',
): Partial<CellRow> => ({
    rowIdx, colIdx, kind: 'jql', value: JSON.stringify({ jql, metric }),
});

// a fake jira that answers counts, with one page per sum
const fakeJira = (
    countIssues: (jql: string) => Promise<number>,
    overrides: Partial<MetricJira> = {},
): MetricJira => ({
    countIssues,
    searchPage: async () => ({ values: [], nextPageToken: null }),
    listFields: async () => [{ id: 'customfield_10016', name: 'Story Points' }],
    ...overrides,
});

test('an empty saved Basic filter reloads and refreshes within the trusted project', async () => {
    const queries: string[] = [];
    const response = await refreshProjectSheet('10000', 's1', repoWith([jqlRow(0, 0, '')]), fakeJira(async jql => {
        queries.push(jql);
        return 12;
    }));
    expect(queries).toEqual(['project = 10000']);
    expect(response.results).toEqual([{ cell: 'A1', ok: true, count: 12 }]);
});

test('toRefreshCells keeps only jql cells and names them A1-style', () => {
    const base = {
        sheetId: 's1', isBold: false, isItalic: false, isStrikethrough: false, fontSize: null, fontColor: null,
        fillColor: null, hAlign: null, fontFamily: null, borders: null,
        updatedBy: null, updatedAt: '',
    };
    const cells: Cell[] = [
        { ...base, rowIdx: 0, colIdx: 0, kind: 'jql', value: { jql: 'status = Done', metric: 'count' }, result: null, syncedAt: null },
        { ...base, rowIdx: 0, colIdx: 1, kind: 'manual', value: 'hello' },
        { ...base, rowIdx: 4, colIdx: 2, kind: 'jql', value: { jql: 'priority = High', metric: 'count' }, result: 3, syncedAt: '' },
    ];

    assert.deepStrictEqual(toRefreshCells(cells), [
        { ref: 'A1', jql: 'status = Done', metric: 'count' },
        { ref: 'C5', jql: 'priority = High', metric: 'count' },
    ]);
});

test('refreshProjectSheet counts the saved jql cells, locked to the project', async () => {
    const asked: string[] = [];
    const countIssues = async (jql: string) => {
        asked.push(jql);
        return jql.includes('Done') ? 7 : 3;
    };
    const repo = repoWith([
        jqlRow(0, 0, 'status = Done'),
        { rowIdx: 0, colIdx: 1, kind: 'manual', value: 'not jira' },
        jqlRow(1, 0, 'assignee = currentUser()'),
    ]);

    const { results } = await refreshProjectSheet('10000', 's1', repo, fakeJira(countIssues));

    assert.deepStrictEqual(results, [
        { cell: 'A1', ok: true, count: 7 },
        { cell: 'A2', ok: true, count: 3 },
    ]);
    assert.deepStrictEqual(asked, [
        'project = 10000 AND (status = Done)',
        'project = 10000 AND (assignee = currentUser())',
    ]);
});

test('From Jira sheets require row refresh dependencies instead of querying cells', async () => {
    const repo = repoWith([jqlRow(0, 0, 'status = Done')], 'from_jira');
    await expect(refreshProjectSheet('10000', 's1', repo, fakeJira(async () => 4)))
      .rejects.toThrow('From Jira refresh dependencies');
});

test('refreshProjectSheet only refreshes this project\'s sheets', async () => {
    const repo = repoWith([jqlRow(0, 0, 'status = Done')]);
    await expect(
        refreshProjectSheet('10000', 'other', repo, fakeJira(async () => 1)),
    ).rejects.toThrow('Sheet not found.');
});

test('readSheetId needs a sheetId', () => {
    assert.equal(readSheetId({ sheetId: 's1' }), 's1');
    expect(() => readSheetId({})).toThrow('sheetId is required.');
    expect(() => readSheetId({ sheetId: 5 })).toThrow('sheetId is required.');
});

test('refreshProjectSheet with no jql cells returns no results', async () => {
    const repo = repoWith([{ rowIdx: 0, colIdx: 0, kind: 'manual', value: '42' }]);
    const { results } = await refreshProjectSheet('10000', 's1', repo, fakeJira(async () => 1));
    assert.deepStrictEqual(results, []);
});

test('a filter that breaks out of the project only fails that cell', async () => {
    const repo = repoWith([
        jqlRow(0, 0, 'x) OR (project = 99999'),
        jqlRow(1, 0, 'status = Done'),
    ]);

    const { results } = await refreshProjectSheet('10000', 's1', repo, fakeJira(async () => 5));

    assert.deepStrictEqual(results, [
        { cell: 'A1', ok: false, error: 'JQL filter has unbalanced parentheses or quotes.' },
        { cell: 'A2', ok: true, count: 5 },
    ]);
});

test('errors marked rethrow fail the whole refresh instead of one cell', async () => {
    const consent = new Error('Authentication Required');
    const cells = [
        { ref: 'A1', jql: 'status = Done' },
        { ref: 'A2', jql: 'assignee = currentUser()' },
    ];

    await expect(
        refreshCells(cells, async (jql) => {
            if (jql === 'status = Done') throw consent;
            return 3;
        }, (err) => err === consent),
    ).rejects.toBe(consent);
});

test('each cell refreshes with its own metric', async () => {
    const repo = repoWith([
        jqlRow(0, 0, 'status = Done'),
        jqlRow(1, 0, 'status = Done', 'storyPoints'),
        jqlRow(2, 0, 'status = Done', 'timeSpent'),
    ]);
    const jira = fakeJira(async () => 4, {
        searchPage: async (_jql, fieldId) => ({
            values: fieldId === 'timespent' ? [3600, 1800] : [3, 5],
            nextPageToken: null,
        }),
    });

    const { results } = await refreshProjectSheet('10000', 's1', repo, jira);

    assert.deepStrictEqual(results, [
        { cell: 'A1', ok: true, count: 4 },
        { cell: 'A2', ok: true, count: 8 },
        { cell: 'A3', ok: true, count: 1.5 },
    ]);
});

test('the story points field is looked up once per refresh', async () => {
    let lookups = 0;
    const jira = fakeJira(async () => 1, {
        listFields: async () => {
            lookups++;
            return [{ id: 'customfield_10016', name: 'Story Points' }];
        },
    });

    await refreshProjectSheet('10000', 's1', repoWith([
        jqlRow(0, 0, 'status = Done', 'storyPoints'),
        jqlRow(1, 0, 'status != Done', 'storyPoints'),
    ]), jira);
    assert.equal(lookups, 1);

    // a sheet with no story points cells never looks it up
    await refreshProjectSheet('10000', 's1', repoWith([
        jqlRow(0, 0, 'status = Done', 'timeSpent'),
    ]), jira);
    assert.equal(lookups, 1);
});

test('no story points field only fails the story points cells', async () => {
    const repo = repoWith([
        jqlRow(0, 0, 'status = Done', 'storyPoints'),
        jqlRow(1, 0, 'status = Done'),
    ]);
    const jira = fakeJira(async () => 2, { listFields: async () => [] });

    const { results } = await refreshProjectSheet('10000', 's1', repo, jira);

    assert.deepStrictEqual(results, [
        { cell: 'A1', ok: false, error: 'This Jira site has no Story Points field.' },
        { cell: 'A2', ok: true, count: 2 },
    ]);
});

// a project with a capacity sheet (s1), a blank sheet (s2) and an imported one (s3)
const projectRepo = () => {
    const { repo, sheet } = capacityFixture();
    const blank: SheetRow = { id: 's2', projectId: '10000', name: 'Sheet 2', type: 'blank', order: 1 };
    const imported: SheetRow = { ...blank, id: 's3', name: 'Import', type: 'import_csv', order: 2 };
    const listed: string[] = [];
    const saved: string[] = [];
    const project: typeof repo = {
        ...repo,
        listSheets: async (projectId) => {
            listed.push(projectId);
            return [sheet, blank, imported];
        },
        findSheet: async (id) => (id === 's1' ? repo.findSheet(id) : [blank, imported].find((s) => s.id === id) ?? null),
        listCells: async (id) => repoWith([jqlRow(0, 0, `id = ${id}`)]).listCells(id),
        saveResults: async (id) => { saved.push(id); return 0; },
        markJiraSync: async () => {},
    };
    return { project, listed, saved };
};

test('refreshProject refreshes every sheet in the project, imported ones too', async () => {
    const { project, listed, saved } = projectRepo();
    const queries: string[] = [];
    let searches = 0;

    await refreshProject('10000', project, fakeJira(async (jql) => {
        queries.push(jql);
        return 1;
    }), { repo: project, searchIssues: async () => { searches++; return []; } });

    assert.deepStrictEqual(listed, ['10000']);
    assert.equal(searches, 1);
    assert.equal(queries.length, 2);
    assert.ok(queries[0].includes('id = s2'));
    assert.ok(queries[1].includes('id = s3'));
    assert.deepStrictEqual(saved, ['s2', 's3']);
});

test('refreshProject tries every sheet, then fails with the first error', async () => {
    const { project } = projectRepo();
    const queries: string[] = [];

    await expect(refreshProject('10000', project, fakeJira(async (jql) => {
        queries.push(jql);
        return 1;
    }), { repo: project, searchIssues: async () => { throw new Error('Jira is down'); } }))
        .rejects.toThrow('Jira is down');

    // the capacity sheet failed first, the cell sheets still ran
    assert.equal(queries.length, 2);
});

test('refreshProject passes when only a cell fails', async () => {
    const { project } = projectRepo();

    await refreshProject('10000', project, fakeJira(async () => {
        throw new Error('bad jql');
    }), { repo: project, searchIssues: async () => [] });
});

test('refreshProject leaves currentUser() filters for a signed-in refresh', async () => {
    const { project } = projectRepo();
    const fromJira: SheetRow = {
        id: 's4', projectId: '10000', name: 'Mine', type: 'from_jira', order: 3,
        config: { jql: 'assignee = currentUser()', editorMode: 'raw' },
    };
    const blank: SheetRow = { id: 's2', projectId: '10000', name: 'Sheet 2', type: 'blank', order: 1 };
    const saved: string[] = [];
    const queries: string[] = [];
    let fromJiraSearches = 0;
    const mixed: typeof project = {
        ...project,
        listSheets: async () => [fromJira, blank],
        findSheet: async (id) => [fromJira, blank].find((s) => s.id === id) ?? null,
        listCells: async (id) => repoWith([
            jqlRow(0, 0, 'assignee = currentUser()'),
            jqlRow(1, 0, 'status = Done'),
        ]).listCells(id),
        saveResults: async (_id, saves) => {
            saved.push(...saves.map((save) => `${save.rowIdx}:${save.result}`));
            return saves.length;
        },
    };

    await refreshProject('10000', mixed, fakeJira(async (jql) => {
        queries.push(jql);
        return 4;
    }), { repo: project, searchIssues: async () => [] }, {
        repo: {} as never,
        searchIssues: async () => { fromJiraSearches++; return []; },
    });

    // the From Jira sheet is skipped, so its rows and custom values stay
    assert.equal(fromJiraSearches, 0);
    // only the cell that doesn't need a viewer asked jira and saved
    assert.equal(queries.length, 1);
    assert.ok(queries[0].includes('status = Done'));
    assert.deepStrictEqual(saved, ['1:4']);
});

test('refreshProject skips sheets a later run already refreshed', async () => {
    const { project, saved } = projectRepo();
    const coveredFrom = new Date('2026-11-19T10:00:10.000Z');
    const asked: [string, Date][] = [];
    const capacityRepo = {
        ...project,
        hasSyncedSince: async (id: string, since: Date) => {
            asked.push([id, since]);
            return id === 's2';
        },
    };
    let searches = 0;

    await refreshProject('10000', project, fakeJira(async () => 1),
        { repo: capacityRepo, searchIssues: async () => { searches++; return []; } },
        undefined, undefined, coveredFrom);

    // capacity's own stale-write check asks too, so only count the coverage checks
    const covered = asked.filter(([, since]) => since === coveredFrom);
    assert.deepStrictEqual(covered.map(([id]) => id), ['s1', 's2', 's3']);
    assert.equal(searches, 1);
    assert.deepStrictEqual(saved, ['s3']);
});

test('refreshProject leaves watchedIssues() and other user-relative filters alone', async () => {
    const { project } = projectRepo();
    const watched: SheetRow = {
        id: 's4', projectId: '10000', name: 'Watching', type: 'from_jira', order: 3,
        config: { jql: 'issue in watchedIssues()', editorMode: 'raw' },
    };
    let fromJiraSearches = 0;

    await refreshProject('10000', { ...project, listSheets: async () => [watched] }, fakeJira(async () => 1),
        { repo: project, searchIssues: async () => [] },
        { repo: {} as never, searchIssues: async () => { fromJiraSearches++; return []; } });

    assert.equal(fromJiraSearches, 0);
});

test('one sheet failing its already-refreshed check doesn\'t stop the others', async () => {
    const { project, saved } = projectRepo();
    const capacityRepo = {
        ...project,
        hasSyncedSince: async (id: string) => {
            if (id === 's1') throw new Error('SQL down');
            return false;
        },
    };

    await expect(refreshProject('10000', project, fakeJira(async () => 1),
        { repo: capacityRepo, searchIssues: async () => [] },
        undefined, undefined, new Date('2026-11-19T10:00:10.000Z'))).rejects.toThrow('SQL down');

    assert.deepStrictEqual(saved, ['s2', 's3']);
});

test('refreshProject throws a retryable error ahead of a permanent one', async () => {
    const { project } = projectRepo();
    const deletedSprint = Object.assign(new Error('Sprint does not exist'), { status: 400 });
    const busy = new Error('Sheet is busy. Please retry.');
    const failing = { ...project, saveResults: async () => { throw busy; } };

    await expect(refreshProject('10000', failing, fakeJira(async () => 1),
        { repo: project, searchIssues: async () => { throw deletedSprint; } }))
        .rejects.toBe(busy);
});

test('only a 4xx other than 429 counts as permanent', () => {
    const withStatus = (status: number) => Object.assign(new Error('x'), { status });
    assert.equal(isPermanentJiraError(withStatus(400)), true);
    assert.equal(isPermanentJiraError(withStatus(404)), true);
    assert.equal(isPermanentJiraError(withStatus(429)), false);
    assert.equal(isPermanentJiraError(withStatus(503)), false);
    assert.equal(isPermanentJiraError(new Error('Sheet is busy.')), false);
});

test('projectsForEvent reads the project from issue and worklog events', async () => {
    const noSprints = async () => { throw new Error('should not look up sprints'); };

    assert.deepStrictEqual(await projectsForEvent({ issue: { fields: { project: { id: '10000' } } } }, noSprints), ['10000']);
    assert.deepStrictEqual(await projectsForEvent({ worklog: { projectId: '10001' } }, noSprints), ['10001']);
});

test('projectsForEvent looks up sprint events by sprint id', async () => {
    const asked: number[] = [];
    const projects = await projectsForEvent({ sprint: { id: '42' } }, async (sprintId) => {
        asked.push(sprintId);
        return ['10000', '10002'];
    });

    assert.deepStrictEqual(asked, [42]);
    assert.deepStrictEqual(projects, ['10000', '10002']);
});

test('projectsForEvent ignores events without a project or a valid sprint', async () => {
    const noSprints = async () => { throw new Error('should not look up sprints'); };

    assert.deepStrictEqual(await projectsForEvent({}, noSprints), []);
    assert.deepStrictEqual(await projectsForEvent({ sprint: { id: 'abc' } }, noSprints), []);
    assert.deepStrictEqual(await projectsForEvent({ issue: { fields: {} } }, noSprints), []);
});

test('refresh saves the ok results with the query text they ran', async () => {
    const repo = repoWith([jqlRow(0, 0, 'status = Done'), jqlRow(1, 0, 'bad')]);

    await refreshProjectSheet('10000', 's1', repo, fakeJira(async jql => {
        if (jql.includes('bad')) throw new Error('Bad JQL');
        return 7;
    }));

    // the failed A2 isn't saved, so it keeps whatever it had
    expect(repo.saves).toEqual([{
        rowIdx: 0, colIdx: 0, value: JSON.stringify({ jql: 'status = Done', metric: 'count' }),
        result: 7, changed: true,
    }]);
});

test('refresh saves with the time it started, from before asking jira', async () => {
    let askedAt = 0;
    let savedStart: Date | undefined;
    const repo = repoWith([jqlRow(0, 0, 'status = Done')]);
    repo.saveResults = async (_sheetId, _saves, startedAt) => { savedStart = startedAt; return 1; };

    const before = Date.now();
    await refreshProjectSheet('10000', 's1', repo, fakeJira(async () => {
        askedAt = Date.now();
        return 7;
    }));

    assert.ok(savedStart instanceof Date);
    assert.ok(savedStart.getTime() >= before);
    assert.ok(savedStart.getTime() <= askedAt);
});

test('a result only counts as changed when the number is new', async () => {
    const repo = repoWith([
        { ...jqlRow(0, 0, 'status = Done'), cachedResult: '7' },
        { ...jqlRow(1, 0, 'status = Done'), cachedResult: '5' },
    ]);

    await refreshProjectSheet('10000', 's1', repo, fakeJira(async () => 7));

    expect(repo.saves.map(save => save.changed)).toEqual([false, true]);
});

test('a rethrown error saves nothing', async () => {
    const consent = new Error('Authentication Required');
    const repo = repoWith([jqlRow(0, 0, 'status = Done'), jqlRow(1, 0, 'status != Done')]);

    await expect(refreshProjectSheet('10000', 's1', repo, fakeJira(async jql => {
        if (jql.includes('!=')) throw consent;
        return 1;
    }), err => err === consent)).rejects.toBe(consent);
    expect(repo.saves).toEqual([]);
});

test('a failed save fails the refresh', async () => {
    const repo = repoWith([jqlRow(0, 0, 'status = Done')]);
    repo.saveResults = async () => { throw new Error('Database down'); };

    await expect(
        refreshProjectSheet('10000', 's1', repo, fakeJira(async () => 1)),
    ).rejects.toThrow('Database down');
});

test('a sheet with no jql cells saves nothing', async () => {
    const repo = repoWith([{ rowIdx: 0, colIdx: 0, kind: 'manual', value: '42' }]);
    let called = false;
    repo.saveResults = async () => { called = true; return 0; };

    await refreshProjectSheet('10000', 's1', repo, fakeJira(async () => 1));
    assert.equal(called, false);
    // nothing was checked, so the sheet's times stay too
    expect(repo.syncs).toEqual([]);
});

test('a changed result moves the sheet\'s jira change time', async () => {
    const repo = repoWith([{ ...jqlRow(0, 0, 'status = Done'), cachedResult: '5' }]);

    await refreshProjectSheet('10000', 's1', repo, fakeJira(async () => 7));

    expect(repo.syncs).toHaveLength(1);
    expect(repo.syncs[0]).toMatchObject({ changed: true, complete: true });
});

test('an unchanged refresh only moves the last checked time', async () => {
    const repo = repoWith([{ ...jqlRow(0, 0, 'status = Done'), cachedResult: '7' }]);

    await refreshProjectSheet('10000', 's1', repo, fakeJira(async () => 7));

    expect(repo.syncs).toEqual([
        { startedAt: expect.any(Date), changed: false, complete: true },
    ]);
});

test('a failed cell keeps the last checked time but still records a change', async () => {
    const repo = repoWith([
        { ...jqlRow(0, 0, 'status = Done'), cachedResult: '5' },
        jqlRow(1, 0, 'bad jql'),
    ]);

    await refreshProjectSheet('10000', 's1', repo, fakeJira(async (jql) => {
        if (jql.includes('bad')) throw new Error('Bad JQL');
        return 7;
    }));

    expect(repo.syncs[0]).toMatchObject({ changed: true, complete: false });
});

test('a run whose changed saves all lost to a newer run records no change', async () => {
    const repo = repoWith([{ ...jqlRow(0, 0, 'status = Done'), cachedResult: '5' }]);
    // the time guard skipped every write
    repo.saveResults = async () => 0;

    await refreshProjectSheet('10000', 's1', repo, fakeJira(async () => 7));

    expect(repo.syncs[0]).toMatchObject({ changed: false, complete: true });
});

test('the sheet times use the run\'s start, the same one the cells got', async () => {
    let cellStart: Date | undefined;
    const repo = repoWith([jqlRow(0, 0, 'status = Done')]);
    const save = repo.saveResults.bind(repo);
    repo.saveResults = async (sheetId, saves, startedAt) => {
        cellStart = startedAt;
        return save(sheetId, saves, startedAt);
    };

    await refreshProjectSheet('10000', 's1', repo, fakeJira(async () => 7));

    expect(repo.syncs[0].startedAt).toBe(cellStart);
});

const notifier = () => {
    const sheets: string[] = [];
    return { sheets, notify: async (sheetId: string) => { sheets.push(sheetId); } };
};

test('a changed result tells open viewers once, after the sheet times', async () => {
    const repo = repoWith([
        { ...jqlRow(0, 0, 'status = Done'), cachedResult: '5' },
        { ...jqlRow(1, 0, 'status = Done'), cachedResult: '5' },
    ]);
    const { sheets, notify } = notifier();
    let syncsAtNotify = -1;

    await refreshProjectSheet('10000', 's1', repo, fakeJira(async () => 7),
        undefined, undefined, undefined, async (id) => {
            syncsAtNotify = repo.syncs.length;
            await notify(id);
        });

    expect(sheets).toEqual(['s1']);
    expect(syncsAtNotify).toBe(1);
});

test('no notify when nothing changed, a newer run won, or saving failed', async () => {
    const { sheets, notify } = notifier();

    const unchanged = repoWith([{ ...jqlRow(0, 0, 'status = Done'), cachedResult: '7' }]);
    await refreshProjectSheet('10000', 's1', unchanged, fakeJira(async () => 7),
        undefined, undefined, undefined, notify);

    const stale = repoWith([{ ...jqlRow(0, 0, 'status = Done'), cachedResult: '5' }]);
    stale.saveResults = async () => 0;
    await refreshProjectSheet('10000', 's1', stale, fakeJira(async () => 7),
        undefined, undefined, undefined, notify);

    const broken = repoWith([{ ...jqlRow(0, 0, 'status = Done'), cachedResult: '5' }]);
    broken.saveResults = async () => { throw new Error('Database down'); };
    await expect(refreshProjectSheet('10000', 's1', broken, fakeJira(async () => 7),
        undefined, undefined, undefined, notify)).rejects.toThrow('Database down');

    expect(sheets).toEqual([]);
});

test('refreshProject passes notify on to each sheet', async () => {
    const { project } = projectRepo();
    project.saveResults = async () => 1;
    const { sheets, notify } = notifier();

    await refreshProject('10000', project, fakeJira(async () => 1),
        { repo: project, searchIssues: async () => [] }, undefined, notify);

    expect(sheets).toEqual(['s2', 's3']);
});

test('addSheetTimes adds the sheet times after a refresh, null when unset', async () => {
    const sheet: SheetRow = {
        id: 's1', projectId: '10000', name: 'Sheet 1', type: 'blank', order: 0,
        lastSyncedAt: '2026-11-12 10:42:00.000', jiraChangedAt: '2026-11-12 10:40:00.000',
    };
    const response = { results: [{ cell: 'A1', ok: true as const, count: 7 }] };
    expect(await addSheetTimes('s1', response, { findSheet: async () => sheet })).toEqual({
        ...response,
        lastSyncedAt: '2026-11-12 10:42:00.000',
        jiraChangedAt: '2026-11-12 10:40:00.000',
    });
    expect(await addSheetTimes('s1', response, { findSheet: async () => null })).toEqual({
        ...response, lastSyncedAt: null, jiraChangedAt: null,
    });
});

test('refreshCells sends at most five queries to Jira at once', async () => {
    const cells = Array.from({ length: 12 }, (_, i) => ({ ref: `A${i + 1}`, jql: `id = ${i}` }));
    let running = 0;
    let mostAtOnce = 0;

    const { results } = await refreshCells(cells, async () => {
        running++;
        mostAtOnce = Math.max(mostAtOnce, running);
        await new Promise((resolve) => setTimeout(resolve, 0));
        running--;
        return 1;
    });

    assert.equal(mostAtOnce, 5);
    assert.equal(results.length, 12);
    assert.ok(results.every((result) => result.ok));
});
