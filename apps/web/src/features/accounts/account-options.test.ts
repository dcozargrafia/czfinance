import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CARD_KINDS, PRODUCT_TYPES } from '@dqfinance/api/constants';
import { cardKindLabels, cardKinds, productTypeLabels, productTypes } from './account-options.ts';

test('every product type from the API has a label', () => {
  assert.deepEqual(Object.keys(productTypeLabels).sort(), [...PRODUCT_TYPES].sort());
});

test('every product type but pocket is offered on create', () => {
  assert.deepEqual(
    productTypes.map((item) => item.value),
    PRODUCT_TYPES.filter((type) => type !== 'pocket'),
  );
});

test('every card kind from the API is labelled and offered', () => {
  assert.deepEqual(Object.keys(cardKindLabels).sort(), [...CARD_KINDS].sort());
  assert.deepEqual(
    cardKinds.map((item) => item.value),
    [...CARD_KINDS],
  );
});
