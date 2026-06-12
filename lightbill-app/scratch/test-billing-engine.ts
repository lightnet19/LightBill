import { calculateProrata, calculatePPN, calculateAdminFee, buildInvoiceBreakdown } from '../src/lib/billing';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`❌ Assertion Failed: ${message}`);
  }
  console.log(`✅ ${message}`);
}

async function testBillingEngine() {
  console.log('🧪 ========================================================');
  console.log('🧪 RUNNING BILLING ENGINE UNIT TESTS & UAT');
  console.log('🧪 ========================================================\n');

  try {
    // ----------------------------------------------------
    // Test Case 1: Prorata Calculation
    // ----------------------------------------------------
    console.log('--- Test Case 1: Prorata ---');
    const price = 300000;
    
    // Full month case (activation prior to period start)
    const prorataFull = calculateProrata(price, new Date('2026-05-15'), '2026-06');
    assert(prorataFull.factor === 1.0, 'Full month has factor 1.0');
    assert(prorataFull.baseAmount === price, `Full month amount matches package price ${price}`);

    // Mid month case (activation 15th of June, 30 days total in June)
    // Sisa hari: 15 to 30 June = 16 days. factor = 16/30 = 0.5333...
    // 300000 * (16/30) = 160000
    const prorataMid = calculateProrata(price, new Date('2026-06-15'), '2026-06');
    assert(prorataMid.factor === 0.5333, `Mid-month factor is 0.5333 (got ${prorataMid.factor})`);
    assert(prorataMid.baseAmount === 160000, `Mid-month amount is 160,000 (got ${prorataMid.baseAmount})`);

    // Future activation case
    const prorataFuture = calculateProrata(price, new Date('2026-07-01'), '2026-06');
    assert(prorataFuture.factor === 0.0, 'Future activation has factor 0.0');
    assert(prorataFuture.baseAmount === 0, 'Future activation has amount 0');

    // ----------------------------------------------------
    // Test Case 2: PPN Tax Calculation
    // ----------------------------------------------------
    console.log('\n--- Test Case 2: PPN Tax (11%) ---');
    
    // Exclusive PPN
    const ppnExclusive = calculatePPN(160000, 11, 'exclusive');
    assert(ppnExclusive.taxAmount === 17600, `PPN Exclusive: tax amount 17,600 (got ${ppnExclusive.taxAmount})`);
    assert(ppnExclusive.baseAmount === 160000, `PPN Exclusive: base amount remains 160,000 (got ${ppnExclusive.baseAmount})`);
    assert(ppnExclusive.totalWithTax === 177600, `PPN Exclusive: total amount is 177,600 (got ${ppnExclusive.totalWithTax})`);

    // Inclusive PPN
    // 300000 * 11 / 111 = 29729.73 -> round to 29730
    const ppnInclusive = calculatePPN(300000, 11, 'inclusive');
    assert(ppnInclusive.taxAmount === 29730, `PPN Inclusive: tax amount 29,730 (got ${ppnInclusive.taxAmount})`);
    assert(ppnInclusive.baseAmount === 270270, `PPN Inclusive: net base amount is 270,270 (got ${ppnInclusive.baseAmount})`);
    assert(ppnInclusive.totalWithTax === 300000, `PPN Inclusive: total remains 300,000 (got ${ppnInclusive.totalWithTax})`);

    // ----------------------------------------------------
    // Test Case 3: Admin Gateway Fee
    // ----------------------------------------------------
    console.log('\n--- Test Case 3: Admin Fee ---');
    
    // Flat Fee
    const feeFlat = calculateAdminFee(177600, 'flat', 5000);
    assert(feeFlat.adminFee === 5000, `Flat fee is 5000 (got ${feeFlat.adminFee})`);

    // Percentage Fee (e.g. 2% of 177,600 = 3552)
    const feePercent = calculateAdminFee(177600, 'percent', 2);
    assert(feePercent.adminFee === 3552, `Percent fee is 3552 (got ${feePercent.adminFee})`);

    // ----------------------------------------------------
    // Test Case 4: Complete Invoice Breakdown
    // ----------------------------------------------------
    console.log('\n--- Test Case 4: Complete Breakdown ---');
    
    // Case: Prorata mid-month (15 Jun, sisa 16 hari), PPN 11% Eksklusif, Admin Fee flat 5000
    const breakdown = buildInvoiceBreakdown(
      price, 
      new Date('2026-06-15'), 
      '2026-06',
      {
        enableProrata: true,
        enableTax: true,
        taxRate: 11,
        taxType: 'exclusive',
        enableAdminFee: true,
        adminFeeType: 'flat',
        adminFeeValue: 5000
      }
    );

    assert(breakdown.amount === 300000, 'Original amount is 300,000');
    assert(breakdown.prorataFactor === 0.5333, 'Prorata factor is 0.5333');
    assert(breakdown.baseAmount === 160000, 'Base amount after prorata before tax is 160,000');
    assert(breakdown.taxAmount === 17600, 'PPN Exclusive tax is 17,600');
    assert(breakdown.adminFee === 5000, 'Admin fee is 5000');
    assert(breakdown.totalAmount === 182600, `Total amount is 182,600 (got ${breakdown.totalAmount})`);
    assert(breakdown.totalAmount === breakdown.baseAmount + breakdown.taxAmount + breakdown.adminFee, 'Mathematical identity holds: total = base + tax + admin');

    console.log('\n🎉 ========================================================');
    console.log('🎉 BILLING ENGINE TESTS RESULT: ALL PASSED!');
    console.log('🎉 ========================================================');

  } catch (err: any) {
    console.error('\n❌ BILLING ENGINE TESTS FAILED:', err.message || err);
    process.exit(1);
  }
}

testBillingEngine();
