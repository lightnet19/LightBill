import { sendDirectNotification } from '../notification-service';
import { appTimezone } from '../time';

export type AlertLevel = 'normal' | 'warning' | 'critical' | 'offline';

export async function sendOltAlert(
  tenantId: string,
  oltName: string,
  ontSn: string,
  ontPort: string,
  customerName: string | null,
  previousLevel: AlertLevel,
  currentLevel: AlertLevel,
  rxPower: number | null,
  txPower: number | null,
  adminPhones: string[],
  techPhones: string[]
) {
  if (previousLevel === currentLevel) return; // No change

  let emoji = 'ℹ️';
  let levelText = currentLevel.toUpperCase();
  if (currentLevel === 'normal') {
    emoji = '✅';
    levelText = 'NORMAL (PULIH)';
  } else if (currentLevel === 'warning') {
    emoji = '⚠️';
  } else if (currentLevel === 'critical') {
    emoji = '🚨';
  } else if (currentLevel === 'offline') {
    emoji = '❌';
    levelText = 'OFFLINE/LOS';
  }

  const text = `${emoji} *OLT ONT ALERT* ${emoji}

*OLT*: ${oltName}
*ONT Port*: ${ontPort}
*SN*: ${ontSn || '-'}
*Pelanggan*: ${customerName || '-'}

*Status Baru*: ${levelText}
*Status Lama*: ${previousLevel.toUpperCase()}
*RX Power*: ${rxPower !== null ? rxPower + ' dBm' : '-'}
*TX Power*: ${txPower !== null ? txPower + ' dBm' : '-'}
*Waktu*: ${new Date().toLocaleString('id-ID', { timeZone: appTimezone() })}
`;

  const recipients = new Set<string>();

  // Admin gets all alerts
  if (Array.isArray(adminPhones)) {
    adminPhones.forEach(p => {
      if (p) recipients.add(p);
    });
  }

  // Tech gets only critical/offline
  if (currentLevel === 'critical' || currentLevel === 'offline') {
    if (Array.isArray(techPhones)) {
      techPhones.forEach(p => {
        if (p) recipients.add(p);
      });
    }
  }

  for (const phone of Array.from(recipients)) {
    try {
      await sendDirectNotification(tenantId, { phone }, {
        subject: `OLT ONT ALERT - ${levelText}`,
        text
      });
    } catch (e) {
      console.error(`Failed to send alert to ${phone}`, e);
    }
  }
}
