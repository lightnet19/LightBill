/**
 * OLT drivers against simulated command lines.
 *
 * The telnet session is replaced by a fake that behaves like the real one:
 * it refuses control characters (assertCliSafe), and a command only
 * succeeds when the prompt it waits for appears, as on the device. Each
 * simulated OLT keeps a CLI mode (user, enable, config, interface) and uses
 * a renamed hostname, as ISPs do.
 *
 * The sample outputs follow the vendors' documented formats. They are not
 * captures from a specific firmware: replace them with real captures when
 * available.
 */
import { describe, it, expect, vi } from 'vitest';

type Responder = (cmd: string) => { out?: string };

const sim = vi.hoisted(() => {
  const state = {
    commands: [] as string[],
    prompt: () => 'OLT#',
    respond: (() => ({})) as (cmd: string) => { out?: string },
  };
  class FakeSession {
    constructor(_host: string, _port: number, private defaultPrompt: string | RegExp) {}
    async connect() {}
    async sendCommand(cmd: string, customPrompt?: string | RegExp): Promise<string> {
      if (/[\x00-\x1F\x7F]/.test(cmd)) throw new Error('Perintah OLT berisi karakter kontrol dan ditolak.');
      state.commands.push(cmd);
      const { out = '' } = state.respond(cmd);
      const text = `${cmd}\r\n${out}${out ? '\r\n' : ''}${state.prompt()}`;
      const wanted = customPrompt ?? this.defaultPrompt;
      const ok = typeof wanted === 'string' ? text.includes(wanted) : wanted.test(text);
      if (!ok) throw new Error(`timeout menunggu prompt ${String(wanted)} setelah "${cmd}" (prompt: ${state.prompt()})`);
      return text;
    }
    async disconnect() {}
  }
  return { state, FakeSession };
});

vi.mock('@/lib/olt/TelnetSession', () => ({ TelnetSession: sim.FakeSession }));

import { ZteOltClient, parseZteUncfg, parseZteAttenuation, parseZtePhase } from '@/lib/olt/drivers/ZteOltClient';
import { HuaweiOltClient, parseHuaweiAutofind, parseHuaweiOptical, parseHuaweiRunState } from '@/lib/olt/drivers/HuaweiOltClient';
import { VsolOltClient, parseVsolAutofind, parseVsolStatus } from '@/lib/olt/drivers/VsolOltClient';
import { OltCommandError, hasCliError } from '@/lib/olt/cli';
import { validateOntRegisterParams, validateZtpProfileInput, OltInputError } from '@/lib/olt/validate';

const config = { host: '10.0.0.2', port: 23, username: 'admin', password: 'x', enablePass: 'en', protocol: 'telnet' };

/** A simulated CLI: mode transitions plus per-command output. */
function simulate(opts: {
  host: string;
  start: string;
  prompts: Record<string, string>;
  transitions: (cmd: string, mode: string) => string | undefined;
  outputs?: Responder;
}) {
  let mode = opts.start;
  sim.state.commands = [];
  sim.state.prompt = () => `${opts.host}${opts.prompts[mode]}`;
  sim.state.respond = (cmd) => {
    const next = opts.transitions(cmd, mode);
    if (next) mode = next;
    return opts.outputs?.(cmd) ?? {};
  };
  return { mode: () => mode };
}

/* ------------------------------------------------------------------ ZTE */

const ZTE_PROMPTS = { user: '>', exec: '#', config: '(config)#', if: '(config-if)#', mng: '(gpon-onu-mng)#', pw: '' };

function zteTransitions(cmd: string, mode: string): string | undefined {
  if (cmd === 'enable') return 'pw';
  if (mode === 'pw') return 'exec';
  if (cmd === 'conf t') return 'config';
  if (/^interface /.test(cmd)) return 'if';
  if (/^pon-onu-mng /.test(cmd)) return 'mng';
  if (cmd === 'exit') return mode === 'if' || mode === 'mng' ? 'config' : mode === 'config' ? 'exec' : mode;
  return undefined;
}

