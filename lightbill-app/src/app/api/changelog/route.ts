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

    const versions: any[] = [];
    let currentVersion: any = null;
    let currentSection: string | null = null;

    for (let line of lines) {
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
          security: []
        };
        currentSection = null;
        continue;
      }

      // Match ### Section
      const sectionMatch = trimmedLine.match(/^###\s+(Added|Changed|Fixed|Deprecated|Removed|Security)/i);
      if (sectionMatch && currentVersion) {
        currentSection = sectionMatch[1].toLowerCase();
        continue;
      }

      // Match bullet points: - Item or * Item
      if ((trimmedLine.startsWith('-') || trimmedLine.startsWith('*')) && currentVersion && currentSection) {
        const itemText = trimmedLine.replace(/^[-*]\s+/, '');
        if (currentVersion[currentSection]) {
          currentVersion[currentSection].push(itemText);
        }
      }
    }

    if (currentVersion) {
      versions.push(currentVersion);
    }

    return NextResponse.json({ versions });
  } catch (error: any) {
    console.error('Failed to parse CHANGELOG.md:', error);
    return serverError(error, 'api/changelog');
  }
}
