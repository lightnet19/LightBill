import type { OltClient, OntRegisterParams } from './types';

/**
 * Validation for values sent to OLT command lines (telnet/SSH/bridge agent).
 * OLT CLIs execute each line as a command, so a newline or control character
 * in a serial number, port or SSID would let it run arbitrary commands.
 */

export class OltInputError extends Error {}

const PATTERNS = {
  sn: /^[A-Za-z0-9-]{8,20}$/,
  // rack/shelf/port (ZTE, Huawei) or slot/port (VSOL "0/3")
  ponPort: /^\d{1,2}(\/\d{1,2})?\/\d{1,3}$/,
  identifier: /^[A-Za-z0-9_.-]{1,32}$/, // onu type, line/service profile
  ssid: /^[A-Za-z0-9 _.-]{1,32}$/,
  credential: /^[\x21-\x7E]{1,64}$/, // printable ASCII, no spaces
};

function check(value: unknown, pattern: RegExp, field: string): string {
  if (typeof value !== 'string' || !pattern.test(value)) {
    throw new OltInputError(`Nilai ${field} tidak valid.`);
  }
  return value;
}

function checkInt(value: unknown, min: number, max: number, field: string): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) {
    throw new OltInputError(`Nilai ${field} harus bilangan bulat ${min}–${max}.`);
  }
  return n;
}

export function validatePonLocation(ponPort: unknown, onuId: unknown): { ponPort: string; onuId: number } {
  return { ponPort: check(ponPort, PATTERNS.ponPort, 'PON port'), onuId: checkInt(onuId, 0, 255, 'ONU ID') };
}

export function validateOntRegisterParams(p: Partial<OntRegisterParams> & Record<string, unknown>): OntRegisterParams {
  const out: OntRegisterParams = {
    sn: check(p.sn, PATTERNS.sn, 'SN'),
    ...validatePonLocation(p.ponPort, p.onuId),
    onuType: check(p.onuType, PATTERNS.identifier, 'tipe ONU'),
    vlan: checkInt(p.vlan, 1, 4094, 'VLAN'),
  };
  if (p.lineProfile) out.lineProfile = check(p.lineProfile, PATTERNS.identifier, 'line profile');
  if (p.srvProfile) out.srvProfile = check(p.srvProfile, PATTERNS.identifier, 'service profile');
  if (p.omciMode !== undefined) {
    if (p.omciMode !== 'router' && p.omciMode !== 'bridge') throw new OltInputError('Mode OMCI tidak valid.');
    out.omciMode = p.omciMode;
  }
  if (p.pppoeUser) out.pppoeUser = check(p.pppoeUser, PATTERNS.credential, 'username PPPoE');
  if (p.pppoePass) out.pppoePass = check(p.pppoePass, PATTERNS.credential, 'password PPPoE');
  if (p.enableHotspot !== undefined) out.enableHotspot = !!p.enableHotspot;
  if (p.hotspotVlan !== undefined && p.hotspotVlan !== null) out.hotspotVlan = checkInt(p.hotspotVlan, 1, 4094, 'VLAN hotspot');
  if (p.hotspotSsid) out.hotspotSsid = check(p.hotspotSsid, PATTERNS.ssid, 'SSID hotspot');
  return out;
}

/** ZTP profile fields that are later sent to the OLT CLI. */
export function validateZtpProfileInput(p: Record<string, unknown>): void {
  // 'ALL' applies the profile to every PON port (see cron/olt-ztp).
  if (p.ponPort !== 'ALL') check(p.ponPort, PATTERNS.ponPort, 'PON port');
  checkInt(p.vlanId, 1, 4094, 'VLAN');
  if (p.lineProfile) check(p.lineProfile, PATTERNS.identifier, 'line profile');
  if (p.srvProfile) check(p.srvProfile, PATTERNS.identifier, 'service profile');
  if (p.omciMode && p.omciMode !== 'router' && p.omciMode !== 'bridge') throw new OltInputError('Mode OMCI tidak valid.');
  if (p.hotspotVlanId) checkInt(p.hotspotVlanId, 1, 4094, 'VLAN hotspot');
  if (p.hotspotSsid) check(p.hotspotSsid, PATTERNS.ssid, 'SSID hotspot');
}

/** Last line of defence in every session: one command, no control characters. */
export function assertCliSafe(cmd: string): void {
  if (/[\x00-\x1F\x7F]/.test(cmd)) {
    throw new OltInputError('Perintah OLT berisi karakter kontrol dan ditolak.');
  }
}

/** Wrap a driver so every call validates its arguments first. */
export function withOltValidation(client: OltClient): OltClient {
  return {
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    ping: () => client.ping(),
    getSystemInfo: () => client.getSystemInfo(),
    getUnconfiguredOnts: () => client.getUnconfiguredOnts(),
    registerOnt: async (params, onAdded) => client.registerOnt(validateOntRegisterParams(params as OntRegisterParams & Record<string, unknown>), onAdded),
    deleteOnt: async (ponPort, onuId) => {
      const loc = validatePonLocation(ponPort, onuId);
      return client.deleteOnt(loc.ponPort, loc.onuId);
    },
    getOntStatus: async (ponPort, onuId) => {
      const loc = validatePonLocation(ponPort, onuId);
      return client.getOntStatus(loc.ponPort, loc.onuId);
    },
    getOntStatusBulk: client.getOntStatusBulk
      ? async (onts) => client.getOntStatusBulk!(onts.map((o) => validatePonLocation(o.ponPort, o.onuId)))
      : undefined,
    rebootOnt: async (ponPort, onuId) => {
      const loc = validatePonLocation(ponPort, onuId);
      return client.rebootOnt(loc.ponPort, loc.onuId);
    },
  };
}
