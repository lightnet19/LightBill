/** A commission rate (0.075) as a percentage for people (7.5), without float noise. */
export const ratePercent = (rate: number) => Number((rate * 100).toFixed(2));
