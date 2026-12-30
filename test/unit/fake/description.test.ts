import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { descriptionProblems } from '../../fake/domain/check.ts';
import { startFakeService, type FakeService } from '../../fake/service.ts';
import { TENANTS, USERS, type UserName } from '../../fake/users.ts';

describe('the fake descriptions', () => {
  let service: FakeService;
  before(async () => (service = await startFakeService()));
  after(() => service.close());

  it('agree with themselves for every user and tenant', () => {
    for (const user of Object.keys(USERS) as UserName[]) {
      for (const tenant of Object.values(TENANTS)) {
        assert.deepEqual(descriptionProblems(service.describe(user, tenant)), [], `${user} ${tenant}`);
      }
    }
  });

  it('list only what the caller may run and what that needs', () => {
    const reader = service.describe('reader');
    assert.deepEqual(reader.operations.map((o) => o.name), ['shelf', 'book', 'books', 'shelves']);
    assert.ok(!reader.types.some((t) => t.name === 'NewBook' || t.name === 'NotFound'));
    const book = reader.entities.find((e) => e.name === 'book');
    assert.deepEqual(book?.lifecycles[0]?.transitions, []);
    const member = reader.types.find((t) => t.name === 'Member');
    assert.deepEqual(member?.kind === 'object' && member.fields.map((f) => f.name), ['id']);
    const idle = service.describe('idle');
    assert.deepEqual([idle.operations, idle.types, idle.entities], [[], [], []]);
  });

  it('name a findById query where there is one', () => {
    const entities = service.describe('librarian').entities;
    assert.deepEqual(entities.map((e) => [e.name, e.findById?.operation ?? null]), [
      ['shelf', 'shelf'],
      ['book', 'book'],
      ['member', null],
    ]);
  });

  it('name the query that lists each entity, and where each record’s ID goes', () => {
    const { entities, operations } = service.describe('librarian');
    assert.deepEqual(entities.map((e) => [e.name, e.listRecords?.operation ?? null]), [
      ['shelf', 'findShelves'],
      ['book', 'books'],
      ['member', 'members'],
    ]);
    const idsOf = (name: string) =>
      operations.find((o) => o.name === name)?.recordIds.map((r) => `${r.entity} ${r.path.join('.')}${r.inList ? ' in list' : ''}`);
    assert.deepEqual(idsOf('mergeShelves'), ['shelf from', 'shelf to']);
    assert.deepEqual(idsOf('lendBook'), ['book input.id', 'member input.memberId']);
    assert.deepEqual(idsOf('updateBook'), ['book id', 'shelf changes.shelfId']);
    assert.deepEqual(idsOf('importBooks'), ['shelf books.shelfId in list']);
    assert.deepEqual(idsOf('books'), []);
    // A bare list, so nothing to page through.
    assert.equal(service.describe('reader').entities.find((e) => e.name === 'shelf')?.listRecords, null);
  });

  it('are caught when they do not agree', () => {
    const good = service.describe('librarian');
    const broken = {
      ...good,
      operations: good.operations.map((o) =>
        o.name === 'book' ? { ...o, document: 'query book($id: ID!) { book(id: $id) { nope } }' } : o,
      ),
    };
    assert.ok(descriptionProblems(broken).length > 0);
    assert.ok(descriptionProblems({ ...good, entities: [] }).length > 0);
  });

  it('stay consistent after changes', async () => {
    const changed = await startFakeService();
    changed.change({ operation: 'markLost', renameArgument: { from: 'id', to: 'bookId' } });
    changed.change({ operation: 'books', removeArgument: 'signed' });
    changed.change({ operation: 'returnBook', addArgument: { name: 'note', type: 'String', description: null, refersTo: null } });
    changed.change({ removeOperation: 'book' });
    const description = changed.describe('librarian');
    assert.equal(description.operations.find((o) => o.name === 'markLost')?.actsOn, null);
    assert.deepEqual(descriptionProblems(description), []);
    assert.equal(description.entities.find((e) => e.name === 'book')?.findById, null);
    await changed.close();
  });
});
