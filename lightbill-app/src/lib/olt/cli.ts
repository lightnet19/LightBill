/**
 * Helpers shared by the OLT drivers.
 *
 * OLT command lines report a rejected command as text, not as a failed
 * connection, e.g. Huawei "Failure: The ONT does not exist", ZTE
 * "%Error 20202: ..." or "% Unknown command.". Without checking for that, a
 * registration the OLT refused would be reported as a success.
 */

export class OltCommandError extends Error {
  constructor(public readonly command: string, public readonly output: string) {
    super(`OLT menolak perintah "${command}": ${firstErrorLine(output)}`);
  }
}

const ERROR_LINE = /^\s*(Failure:|Error:|%\s*(Error|Unknown|Invalid|Incomplete|Ambiguous|Parameter|Bad|Unrecognized)\b)/im;

function firstErrorLine(output: string): string {
  const m = output.match(ERROR_LINE);
  if (!m || m.index === undefined) return output.trim().slice(0, 200);
  const start = m.index;
  const end = output.indexOf('\n', start + 1);
  return output.slice(start, end === -1 ? undefined : end).trim();
}

/**
 * True when the OLT refused a number (ONU ID, service port) because it is in
 * use. A serial number that is already registered is another matter.
 */
export function isNumberTaken(err: unknown): boolean {
  if (!(err instanceof OltCommandError)) return false;
  const line = firstErrorLine(err.output);
  return /exist|in use|used|occupied|conflict|already/i.test(line) && !/\bsn\b|serial|\bnot\b/i.test(line);
}

/** True when the output of a command contains a CLI error message. */
export function hasCliError(output: string): boolean {
  return ERROR_LINE.test(output);
}

/** Throws OltCommandError when the OLT rejected the command. */
export function assertCommandOk(command: string, output: string): string {
  if (hasCliError(output)) throw new OltCommandError(command, output);
  return output;
}

/** "frame/slot/port" (Huawei) from "0/1/0" or "1/0" (frame 0). */
export function splitFrameSlotPort(ponPort: string): { frame: string; slot: string; port: string } {
  const parts = ponPort.split('/');
  if (parts.length === 3) return { frame: parts[0], slot: parts[1], port: parts[2] };
  if (parts.length === 2) return { frame: '0', slot: parts[0], port: parts[1] };
  return { frame: '0', slot: '0', port: parts[0] ?? '0' };
}

/** Last number of a PON port (VSOL "0/3" → "3"). */
export function lastPortNumber(ponPort: string): string {
  const parts = ponPort.split('/');
  return parts[parts.length - 1];
}
