// Bitcoin donations have no wallet connection to find them by, so this browser remembers the ones it started.
const KEY = "c4c.btcOrders";
export interface SavedBtcOrder { id: string; charity_id: string; charity_name: string; btc: number; created_at: string }

export function savedBtcOrders(): SavedBtcOrder[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
export function saveBtcOrder(o: SavedBtcOrder) {
  try {
    localStorage.setItem(KEY, JSON.stringify([o, ...savedBtcOrders().filter((x) => x.id !== o.id)].slice(0, 20)));
  } catch { /* storage off: the link and the lookup still work */ }
}
export function forgetBtcOrder(id: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify(savedBtcOrders().filter((x) => x.id !== id)));
  } catch { /* ignore */ }
}
export const btcOrderLink = (id: string) => `${window.location.origin}/donate?btc=${encodeURIComponent(id)}`;
