import { createHmac } from 'crypto';
import prisma from '../prisma';

export interface CreateMockTransactionParams {
  tenantId: string;
  invoiceId: string;
  amount: number;
  paymentChannel: string; // e.g. BCA_VA, MANDIRI_VA, QRIS
  chargeFeeToCustomer: boolean;
  customerPhone?: string;
  externalRefOverride?: string;
}

const isQris = (channel: string) => channel.toUpperCase().includes('QRIS');

export function calculateMockFee(channel: string): number {
  if (isQris(channel)) {
    return 1000; // Flat fee IDR 1,000 for QRIS
  }
  return 4000; // Flat fee IDR 4,000 for Virtual Account
}

export async function createMockTransaction(params: CreateMockTransactionParams) {
  const { tenantId, invoiceId, amount, paymentChannel, chargeFeeToCustomer, customerPhone, externalRefOverride } = params;
  
  const fee = calculateMockFee(paymentChannel);
  const totalPaid = chargeFeeToCustomer ? amount + fee : amount;
  
  const externalRef = externalRefOverride || `SIM-${invoiceId}-${Date.now()}`;
  const cleanPhone = customerPhone ? customerPhone.replace(/\D/g, '') : '1234567890';
  
  let vaNumber: string | null = null;
  let qrString: string | null = null;
  
  if (isQris(paymentChannel)) {
    qrString = `00020101021226380010ID.CO.QRIS.WWW01189360000201111111135204581153033605802ID5916Light.Bill Simulator6007Jakarta61051234562070703A016304`;
  } else {
    // Generate VA: e.g. 88888 + phone number (take last 8 digits of phone)
    const prefix = '88888';
    const phoneSuffix = cleanPhone.length > 8 ? cleanPhone.slice(-8) : cleanPhone.padStart(8, '0');
    vaNumber = `${prefix}${phoneSuffix}`;
  }
  
  const expiredAt = new Date();
  expiredAt.setHours(expiredAt.getHours() + 24); // 24 hours expiry
  
  const transaction = await prisma.paymentTransaction.create({
    data: {
      tenantId,
      invoiceId,
      gateway: 'simulator',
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
  
  return transaction;
}

export async function triggerMockPaymentNotification(externalRef: string, serverUrl: string) {
  const payload = {
    externalRef,
    status: 'paid',
    paidAt: new Date().toISOString()
  };
  
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const signature = signSimulatorPayload(body);
  if (signature) headers['x-simulator-signature'] = signature;
  const response = await fetch(`${serverUrl}/api/payment/simulator/webhook`, {
    method: 'POST',
    headers,
    body
  });
  
  return response.ok;
}

/** HMAC-SHA256 of the raw webhook body with SIMULATOR_SECRET (null when unset). */
export function signSimulatorPayload(rawBody: string): string | null {
  const secret = process.env.SIMULATOR_SECRET;
  return secret ? createHmac('sha256', secret).update(rawBody).digest('hex') : null;
}
