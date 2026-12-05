// STRIKEGRID - client/js/inventory/InventoryClient.js
// Inventory data helpers for the client (server is the source of truth).

export async function loadInventory(net) {
  const r = await net.api('GET', '/inventory');
  return r.ok ? r.data : { items: [], equipped: {} };
}

export async function equipItem(net, itemCode) {
  return net.api('POST', '/inventory/equip', { itemCode });
}
