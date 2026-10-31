import { test, assert, expect } from 'vitest';
import type { Request } from '@forge/resolver';

import { refreshCells, refreshProjectSheet, toRefreshCells } from '../../src/services/refresh';
import { readSheetId } from '../../src/utils/payload';
import type { CellRow, ResultSave, SheetRepo } from '../../src/services/sheet';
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

// a sheet whose saved rows are the ones given, recording saved results
const repoWith = (
    rows: Partial<CellRow>[], type: SheetType = 'blank',
): SheetRepo & { saves: ResultSave[] } => ({
    saves: [],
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
        rowIdx: 0, colIdx: 0, kind: 'manual', value: '', isBold: false, isItalic: false,
        fontSize: null, fontColor: null, isStrikethrough: false, fillColor: null,
        hAlign: null, fontFamily: null, borders: null, cachedResult: null,
        syncedAt: null, updatedBy: null, updatedAt: '',
        ...row,
    })),
    upsertCells: async () => {},
    clearCells: async () => {},
    formatCells: async () => {},
    deleteColumns: async () => {},
    async saveResults(_sheetId, saves) { this.saves.push(...saves); },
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
        sheetId: 's1', isBold: false, isItalic: false, fontSize: null, fontColor: null,
        isStrikethrough: false, fillColor: null, hAlign: null, fontFamily: null, borders: null,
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

test('From Jira sheets refresh their saved jql cells', async () => {
    const repo = repoWith([jqlRow(0, 0, 'status = Done')], 'from_jira');
    const { results } = await refreshProjectSheet('10000', 's1', repo, fakeJira(async () => 4));
    assert.deepStrictEqual(results, [{ cell: 'A1', ok: true, count: 4 }]);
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
    repo.saveResults = async () => { called = true; };

    await refreshProjectSheet('10000', 's1', repo, fakeJira(async () => 1));
    assert.equal(called, false);
});