describe('ZTE driver', () => {
  const zte = (outputs?: Responder, start = 'exec') =>
    simulate({ host: 'OLT-JEMBER', start, prompts: { ...ZTE_PROMPTS, pw: 'Password:' }, transitions: zteTransitions, outputs });

  it('works with a renamed OLT and escalates from user mode', async () => {
    const s = zte(undefined, 'user');
    const client = new ZteOltClient(config);
    await client.connect();
    expect(sim.state.commands.slice(0, 4)).toEqual(['', 'enable', 'en', 'terminal length 0']);
    expect(s.mode()).toBe('exec');
  });

  it('registers an ONU with service port, VLAN and PPPoE WAN', async () => {
    const s = zte();
    const client = new ZteOltClient(config);
    await client.registerOnt({
      sn: 'ZTEGC1234567', ponPort: '1/2/1', onuId: 5, onuType: 'ZTE-F660', vlan: 100,
      lineProfile: 'UP-50M', srvProfile: 'DOWN-50M', omciMode: 'router', pppoeUser: 'budi', pppoePass: 'rahasia',
    });
    const cmds = sim.state.commands;
    expect(cmds).toContain('interface gpon-olt_1/2/1');
    expect(cmds).toContain('onu 5 type ZTE-F660 sn ZTEGC1234567');
    expect(cmds).toContain('tcont 1 profile UP-50M');
    expect(cmds).toContain('service-port 1 vport 1 user-vlan 100 vlan 100');
    expect(cmds).toContain('wan-connection 1 username budi password rahasia');
    expect(cmds[cmds.length - 1]).toBe('write');
    expect(s.mode()).toBe('exec');
  });

  it('reports a registration the OLT refused instead of succeeding', async () => {
    zte((cmd) => (cmd.startsWith('onu 5 type') ? { out: '%Error 20202: The ONU is already registered.' } : {}));
    const client = new ZteOltClient(config);
    await expect(client.registerOnt({ sn: 'ZTEGC1234567', ponPort: '1/2/1', onuId: 5, onuType: 'ZTE-F660', vlan: 100 }))
      .rejects.toThrow(OltCommandError);
  });

  it('tells when the ONU was added, and leaves configuration mode after a refusal', async () => {
    const p = { sn: 'ZTEGC1234567', ponPort: '1/2/1', onuId: 5, onuType: 'ZTE-F660', vlan: 100 };
    let s = zte((cmd) => (cmd.startsWith('onu 5 type') ? { out: '%Error 20202: The ONU ID already exists.' } : {}));
    const added = vi.fn();
    await expect(new ZteOltClient(config).registerOnt(p, added)).rejects.toThrow(OltCommandError);
    expect(added).not.toHaveBeenCalled();
    expect(s.mode()).toBe('exec');

    s = zte((cmd) => (cmd.startsWith('tcont') ? { out: '%Error 20205: Profile does not exist.' } : {}));
    await expect(new ZteOltClient(config).registerOnt(p, added)).rejects.toThrow(OltCommandError);
    expect(added).toHaveBeenCalledTimes(1);
    expect(s.mode()).toBe('exec');
  });

  it('registers an ONU that the OLT cannot manage (OMCI refused)', async () => {
    const s = simulate({
      host: 'OLT-JEMBER', start: 'exec', prompts: { ...ZTE_PROMPTS, pw: 'Password:', out: 'Username:' },
      // Refused: the prompt stays. "exit" in exec mode logs out.
      transitions: (cmd, mode) => (cmd.startsWith('pon-onu-mng') ? undefined : cmd === 'exit' && mode === 'exec' ? 'out' : zteTransitions(cmd, mode)),
      outputs: (cmd) => (cmd.startsWith('pon-onu-mng') ? { out: '%Error 20209: Not supported.' } : {}),
    });
    await new ZteOltClient(config).registerOnt({ sn: 'ZTEGC1234567', ponPort: '1/2/1', onuId: 5, onuType: 'ZTE-F660', vlan: 100 });
    expect(sim.state.commands.at(-1)).toBe('write');
    expect(s.mode()).toBe('exec');
  });

  it('reboots from configuration mode and returns to exec mode', async () => {
    const s = zte();
    await new ZteOltClient(config).rebootOnt('1/2/1', 5);
    expect(sim.state.commands).toEqual(['', 'terminal length 0', 'conf t', 'pon-onu-mng gpon-onu_1/2/1:5', 'reboot', '', 'exit', 'exit']);
    expect(s.mode()).toBe('exec');
  });

  it('reads ONU state and optical power', async () => {
    zte((cmd) => {
      if (cmd.startsWith('show gpon onu state')) return { out: [
        'OnuIndex   Admin State  OMCC State  Phase State  Channel',
        '--------------------------------------------------------------',
        '1/2/1:5    enable       enable      working      1(GPON)',
      ].join('\r\n') };
      if (cmd.startsWith('show pon power attenuation')) return { out: [
        '           OLT                  ONU              Attenuation',
        '--------------------------------------------------------------------------',
        ' up      Rx :-27.120(dbm)      Tx:2.526(dbm)        29.646(dB)',
        '',
        ' down    Tx :6.590(dbm)        Rx:-22.260(dbm)      28.850(dB)',
      ].join('\r\n') };
      return {};
    });
    expect(await new ZteOltClient(config).getOntStatus('1/2/1', 5))
      .toEqual({ status: 'online', rxPower: -22.26, txPower: 2.526, uptime: null });
  });

  it('parses discovery and state output', () => {
    expect(parseZteUncfg([
      'OnuIndex                 Sn                  State',
      '---------------------------------------------------------------------',
      'gpon-onu_1/2/1:1         ZTEGC1234567        unknown',
      'gpon-onu_1/2/3:1         48575443A1B2C3D4    unknown',
    ].join('\n'))).toEqual([
      { ponPort: '1/2/1', sn: 'ZTEGC1234567' },
      { ponPort: '1/2/3', sn: '48575443A1B2C3D4' },
    ]);
    expect(parseZteUncfg('gpon-olt_1/1/1:2   ZTEGC7654321   sn-bind')).toEqual([{ ponPort: '1/1/1', sn: 'ZTEGC7654321' }]);
    expect(parseZtePhase('1/2/1:5    enable   enable   LOS   1(GPON)', 5)).toBe('los');
    expect(parseZtePhase('1/2/1:5    enable   disable  OffLine   1(GPON)', 5)).toBe('offline');
    expect(parseZtePhase('1/2/1:15   enable   enable   working   1(GPON)', 5)).toBe('offline');
    expect(parseZteAttenuation('Rx power: -21.45 (dBm)   Tx power: 1.50 (dBm)')).toEqual({ rxPower: -21.45, txPower: 1.5 });
  });
});

