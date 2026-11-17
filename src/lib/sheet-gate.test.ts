import { createSheetGate, sheetId } from './sheet-gate';

describe('sheet gate', () => {
  it('holds while a sheet closes, and frees once it is gone', () => {
    const gate = createSheetGate();
    expect(gate.busy()).toBe(false);
    gate.closing(1);
    expect(gate.busy()).toBe(true);
    gate.closed(1);
    expect(gate.busy()).toBe(false);
  });

  it('waits for every closing sheet, not only the first', () => {
    const gate = createSheetGate();
    gate.closing(1);
    gate.closing(2);
    gate.closed(1);
    expect(gate.busy()).toBe(true);
    gate.closed(2);
    expect(gate.busy()).toBe(false);
  });

  it('is idempotent, so a sheet closed twice (dismissed, then unmounted) never frees another', () => {
    const gate = createSheetGate();
    gate.closing(1);
    gate.closing(1);
    gate.closing(2);
    gate.closed(1);
    gate.closed(1);
    expect(gate.busy()).toBe(true);
    gate.closed(2);
    expect(gate.busy()).toBe(false);
  });

  it('tells subscribers only on a change, and stops after unsubscribe', () => {
    const gate = createSheetGate();
    const heard = jest.fn();
    const stop = gate.subscribe(heard);
    gate.closing(1);
    gate.closing(1);
    gate.closed(3);
    gate.closed(1);
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    gate.closing(1);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('gives each sheet its own id', () => {
    expect(sheetId()).not.toBe(sheetId());
  });
});
