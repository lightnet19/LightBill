// Minimal typings for archiver v8 (ESM; exports archive classes instead of a
// factory function). @types/archiver only covers v7.
declare module 'archiver' {
  import { Transform } from 'stream';

  interface ArchiveEntryData {
    name: string;
    date?: Date | string;
    mode?: number;
    prefix?: string;
  }

  interface ZipOptions {
    comment?: string;
    forceLocalTime?: boolean;
    forceZip64?: boolean;
    store?: boolean;
    zlib?: { level?: number };
  }

  export class ZipArchive extends Transform {
    constructor(options?: ZipOptions);
    append(source: string | Buffer | NodeJS.ReadableStream, data: ArchiveEntryData): this;
    finalize(): Promise<void>;
    pointer(): number;
  }
}