/* --------------------------------------------------------------- Huawei */

const HW_PROMPTS = { user: '>', pw: 'Password:', enable: '#', config: '(config)#', if: '(config-if-gpon-0/1)#' };

function huaweiTransitions(cmd: string, mode: string): string | undefined {
  if (cmd === 'enable') return 'pw';
  if (mode === 'pw') return 'enable';
  if (cmd === 'config') return 'config';
  if (/^interface gpon /.test(cmd)) return 'if';
  if (cmd === 'quit') return mode === 'if' ? 'config' : mode;
  return undefined;
}

describe('Huawei driver', () => {
  const hw = (outputs?: Responder, start = 'user') =>
    simulate({ host: 'MA5608T-JBR', start, prompts: HW_PROMPTS, transitions: huaweiTransitions, outputs });

  it('connects (no newline is sent as a command) and enters config mode', async () => {
    const s = hw();
    await new HuaweiOltClient(config).connect();
    expect(sim.state.commands.slice(0, 4)).toEqual(['', 'enable', 'en', 'config']);
    expect(s.mode()).toBe('config');
  });

  it('registers an ONT and its service port, then saves', async () => {
    const s = hw();
    await new HuaweiOltClient(config).registerOnt({
      sn: '48575443A1B2C3D4', ponPort: '0/1/3', onuId: 7, onuType: 'HG8245H', vlan: 200, lineProfile: '10', srvProfile: '10',
    });
    const cmds = sim.state.commands;
    expect(cmds).toContain('interface gpon 0/1');
    expect(cmds).toContain('ont add 3 7 sn-auth 48575443A1B2C3D4 omci ont-lineprofile-id 10 ont-srvprofile-id 10');
    expect(cmds.some((c) => /^service-port \d+ vlan 200 gpon 0\/1\/3 ont 7 gemport 1 rx-ctag 200 tx-ctag 200$/.test(c))).toBe(true);
    expect(cmds[cmds.length - 1]).toBe('save');
    expect(s.mode()).toBe('config');
  });

  it('draws another service port number when one is in use', async () => {
    let tries = 0;
    hw((cmd) => (cmd.startsWith('service-port') && ++tries < 3 ? { out: 'Failure: Service virtual port has existed already' } : {}));
    await new HuaweiOltClient(config).registerOnt({ sn: '48575443A1B2C3D4', ponPort: '0/1/3', onuId: 7, onuType: 'HG8245H', vlan: 200 });
    expect(tries).toBe(3);
    expect(sim.state.commands.at(-1)).toBe('save');
  });

  it('leaves interface mode when the OLT refuses an ONT', async () => {
    const s = hw((cmd) => (cmd.startsWith('ont add') ? { out: 'Failure: SN already exists' } : {}));
    await expect(new HuaweiOltClient(config).registerOnt({
      sn: '48575443A1B2C3D4', ponPort: '0/1/3', onuId: 7, onuType: 'HG8245H', vlan: 200,
    })).rejects.toThrow(/SN already exists/);
    expect(s.mode()).toBe('config');
    expect(sim.state.commands).not.toContain('save');
  });

  it('deletes the service port and the ONT', async () => {
    hw();
    await new HuaweiOltClient(config).deleteOnt('0/1/3', 7);
    const cmds = sim.state.commands;
    expect(cmds).toContain('undo service-port gpon 0/1/3 ont 7');
    expect(cmds).toContain('ont delete 3 7');
    expect(cmds[cmds.length - 1]).toBe('save');
  });

  it('reads run state and optical power, and the hostname from the prompt', async () => {
    hw((cmd) => {
      if (cmd.startsWith('display ont info')) return { out: '  F/S/P                   : 0/1/3\r\n  ONT-ID                  : 7\r\n  Control flag            : active\r\n  Run state               : online\r\n  Config state            : normal' };
      if (cmd.startsWith('display ont optical-info')) return { out: '  Rx optical power(dBm)                  : -18.24\r\n  Tx optical power(dBm)                  : 2.31' };
      if (cmd === 'display version') return { out: '  VERSION : MA5600V800R018C10\r\n  PRODUCT : MA5608T' };
      return {};
    });
    const client = new HuaweiOltClient(config);
    expect(await client.getOntStatus('0/1/3', 7)).toEqual({ status: 'online', rxPower: -18.24, txPower: 2.31, uptime: null });
    expect(await client.getSystemInfo()).toMatchObject({ hostname: 'MA5608T-JBR', version: 'MA5600V800R018C10' });
  });

  it('parses autofind blocks and tables', () => {
    expect(parseHuaweiAutofind([
      '   ----------------------------------------------------------------------------',
      '   Number              : 1',
      '   F/S/P               : 0/1/0',
      '   Ont SN              : 48575443A1B2C3D4 (HWTC-A1B2C3D4)',
      '   Password            : 0x00000000000000000000',
      '   ----------------------------------------------------------------------------',
      '   Number              : 2',
      '   F/S/P               : 0/1/2',
      '   Ont SN              : 4857544399887766 (HWTC-99887766)',
    ].join('\n'))).toEqual([
      { ponPort: '0/1/0', sn: '48575443A1B2C3D4' },
      { ponPort: '0/1/2', sn: '4857544399887766' },
    ]);
    expect(parseHuaweiAutofind('  1   0/1/0   HWTC   48575443A1B2C3D4   HG8245H')).toEqual([{ ponPort: '0/1/0', sn: '48575443A1B2C3D4' }]);
    expect(parseHuaweiRunState('Run state : offline')).toBe('offline');
    expect(parseHuaweiRunState('Run state : LOS')).toBe('los');
    expect(parseHuaweiOptical('Rx optical power : -20.5')).toEqual({ rxPower: -20.5, txPower: null });
  });
});

