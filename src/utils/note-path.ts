// SPDX-License-Identifier: GPL-3.0-or-later
import { normalizePath } from 'obsidian';

/**
 * Normalizes and validates a note path: it must be a `.md` file with no
 * hidden (`.`-prefixed) segments and no path traversal (`..`/leading-`/`).
 * Returns the normalized path, or null when the path is not a valid note path.
 */
export function normalizeNotePath(rawPath: string): string | null {
	const path = normalizePath(rawPath.trim());
	if (!path || path.startsWith('/') || path.endsWith('/')) {
		return null;
	}
	const segments = path.split('/');
	if (segments.some((segment) => segment.length === 0 || segment === '..')) {
		return null;
	}
	if (segments.some((segment) => segment.startsWith('.'))) {
		return null;
	}
	if (!path.endsWith('.md')) {
		return null;
	}
	return path;
}

/** True when the path is a valid vault note path (`.md`, no hidden segments). */
export function isValidNotePath(rawPath: string): boolean {
	return normalizeNotePath(rawPath) !== null;
}
