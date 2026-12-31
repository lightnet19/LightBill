import { say, intlLocale } from '@/lib/i18n';
import { tenantLocale } from '@/lib/tenant-zone';
import { sendDirectNotification } from '../notification-service';
import { uniquePhones } from '../phone';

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

  const { timezone, country, language: lang } = await tenantLocale(tenantId);
  let emoji = 'ℹ️';
  let levelText = currentLevel.toUpperCase();
  if (currentLevel === 'normal') {
    emoji = '✅';
    levelText = say(lang, 'NORMAL (PULIH)', 'NORMAL (RECOVERED)');
  } else if (currentLevel === 'warning') {
    emoji = '⚠️';
  } else if (currentLevel === 'critical') {
    emoji = '🚨';
  } else if (currentLevel === 'offline') {
    emoji = '❌';
    levelText = 'OFFLINE/LOS';
  }

  const text = say(lang,
`${emoji} *OLT ONT ALERT* ${emoji}

*OLT*: ${oltName}
*ONT Port*: ${ontPort}
*SN*: ${ontSn || '-'}
*Pelanggan*: ${customerName || '-'}

*Status Baru*: ${levelText}
*Status Lama*: ${previousLevel.toUpperCase()}
*RX Power*: ${rxPower !== null ? rxPower + ' dBm' : '-'}
*TX Power*: ${txPower !== null ? txPower + ' dBm' : '-'}
*Waktu*: ${new Date().toLocaleString(intlLocale(lang), { timeZone: timezone })}
`,
`${emoji} *OLT ONT ALERT* ${emoji}

*OLT*: ${oltName}
*ONT port*: ${ontPort}
*SN*: ${ontSn || '-'}
*Customer*: ${customerName || '-'}

*New status*: ${levelText}
*Previous status*: ${previousLevel.toUpperCase()}
*RX Power*: ${rxPower !== null ? rxPower + ' dBm' : '-'}
*TX Power*: ${txPower !== null ? txPower + ' dBm' : '-'}
*Time*: ${new Date().toLocaleString(intlLocale(lang), { timeZone: timezone })}
`);

  // Admins get all alerts, technicians only critical/offline.
  const recipients = uniquePhones([
    ...adminPhones,
    ...(currentLevel === 'critical' || currentLevel === 'offline' ? techPhones : []),
  ], country);

  for (const phone of recipients) {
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
