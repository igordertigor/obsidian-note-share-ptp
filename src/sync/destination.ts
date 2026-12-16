// SPDX-License-Identifier: GPL-3.0-or-later
import type { TAbstractFile } from 'obsidian';
import type { SharedNoteRecord } from '../types';
import { normalizeNotePath } from '../utils/note-path';

export type DestinationValidation =
	| { kind: 'valid'; path: string }
	| { kind: 'invalid'; message: string }
	| {
			kind: 'active-share';
			path: string;
			shareId: string;
			message: string;
	  }
	| { kind: 'existing-file'; path: string; message: string };

export interface DestinationLookup {
	getShareByPath: (path: string) => SharedNoteRecord | undefined;
	getAbstractFileByPath: (path: string) => TAbstractFile | null;
}

/**
 * Classifies a candidate destination path: invalid note path, owned by another
 * active share (hard error), colliding with an unrelated existing file (soft
 * warning requiring explicit overwrite), or free.
 */
export function checkDestinationPath(
	rawPath: string,
	lookup: DestinationLookup,
): DestinationValidation {
	const path = normalizeNotePath(rawPath);
	if (!path) {
		return {
			kind: 'invalid',
			message:
				'Destination must be a .md note path outside hidden folders.',
		};
	}
	const activeShare = lookup.getShareByPath(path);
	if (activeShare) {
		return {
			kind: 'active-share',
			path,
			shareId: activeShare.shareId,
			message: `Another active share already owns "${path}". Choose a different destination.`,
		};
	}
	const existing = lookup.getAbstractFileByPath(path);
	if (existing) {
		return {
			kind: 'existing-file',
			path,
			message: `A note already exists at "${path}". Accepting will require confirming an overwrite.`,
		};
	}
	return { kind: 'valid', path };
}