/* ----------------------------------------------------------------- VSOL */

const VSOL_PROMPTS = { user: '>', pw: 'Password:', enable: '#', config: '(config)#', if: '(config-pon-0/3)#' };

function vsolTransitions(cmd: string, mode: string): string | undefined {
  if (cmd === 'enable') return 'pw';
  if (mode === 'pw') return 'enable';
  if (cmd === 'config') return 'config';
  if (/^interface gpon-olt /.test(cmd)) return 'if';
  if (cmd === 'exit') return mode === 'if' ? 'config' : mode === 'config' ? 'enable' : mode;
  return undefined;
}

describe('VSOL driver', () => {
  const vsol = (outputs?: Responder, start = 'user') =>
    simulate({ host: 'V1600G-JBR', start, prompts: VSOL_PROMPTS, transitions: vsolTransitions, outputs });

  it('connects without sending a newline as a command', async () => {
    const s = vsol();
    await new VsolOltClient(config).connect();
    expect(sim.state.commands.slice(0, 3)).toEqual(['', 'enable', 'en']);
    expect(s.mode()).toBe('enable');
  });

  it('registers an ONU with profiles and VLAN on a slot/port address', async () => {
    const s = vsol();
    await new VsolOltClient(config).registerOnt({ sn: 'GPON12345678', ponPort: '0/3', onuId: 4, onuType: 'V2802', vlan: 300, lineProfile: 'lp1', srvProfile: 'sp1' });
    expect(sim.state.commands).toEqual(expect.arrayContaining([
      'interface gpon-olt 0/3', 'onu add 4 sn GPON12345678', 'onu 4 line-profile lp1', 'onu 4 srv-profile sp1',
      'onu 4 native-vlan 1 user-vlan 300', 'write',
    ]));
    expect(s.mode()).toBe('enable');
  });

  it('fails the registration when the VLAN step is refused (no half-configured ONU)', async () => {
    const s = vsol((cmd) => (cmd.includes('native-vlan') ? { out: '% Unknown command.' } : {}));
    await expect(new VsolOltClient(config).registerOnt({ sn: 'GPON12345678', ponPort: '0/3', onuId: 4, onuType: 'V2802', vlan: 300 }))
      .rejects.toThrow(OltCommandError);
    expect(sim.state.commands).not.toContain('write');
    expect(s.mode()).toBe('enable');
  });

  it('parses discovery and status rows', () => {
    expect(parseVsolAutofind('  1   gpon-olt 0/3   GPON12345678   V2802')).toEqual([{ ponPort: '0/3', sn: 'GPON12345678' }]);
    const table = ' 3   online   -19.80   2.10\n 4   los      N/A      N/A\n 14  online   -25.00   1.90';
    expect(parseVsolStatus(table, 3)).toEqual({ status: 'online', rxPower: -19.8, txPower: 2.1, uptime: null });
    expect(parseVsolStatus(table, 4)).toEqual({ status: 'los', rxPower: null, txPower: null, uptime: null });
    expect(parseVsolStatus(table, 1).status).toBe('offline');
  });
});

