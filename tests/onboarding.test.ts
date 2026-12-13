import { describe, expect, it } from 'vitest';
import {
  ONBOARDING_STEPS,
  SAMPLE_BRIEF_MARKDOWN,
  shouldShowSetupNotice,
  summarizeLibrary,
} from '../src/onboarding-state';
import { emptyLibrary, type Library } from '../src/catalog-types';

describe('onboarding-state', () => {
  it('exposes the 3 approved setup steps without an AI assistant step', () => {
    expect(ONBOARDING_STEPS.map(step => step.id)).toEqual(['library', 'agents', 'look']);
  });

  it('shows the Entry B setup notice only on a fresh launch opened directly with a document', () => {
    expect(shouldShowSetupNotice({ completed: false, noticeDismissed: false, hasLibraryOrRecents: false, openedDocumentOnLaunch: true })).toBe(true);
    expect(shouldShowSetupNotice({ completed: true, noticeDismissed: false, hasLibraryOrRecents: false, openedDocumentOnLaunch: true })).toBe(false);
    expect(shouldShowSetupNotice({ completed: false, noticeDismissed: true, hasLibraryOrRecents: false, openedDocumentOnLaunch: true })).toBe(false);
    expect(shouldShowSetupNotice({ completed: false, noticeDismissed: false, hasLibraryOrRecents: true, openedDocumentOnLaunch: true })).toBe(false);
    expect(shouldShowSetupNotice({ completed: false, noticeDismissed: false, hasLibraryOrRecents: false, openedDocumentOnLaunch: false })).toBe(false);
  });

  it('summarizes linked folders, format breakdowns, shelf counts, and up to 5 preview covers', () => {
    const src = (rootId: string, name: string) => ({ sourceId: rootId, recordId: name, repository: 'local', sourcePath: name, revision: '', rootId });
    const library: Library = {
      ...emptyLibrary(),
      roots: [
        { id: 'r1', name: 'Papers', path: '/Users/dev/Papers', managed: false },
        { id: 'r2', name: 'Books', path: '/Users/dev/Books', managed: false },
      ],
      collections: [
        { id: 'r1:collection', name: 'Papers', parentId: null, sourceId: 'r1' },
        { id: 'r1:sub1', name: 'ML', parentId: 'r1:collection', sourceId: 'r1' },
        { id: 'r1:sub2', name: 'Systems', parentId: 'r1:collection', sourceId: 'r1' },
        { id: 'r1:removed', name: 'Old', parentId: 'r1:collection', sourceId: 'r1', removed: true },
        { id: 'r2:collection', name: 'Books', parentId: null, sourceId: 'r2' },
      ],
      documents: [
        { path: 'folder:r1:a.pdf', name: 'a.pdf', format: 'pdf', lastOpened: 0, collectionIds: ['r1:sub1'], favorite: false, tags: [], notes: '', source: src('r1', 'a.pdf') },
        { path: 'folder:r1:b.pdf', name: 'b.pdf', format: 'pdf', lastOpened: 0, collectionIds: ['r1:sub2'], favorite: false, tags: [], notes: '', source: src('r1', 'b.pdf') },
        { path: 'folder:r1:c.md', name: 'c.md', format: 'md', lastOpened: 0, collectionIds: ['r1:collection'], favorite: false, tags: [], notes: '', source: src('r1', 'c.md') },
        { path: 'folder:r1:d.png', name: 'd.png', format: 'png', lastOpened: 0, collectionIds: ['r1:collection'], favorite: false, tags: [], notes: '', source: src('r1', 'd.png') },
        { path: 'folder:r2:e.epub', name: 'e.epub', format: 'epub', lastOpened: 0, collectionIds: ['r2:collection'], favorite: false, tags: [], notes: '', source: src('r2', 'e.epub') },
        { path: 'folder:r2:f.txt', name: 'f.txt', format: 'txt', lastOpened: 0, collectionIds: ['r2:collection'], favorite: false, tags: [], notes: '', source: src('r2', 'f.txt') },
      ],
    };

    const summary = summarizeLibrary(library);
    expect(summary.totalDocuments).toBe(6);
    expect(summary.totalShelves).toBe(3); // 2 active sub-shelves in r1 + 1 root shelf in r2
    expect(summary.previewDocs).toHaveLength(5);
    expect(summary.folders[0]).toMatchObject({
      name: 'Papers',
      documents: 4,
      shelves: 2,
      breakdown: '2 PDF · 1 MD · 1 IMG',
    });
    expect(summary.folders[1]).toMatchObject({
      name: 'Books',
      documents: 2,
      shelves: 1,
      breakdown: '1 EPUB · 1 TXT',
    });
  });

  it('ships a self-contained sample brief featuring flow and chart blocks', () => {
    expect(SAMPLE_BRIEF_MARKDOWN).toContain('```flow');
    expect(SAMPLE_BRIEF_MARKDOWN).toContain('```chart');
    expect(SAMPLE_BRIEF_MARKDOWN).toContain('hmb brief');
  });
});
