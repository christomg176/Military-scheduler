import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../db/schema';
import { addDaysIso, startOfWeekIso, todayIso } from '../../lib/dates';
import { clearUndo, undo } from '../../state/undo';
import { makeAssignment, makeDuty, makeSoldier } from '../../test/factories';
import { renderApp, resetAppDb } from '../../test/render';

const monday = startOfWeekIso(addDaysIso(todayIso(), 14));
const tuesday = addDaysIso(monday, 1);
const week = `/schedule?view=week&date=${monday}`;

beforeEach(async () => {
  await resetAppDb();
  clearUndo();
});

/** A minimal DataTransfer: jsdom has none. */
function dataTransfer() {
  const data = new Map<string, string>();
  return {
    get types() {
      return [...data.keys()];
    },
    setData: (k: string, v: string) => void data.set(k, v),
    getData: (k: string) => data.get(k) ?? '',
    dropEffect: 'none',
    effectAllowed: 'all',
  };
}

function drag(from: Element, to: Element) {
  const dt = dataTransfer();
  fireEvent.dragStart(from, { dataTransfer: dt });
  fireEvent.dragOver(to, { dataTransfer: dt });
  fireEvent.drop(to, { dataTransfer: dt });
}

const table = () => screen.findByRole('table', { name: /Πρόγραμμα εβδομάδας/ });
const cell = (dutyId: string, date: string) => document.querySelector(`[data-drop-cell="${dutyId}|${date}"]`)!;

async function seed() {
  const a = makeSoldier({ fullName: 'Άλφα Σύρσιμο' });
  const b = makeSoldier({ fullName: 'Βήτα Σύρσιμο' });
  const duty = makeDuty({ name: 'Πύλη Σύρσιμο' });
  const other = makeDuty({ name: 'Περίπολο Σύρσιμο' });
  await db.soldiers.bulkAdd([a, b]);
  await db.duties.bulkAdd([duty, other]);
  return { a, b, duty, other };
}

describe('schedule drag and drop (mouse)', () => {
  it('moves a name to another day by dropping it on that cell, and it can be undone', async () => {
    const { a, duty } = await seed();
    const row = makeAssignment(a, duty, monday);
    await db.assignments.add(row);
    renderApp(week);
    const chip = await within(await table()).findByRole('button', { name: 'Άλφα Σύρσιμο' });
    expect(chip).toHaveAttribute('draggable', 'true');
    drag(chip, cell(duty.id, tuesday));
    await waitFor(async () => expect((await db.assignments.get(row.id))?.date).toBe(tuesday));
    expect(await screen.findByText('Η ανάθεση μετακινήθηκε.')).toBeInTheDocument();
    expect((await undo()).ok).toBe(true);
    expect((await db.assignments.get(row.id))?.date).toBe(monday);
  });

  it('swaps two soldiers when one name is dropped on the other', async () => {
    const { a, b, duty } = await seed();
    const ra = makeAssignment(a, duty, monday);
    const rb = makeAssignment(b, duty, tuesday);
    await db.assignments.bulkAdd([ra, rb]);
    renderApp(week);
    const grid = within(await table());
    drag(await grid.findByRole('button', { name: 'Άλφα Σύρσιμο' }), await grid.findByRole('button', { name: 'Βήτα Σύρσιμο' }));
    await waitFor(async () => expect((await db.assignments.get(ra.id))?.soldierId).toBe(b.id));
    expect((await db.assignments.get(rb.id))?.soldierId).toBe(a.id);
  });

  it('asks for an explicit override when the drop breaks a rule', async () => {
    const { a, duty, other } = await seed();
    await db.soldiers.update(a.id, { excludedDutyIds: [other.id] });
    const row = makeAssignment({ ...a, excludedDutyIds: [other.id] }, duty, monday);
    await db.assignments.add(row);
    const { user } = renderApp(week);
    drag(await within(await table()).findByRole('button', { name: 'Άλφα Σύρσιμο' }), cell(other.id, monday));
    const dialog = await screen.findByRole('dialog', { name: 'Μετακίνηση' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Η αλλαγή παραβιάζει κανόνες');
    const save = within(dialog).getByRole('button', { name: 'Μετακίνηση' });
    expect(save).toBeDisabled();
    expect((await db.assignments.get(row.id))?.dutyId).toBe(duty.id);
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(save);
    await waitFor(async () => expect((await db.assignments.get(row.id))?.dutyId).toBe(other.id));
  });

  it('does not let locked names be dragged', async () => {
    const { a, duty } = await seed();
    await db.assignments.add(makeAssignment(a, duty, monday, { isLocked: true }));
    renderApp(week);
    const chip = await within(await table()).findByRole('button', { name: /Άλφα Σύρσιμο, κλειδωμένη/ });
    expect(chip).not.toHaveAttribute('draggable');
  });
});
