/** Newest packets kept on the Live packets screen. More than this only slows the page down. */
export const MAX_PACKETS = 200;

export interface PacketRow {
  /** Counts up for every packet kept: a stable key for the list. */
  id: number;
  /** Browser time the packet arrived, epoch ms. */
  at: number;
  imei: string;
  /** Every field Boson sent for this packet. */
  fields: Record<string, unknown>;
}

/**
 * The last `cap` packets, newest first. Adding past the cap drops the oldest, so a screen left open for a day
 * holds the same few hundred rows as one opened a minute ago. Plain class (no Angular) so it is unit-tested.
 */
export class PacketBuffer {
  private rows: PacketRow[] = [];
  private seq = 0;

  constructor(private readonly cap = MAX_PACKETS) {}

  /** `batch` is oldest first (the order packets arrived in); each item carries its own arrival time. Returns how many were added. */
  add(batch: readonly { imei: string; fields: Record<string, unknown>; at: number }[]): number {
    if (batch.length === 0) return 0;
    const fresh = batch.slice(-this.cap);
    const rows: PacketRow[] = [];
    for (let i = fresh.length - 1; i >= 0; i--) rows.push({ id: ++this.seq, at: fresh[i].at, imei: fresh[i].imei, fields: fresh[i].fields });
    this.rows = rows.concat(this.rows).slice(0, this.cap);
    return fresh.length;
  }

  /** The kept packets, newest first. A new array every call, so a signal holding it sees the change. */
  snapshot(): PacketRow[] {
    return this.rows.slice();
  }

  clear(): void {
    this.rows = [];
  }

  get size(): number {
    return this.rows.length;
  }
}
