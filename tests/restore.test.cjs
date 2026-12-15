const { test } = require('node:test');
const assert = require('node:assert/strict');
const { documentId, needsConfirmation } = require('../out/src/restorePolicy.js');
const file = name => documentId({ scheme: 'file', toString: () => 'file:///' + name });
const a = file('one.txt');
const b = file('two.txt');

test('same document can restore without interruption', () => {
    assert.match(a, /^[a-f0-9]{64}$/);
    assert.equal(needsConfirmation(file('one.txt'), [a, a]), false);
});
test('one foreign placeholder prompts for the entire edit', () => {
    assert.equal(needsConfirmation(a, [a, b]), true);
});
test('legacy and clipboard entries require confirmation', () => {
    assert.equal(needsConfirmation(a, [undefined]), true);
});
test('reused untitled names cannot establish identity', () => {
    const id = documentId({ scheme: 'untitled' });
    assert.equal(needsConfirmation(id, [id]), true);
});
