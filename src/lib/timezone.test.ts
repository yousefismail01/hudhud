// The clock-change tests in later milestones depend on this zone. `npm test` sets it.
test('tests run in America/New_York', () => {
  expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(300);
});
