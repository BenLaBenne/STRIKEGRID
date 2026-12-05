// STRIKEGRID - tests/integration/test_shop_purchase.mjs
// Atomic purchase (spec 11.3): no double debit, already-owned rejection,
// insufficient funds rejection, replay safety.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootServer, api } from '../helpers/bootServer.mjs';

test('shop: atomic purchase + double-purchase protection', async () => {
  const srv = await bootServer();
  try {
    // create a player and give exact credits
    const reg = await api(srv.base, 'POST', '/auth/register', { username: 'ShopTest1', password: 'password123' });
    const token = reg.data.token;
    const ownerLogin = await api(srv.base, 'POST', '/auth/login', { username: 'TB_Games', password: 'TestOwner!2026' });
    await api(srv.base, 'POST', `/admin/players/${reg.data.user.id}/gift`, { credits: 800 }, ownerLogin.data.token);

    const shop = await api(srv.base, 'GET', '/shop', undefined, token);
    assert.equal(shop.ok, true);
    const item = shop.data.items.find((i) => !i.owned);
    assert.ok(item, 'shop should have items');
    const creditsBefore = shop.data.credits;

    // 1st purchase: success
    const buy1 = await api(srv.base, 'POST', '/shop/purchase', { itemCode: item.code }, token);
    assert.equal(buy1.ok, true, JSON.stringify(buy1));
    assert.equal(buy1.data.credits, creditsBefore - item.price);

    // 2nd purchase of the same item: rejected (already owned)
    const buy2 = await api(srv.base, 'POST', '/shop/purchase', { itemCode: item.code }, token);
    assert.equal(buy2.ok, false);
    assert.equal(buy2.error, 'item already owned');

    // credits unchanged after rejection
    const shop2 = await api(srv.base, 'GET', '/shop', undefined, token);
    assert.equal(shop2.data.credits, creditsBefore - item.price);

    // history recorded
    const hist = await api(srv.base, 'GET', '/shop/history', undefined, token);
    assert.equal(hist.ok, true);
    assert.ok(hist.data.history.length >= 1);

    // 3rd: unknown item
    const buy3 = await api(srv.base, 'POST', '/shop/purchase', { itemCode: 'nope_nope' }, token);
    assert.equal(buy3.ok, false);
  } finally { await srv.stop(); }
});

test('shop: insufficient credits rejected without partial effects', async () => {
  const srv = await bootServer();
  try {
    const reg = await api(srv.base, 'POST', '/auth/register', { username: 'ShopTest2', password: 'password123' });
    const token = reg.data.token;
    const ownerLogin = await api(srv.base, 'POST', '/auth/login', { username: 'TB_Games', password: 'TestOwner!2026' });
    await api(srv.base, 'POST', `/admin/players/${reg.data.user.id}/gift`, { credits: 50 }, ownerLogin.data.token);

    const shop = await api(srv.base, 'GET', '/shop', undefined, token);
    const expensive = shop.data.items.find((i) => i.price > 50 && !i.owned);
    assert.ok(expensive);
    const buy = await api(srv.base, 'POST', '/shop/purchase', { itemCode: expensive.code }, token);
    assert.equal(buy.ok, false);
    assert.equal(buy.error, 'insufficient credits');

    // no partial inventory row, credits intact
    const shop2 = await api(srv.base, 'GET', '/shop', undefined, token);
    const sameItem = shop2.data.items.find((i) => i.code === expensive.code);
    assert.equal(sameItem.owned, false);
    assert.equal(shop2.data.credits, 550);   // 500 start + 50 gift, untouched
  } finally { await srv.stop(); }
});
