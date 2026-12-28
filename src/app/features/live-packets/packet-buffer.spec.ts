import { MAX_PACKETS, PacketBuffer } from './packet-buffer';

const pk = (imei: string, n = 0) => ({ imei, fields: { imei, n } });

describe('PacketBuffer', () => {
  it('keeps the newest packet first, whatever order a batch arrives in', () => {
    const b = new PacketBuffer(10);
    b.add([pk('a', 1), pk('b', 2)], 1000);
    b.add([pk('c', 3)], 2000);
    expect(b.snapshot().map(r => r.imei)).toEqual(['c', 'b', 'a']);
  });

  it('never holds more than its cap: the oldest drop off', () => {
    const b = new PacketBuffer(3);
    for (let i = 0; i < 10; i++) b.add([pk('v', i)], i);
    const rows = b.snapshot();
    expect(rows.length).toBe(3);
    expect(rows.map(r => r.fields['n'])).toEqual([9, 8, 7]);
  });

  it('a batch bigger than the cap keeps only its newest packets', () => {
    const b = new PacketBuffer(3);
    const added = b.add([pk('v', 1), pk('v', 2), pk('v', 3), pk('v', 4), pk('v', 5)], 1);
    expect(added).toBe(3);
    expect(b.snapshot().map(r => r.fields['n'])).toEqual([5, 4, 3]);
  });

  it('gives every kept packet its own id, and ids are never reused after a clear', () => {
    const b = new PacketBuffer(5);
    b.add([pk('a'), pk('b')], 1);
    const first = b.snapshot().map(r => r.id);
    b.clear();
    expect(b.size).toBe(0);
    b.add([pk('c')], 2);
    expect(new Set([...first, ...b.snapshot().map(r => r.id)]).size).toBe(3);
  });

  it('an empty batch changes nothing', () => {
    const b = new PacketBuffer(5);
    expect(b.add([], 1)).toBe(0);
    expect(b.size).toBe(0);
  });

  it('a screen left open all day holds the same number of rows as a fresh one', () => {
    const b = new PacketBuffer();
    for (let i = 0; i < 50_000; i++) b.add([pk('v', i)], i);
    expect(b.size).toBe(MAX_PACKETS);
  });
});
