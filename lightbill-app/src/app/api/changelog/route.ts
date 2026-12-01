import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { serverError } from '@/lib/http';

export async function GET() {
  try {
    const changelogPath = path.join(process.cwd(), 'CHANGELOG.md');
    if (!fs.existsSync(changelogPath)) {
      return NextResponse.json({ versions: [] });
    }

    const content = fs.readFileSync(changelogPath, 'utf-8');
    const lines = content.split('\n');

    type Section = 'added' | 'changed' | 'fixed' | 'deprecated' | 'removed' | 'security' | 'breaking';
    type Version = { version: string; date: string } & Record<Section, string[]>;
    const versions: Version[] = [];
    let currentVersion: Version | null = null;
    let currentSection: string | null = null;

    for (const line of lines) {
      const trimmedLine = line.trim();
      if (!trimmedLine) continue;

      // Match ## [Version] - Date
      const versionMatch = trimmedLine.match(/^##\s+\[([^\]]+)\]\s+-\s+(.+)$/);
      if (versionMatch) {
        if (currentVersion) {
          versions.push(currentVersion);
        }
        currentVersion = {
          version: versionMatch[1],
          date: versionMatch[2],
          added: [],
          changed: [],
          fixed: [],
          deprecated: [],
          removed: [],
          security: [],
          breaking: []
        };
        currentSection = null;
        continue;
      }

      // Match ### Section
      if (trimmedLine.startsWith('### ')) {
        const sectionMatch = trimmedLine.match(/^###\s+(Added|Changed|Fixed|Deprecated|Removed|Security|Breaking Changes)/i);
        // Unknown headings end the previous section instead of leaking into it.
        currentSection = sectionMatch && currentVersion
          ? (/^breaking/i.test(sectionMatch[1]) ? 'breaking' : sectionMatch[1].toLowerCase())
          : null;
        continue;
      }

      // Match bullet points: - Item or * Item
      if ((trimmedLine.startsWith('-') || trimmedLine.startsWith('*')) && currentVersion && currentSection) {
        const itemText = trimmedLine.replace(/^[-*]\s+/, '');
        const list = currentVersion[currentSection as Section];
        if (list) {
          list.push(itemText);
        }
      }
    }

    if (currentVersion) {
      versions.push(currentVersion);
    }

    return NextResponse.json({ versions });
  } catch (error) {
    console.error('Failed to parse CHANGELOG.md:', error);
    return serverError(error, 'api/changelog');
  }
}
