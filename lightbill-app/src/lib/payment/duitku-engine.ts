import crypto from 'crypto';
import { safeEqual } from './verify';
import prisma from '../prisma';

export interface DuitkuConfig {
  merchantCode: string;
  apiKey: string;
  isProduction?: boolean;
}

export function calculateDuitkuFee(channel: string, amount: number): number {
  if (mapChannelToDuitkuMethod(channel) === 'DQ') {
    const calculated = Math.round(amount * 0.007); // 0.7% standard QRIS
    return Math.max(1000, calculated);
  }
  return 3000; // Flat fee IDR 3,000 for VA via Duitku
}

export function generateDuitkuSignature(
  merchantCode: string,
  merchantOrderId: string,
  amount: number,
  apiKey: string
): string {
  const data = merchantCode + merchantOrderId + amount.toString() + apiKey;
  return crypto.createHash('md5').update(data).digest('hex');
}

export function verifyDuitkuCallbackSignature(params: {
  merchantCode: string;
  amount: string;
  merchantOrderId: string;
  apiKey: string;
  receivedSignature: string;
}): boolean {
  const raw = params.merchantCode + params.amount + params.merchantOrderId + params.apiKey;
  const calculated = crypto.createHash('md5').update(raw).digest('hex');
  return safeEqual(calculated, params.receivedSignature);
}

export function mapChannelToDuitkuMethod(channel: string): string {
  // Map our general channels to Duitku codes:
  // BCA_VA -> BC
  // MANDIRI_VA -> M2
  // BRI_VA -> BR
  // BNI_VA -> I1
  // PERMATA_VA -> BT
  // QRIS -> DQ (Duitku QRIS) or SP (ShopeePay)
  // The invoice page sends Duitku's own codes (BC, M2, I1, BR; LQ for QRIS).
  switch (channel) {
    case 'BC':
    case 'BCA_VA':
      return 'BC';
    case 'M2':
    case 'MANDIRI_VA':
      return 'M2';
    case 'BR':
    case 'BRI_VA':
      return 'BR';
    case 'I1':
    case 'BNI_VA':
      return 'I1';
    case 'BT':
    case 'PERMATA_VA':
      return 'BT';
    case 'QRIS':
      return 'DQ';
    default:
      return 'DQ'; // Fallback to QRIS
  }
}

export async function createDuitkuTransaction(params: {
  config: DuitkuConfig;
  invoiceId: string;
  tenantId: string;
  amount: number;
  paymentChannel: string;
  chargeFeeToCustomer: boolean;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  callbackUrl: string;
  returnUrl: string;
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
    callbackUrl,
    returnUrl,
    externalRefOverride,
    descriptionOverride
  } = params;

  const duitkuMethod = mapChannelToDuitkuMethod(paymentChannel);
  const fee = calculateDuitkuFee(paymentChannel, amount);
  const totalPaid = chargeFeeToCustomer ? amount + fee : amount;

  const externalRef = externalRefOverride || `DTK-${invoiceId}-${Date.now()}`;
  const signature = generateDuitkuSignature(
    config.merchantCode,
    externalRef,
    totalPaid,
    config.apiKey
  );

  const isProd = config.isProduction || false;
  const url = isProd
    ? 'https://passport.duitku.com/webapi/api/merchant/v2/inquiry'
    : 'https://sandbox.duitku.com/webapi/api/merchant/v2/inquiry';

  const body = {
    merchantCode: config.merchantCode,
    paymentAmount: totalPaid,
    paymentMethod: duitkuMethod,
    merchantOrderId: externalRef,
    productDetails: descriptionOverride || `Tagihan Internet Invoice #${invoiceId}`,
    email: customerEmail || 'customer@lightnetbill.id',
    phoneNumber: customerPhone || '081234567890',
    merchantUserInfo: customerName,
    callbackUrl,
    returnUrl,
    signature,
    expiryPeriod: 1440 // 24 hours in minutes
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000) // the customer is waiting
  });

  const resData = await response.json();
  
  // Duitku API error responses may contain success or return code checks:
  // Success responses contain statusCode: "00"
  if (!response.ok || resData.statusCode !== '00') {
    console.error('[Duitku API Error Response]', resData);
    throw new Error(resData.statusMessage || 'Gagal menghubungi server Duitku.');
  }

  // Duitku returns payment details inside response:
  // vaNumber or paymentUrl or qrCode
  const vaNumber = resData.vaNumber || null;
  const qrString = resData.qrCode || null;
  const paymentUrl = resData.paymentUrl || null;
  
  const expiredAt = new Date();
  expiredAt.setHours(expiredAt.getHours() + 24);

  const transaction = await prisma.paymentTransaction.create({
    data: {
      tenantId,
      invoiceId,
      gateway: 'duitku',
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
    paymentUrl
  };
}
