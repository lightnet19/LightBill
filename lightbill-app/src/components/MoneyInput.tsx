'use client';
import { useState, type InputHTMLAttributes } from 'react';
import { currencyDigits, fromUnits, toUnits } from '@/lib/money';
import { ispCurrency } from '@/lib/isp-money';

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'step' | 'min'> {
  /** Amount in the currency's smallest unit (lib/money.ts), '' when empty. */
  value: number | string;
  onChange: (amount: string) => void;
}

/** An amount of money, typed in whole units: "29.99" for a price of 2999 cents. */
export default function MoneyInput({ value, onChange, ...rest }: Props) {
  const currency = ispCurrency();
  const amountOf = (typed: string) => (typed === '' ? '' : String(fromUnits(Number(typed), currency)));
  const shown = value === '' ? '' : String(toUnits(Number(value), currency));
  const [typed, setTyped] = useState(shown);
  // Keep what is being typed ("29.", an emptied field) as long as it means the same amount.
  const same = Number(amountOf(typed)) === Number(value);
  return (
    <input
      {...rest}
      type="number"
      min={0}
      step={currencyDigits(currency) ? 10 ** -currencyDigits(currency) : 'any'}
      value={same ? typed : shown}
      onChange={(e) => { setTyped(e.target.value); onChange(amountOf(e.target.value)); }}
    />
  );
}
