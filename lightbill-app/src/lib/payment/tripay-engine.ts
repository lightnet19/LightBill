import crypto from 'crypto';
import { safeEqual } from './verify';
import prisma from '../prisma';

export interface TripayConfig {
  apiKey: string;
  privateKey: string;
  merchantCode: string;
  isProduction?: boolean;
}

export function calculateTripayFee(channel: string, amount: number): number {
  // Estimated merchant fees for Tripay
  // VA usually around IDR 4,000 flat
  // QRIS usually 0.7% of amount (min IDR 1,000)
  if (channel.toUpperCase().startsWith('QRIS')) { // QRIS, QRIS2, QRISC
    const calculated = Math.round(amount * 0.007);
    return Math.max(1000, calculated);
  }
  return 4250; // VA flat fee (standard Tripay fee is around 4000-4500)
}

export function generateTripaySignature(
  merchantCode: string,
  merchantRef: string,
  amount: number,
  privateKey: string
): string {
  return crypto
    .createHmac('sha256', privateKey)
    .update(merchantCode + merchantRef + amount)
    .digest('hex');
}

export function verifyTripayCallbackSignature(
  jsonPayload: string,
  privateKey: string,
  receivedSignature: string
): boolean {
  const calculated = crypto
    .createHmac('sha256', privateKey)
    .update(jsonPayload)
    .digest('hex');
  return safeEqual(calculated, receivedSignature);
}

export async function createTripayTransaction(params: {
  config: TripayConfig;
  invoiceId: string;
  tenantId: string;
  amount: number;
  paymentChannel: string; // e.g. BCA_VA -> BCAVA
  chargeFeeToCustomer: boolean;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  externalRefOverride?: string;
  descriptionOverride?: string;
}) {
  const {
    config,
    invoiceId,
    tenantId,
    amount,
    paymentChannel,
    chargeFeeToCustomer,
    customerName,
    customerPhone,
    customerEmail,
    externalRefOverride,
    descriptionOverride
  } = params;

  // Map our app's payment channel code to Tripay method code
  // e.g. BCA_VA -> BCAVA, QRIS -> QRIS
  const tripayMethod = paymentChannel.replace('_', '');

  const fee = calculateTripayFee(paymentChannel, amount);
  const totalPaid = chargeFeeToCustomer ? amount + fee : amount;

  const externalRef = externalRefOverride || `TRP-${invoiceId}-${Date.now()}`;
  const signature = generateTripaySignature(
    config.merchantCode,
    externalRef,
    totalPaid,
    config.privateKey
  );

  const isProd = config.isProduction || false;
  const url = isProd
    ? 'https://tripay.co.id/api/transaction/create'
    : 'https://tripay.co.id/api-sandbox/transaction/create';

  const body = {
    method: tripayMethod,
    merchant_ref: externalRef,
    amount: totalPaid,
    customer_name: customerName,
    customer_email: customerEmail || 'customer@lightnetbill.id',
    customer_phone: customerPhone || '081234567890',
    order_items: [
      {
        name: descriptionOverride || `Tagihan Internet Invoice #${invoiceId}`,
        price: totalPaid,
        quantity: 1
      }
    ],
    signature
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.apiKey}`
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000) // the customer is waiting
  });

  const resData = await response.json();
  if (!response.ok || !resData.success) {
    console.error('[Tripay API Error Response]', resData);
    throw new Error(resData.message || 'Gagal menghubungi server Tripay.');
  }

  const tripayData = resData.data;

  // Tripay returns payment detail fields:
  // qr_string for QRIS, pay_code or account_number for VA
  const vaNumber = tripayData.pay_code || tripayData.account_number || null;
  const qrString = tripayData.qr_string || null;
  const expiredAt = new Date(tripayData.expired_time * 1000);

  const transaction = await prisma.paymentTransaction.create({
    data: {
      tenantId,
      invoiceId,
      gateway: 'tripay',
      externalRef,
      paymentChannel,
      vaNumber,
      qrString,
      amount,
      fee,
      totalPaid,
      status: 'pending',
      expiredAt
    }
  });

  return {
    ...transaction,
    instructions: tripayData.instructions || []
  };
}
