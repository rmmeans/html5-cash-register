import { defaultState, type State } from './model.ts';

export const STORAGE_KEY = 'makers-market-register-v1';
/** This phone's identity. Kept outside State so restoring a backup never copies another phone's id. */
export const DEVICE_KEY = 'makers-market-register-device';

export function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function deviceId(storage: Storage = localStorage): string {
  let id = storage.getItem(DEVICE_KEY);
  if (!id) { id = 'ph' + uid(); storage.setItem(DEVICE_KEY, id); }
  return id;
}

type Raw = Record<string, any>;
const arr = (v: unknown): Raw[] => (Array.isArray(v) ? v : []);
const num = (v: unknown, fb = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);

/**
 * Turn any saved/received data (including partial or older saves) into a valid State.
 * `device` is used to label v1 records, which predate multi-phone support.
 */
export function normalize(raw: unknown, device = ''): State {
  const d = defaultState();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Raw;
  const dev = (x: Raw) => (typeof x.device === 'string' ? x.device : device);

  const stamped = <T>(v: any, fb: T): { value: T; updatedAt: number } =>
    v && typeof v === 'object' && 'value' in v ? { value: v.value, updatedAt: num(v.updatedAt) } : fb === undefined ? (v as never) : { value: (v ?? fb) as T, updatedAt: v == null ? 0 : 1 };

  return {
    version: 2,
    eventId: typeof r.eventId === 'string' ? r.eventId : d.eventId,
    eventStartedAt: num(r.eventStartedAt),
    eventName: stamped<string>(r.eventName, d.eventName.value),
    startingCash: stamped<number>(typeof r.startingCash === 'number' || r.startingCash?.value != null ? r.startingCash : null, 0),
    register: stamped<string>(r.register, ''),
    devices: r.devices && typeof r.devices === 'object' ? r.devices : {},
    kids: arr(r.kids).map((k) => ({ id: String(k.id), name: String(k.name ?? ''), updatedAt: num(k.updatedAt) })),
    items: arr(r.items).map((i) => ({
      id: String(i.id), name: String(i.name ?? ''), price: num(i.price), cost: num(i.cost),
      kidId: i.kidId ?? null, hidden: !!i.hidden, updatedAt: num(i.updatedAt),
    })),
    sales: arr(r.sales).map((s) => ({ ...s, device: dev(s) }) as State['sales'][number]),
    expenses: arr(r.expenses).map((e) => ({ ...e, device: dev(e), kidId: e.kidId ?? null, updatedAt: num(e.updatedAt) }) as State['expenses'][number]),
    payouts: arr(r.payouts).map((p) => ({ ...p, device: dev(p) }) as State['payouts'][number]),
    adjustments: arr(r.adjustments).map((a) => ({ ...a, device: dev(a) }) as State['adjustments'][number]),
    deleted: r.deleted && typeof r.deleted === 'object' ? r.deleted : {},
    count: r.count && typeof r.count === 'object'
      ? { bills: r.count.bills ?? {}, coins: num(r.count.coins) }
      : d.count,
  };
}

export function load(storage: Storage = localStorage): State {
  try {
    const s = storage.getItem(STORAGE_KEY);
    return s ? normalize(JSON.parse(s), deviceId(storage)) : defaultState();
  } catch {
    return defaultState();
  }
}

export function save(state: State, storage: Storage = localStorage): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
}
