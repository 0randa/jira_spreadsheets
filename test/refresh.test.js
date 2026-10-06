import { test } from 'node:test';
import assert from 'node:assert/strict';

import { refreshCells } from '../src/services/refresh.js';
import { refreshSheet } from '../src/resolvers/refresh.js';

const counts = { 'status = Done': 7, 'assignee = currentUser()': 3 };
const fakeRunQuery = async (jql) => {
    if (!(jql in counts)) throw new Error(`Error in the JQL Query: '${jql}'`);
    return counts[jql];
};

const projectReq = {
    payload: {},
    context: {
        accountId: 'abc123',
        extension: { project: { id: '10000', key: 'SPR' } },
    },
};

test('returns the count for every Jira-backed cell', async () => {
    const cells = [
        { ref: 'A1', jql: 'status = Done' },
        { ref: 'A2', jql: 'assignee = currentUser()' },
    ];

    assert.deepEqual(await refreshCells(cells, fakeRunQuery), {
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

    assert.deepEqual(results[0], { cell: 'A1', ok: true, count: 7 });
    assert.deepEqual(results[1], { cell: 'A2', ok: false, error: "Error in the JQL Query: 'bad jql'" });
    assert.deepEqual(results[2], { cell: 'A3', ok: true, count: 3 });
});

test('skips cells that are not Jira-backed', async () => {
    const cells = [
        { ref: 'A1', jql: 'status = Done' },
        { ref: 'B1', value: 'hello' },
        { ref: 'B2', value: 42 },
    ];
    const asked = [];
    const spyRunQuery = async (jql) => {
        asked.push(jql);
        return fakeRunQuery(jql);
    };

    const { results } = await refreshCells(cells, spyRunQuery);

    assert.deepEqual(asked, ['status = Done']);
    assert.deepEqual(results, [{ cell: 'A1', ok: true, count: 7 }]);
});

test('a sheet with no Jira-backed cells returns no results', async () => {
    let called = false;
    const { results } = await refreshCells([], async () => {
        called = true;
    });

    assert.deepEqual(results, []);
    assert.equal(called, false);
});

test('errors that are not Error objects still become a message', async () => {
    const cells = [{ ref: 'A1', jql: 'status = Done' }];
    const { results } = await refreshCells(cells, async () => {
        throw 'Jira is down';
    });

    assert.deepEqual(results, [{ cell: 'A1', ok: false, error: 'Jira is down' }]);
});

test('refreshSheet resolver returns the mock counts (A1 = 7, A2 = 3)', async () => {
    const { results } = await refreshSheet(projectReq);

    assert.deepEqual(results, [
        { cell: 'A1', ok: true, count: 7 },
        { cell: 'A2', ok: true, count: 3 },
    ]);
});

test('refreshSheet resolver throws when there is no project in context', async () => {
    await assert.rejects(() => refreshSheet({ payload: {}, context: {} }), /No Jira project in context/);
});