/* ------------------------------------------------------------ shared */

describe('OLT command errors and addresses', () => {
  it('recognises vendor error messages but not normal output', () => {
    expect(hasCliError('Failure: The ONT does not exist')).toBe(true);
    expect(hasCliError('%Error 20202: Invalid ONU ID')).toBe(true);
    expect(hasCliError('% Unknown command.')).toBe(true);
    expect(hasCliError('% Invalid input detected at \'^\' marker.')).toBe(true);
    expect(hasCliError('  CRC error count : 0\n  Run state : online')).toBe(false);
    expect(hasCliError('Building configuration...\n[OK]')).toBe(false);
  });

  it('accepts slot/port PON addresses (VSOL) and ALL for ZTP profiles', () => {
    expect(validateOntRegisterParams({ sn: 'GPON12345678', ponPort: '0/3', onuId: 4, onuType: 'V2802', vlan: 300 }).ponPort).toBe('0/3');
    expect(() => validateOntRegisterParams({ sn: 'GPON12345678', ponPort: '3', onuId: 4, onuType: 'V2802', vlan: 300 })).toThrow(OltInputError);
    expect(() => validateZtpProfileInput({ ponPort: 'ALL', vlanId: 100 })).not.toThrow();
    expect(() => validateZtpProfileInput({ ponPort: 'ALL\nreload', vlanId: 100 })).toThrow(OltInputError);
  });
});
