import { it, expect } from 'vitest';
import { ratePercent } from '@/lib/rate-percent';

it('shows a commission rate as set, without rounding or float noise', () => {
  expect([0.07, 0.075, 0.1, 0].map(ratePercent)).toEqual([7, 7.5, 10, 0]);
});
