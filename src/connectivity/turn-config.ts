// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Structural shape of Trystero's `TurnServerConfig` entry (its public package
 * does not re-export the type).
 */
export interface TrysteroTurnServerConfig {
	urls: string | string[];
	username?: string;
	credential?: string;
	credentialType?: string;
}

/** Serializable per-device TURN configuration stored in app-local storage. */
export interface TurnConfigRecord {
	/** Normalized, deduplicated `turn:` / `turns:` URLs. */
	urls: string[];
	/** TURN username (empty when the server intentionally has no auth). */
	username: string;
	/** TURN credential (empty when the server intentionally has no auth). */
	credential: string;
}

/** Raw text values entered in the settings UI. */
export interface TurnConfigInput {
	urls: string;
	username?: string;
	credential?: string;
}

/** Field-keyed validation errors suitable for inline settings feedback. */
export interface TurnConfigValidationErrors {
	urls?: string;
	username?: string;
	credential?: string;
	credentials?: string;
	general?: string;
}

export type TurnConfigParseResult =
	| { ok: true; config: TurnConfigRecord }
	| { ok: false; errors: TurnConfigValidationErrors };

interface SplitUrlInput {
	tokens: string[];
	hasEmptyEntry: boolean;
}

function splitUrlInput(raw: string): SplitUrlInput {
	const trimmed = raw.trim();
	if (!trimmed) {
		return { tokens: [], hasEmptyEntry: false };
	}
	const tokens: string[] = [];
	let hasEmptyEntry = false;
	for (const segment of trimmed.split(/[,\n]/)) {
		const chunk = segment.trim();
		if (!chunk) {
			hasEmptyEntry = true;
			continue;
		}
		for (const token of chunk.split(/\s+/)) {
			if (token) {
				tokens.push(token);
			}
		}
	}
	return { tokens, hasEmptyEntry };
}

/**
 * Validates and normalizes one TURN URL.
 * Accepts `turn:` / `turns:` with a host (optionally `//` and port/query),
 * and rejects embedded whitespace or an empty host.
 */
function normalizeTurnUrl(raw: string): string | null {
	const trimmed = raw.trim();
	if (!trimmed || /\s/.test(trimmed)) {
		return null;
	}
	const match = /^(turns?):(.*)$/i.exec(trimmed);
	if (!match) {
		return null;
	}
	const scheme = match[1]?.toLowerCase();
	let rest = match[2] ?? '';
	if (scheme !== 'turn' && scheme !== 'turns') {
		return null;
	}
	if (rest.startsWith('//')) {
		rest = rest.slice(2);
	}
	if (!rest || /\s/.test(rest)) {
		return null;
	}
	const authority = rest.split(/[/?#]/, 1)[0] ?? '';
	if (!authority || authority.includes('@')) {
		return null;
	}
	try {
		const parsed = new URL(`${scheme}://${authority}`);
		if (!parsed.hostname) {
			return null;
		}
	} catch {
		return null;
	}
	return `${scheme}:${rest}`;
}

/**
 * Parses raw settings input into a normalized TURN configuration or
 * field-keyed validation errors. Error messages never include credentials.
 */
export function parseTurnConfigInput(
	input: TurnConfigInput,
): TurnConfigParseResult {
	const errors: TurnConfigValidationErrors = {};
	const { tokens, hasEmptyEntry } = splitUrlInput(input.urls);

	let urls: string[] = [];
	if (tokens.length === 0) {
		errors.urls = 'Enter at least one TURN URL.';
	} else if (hasEmptyEntry) {
		errors.urls = 'Remove the empty entry from the TURN URL list.';
	} else {
		const seen = new Set<string>();
		const normalized: string[] = [];
		for (const token of tokens) {
			const url = normalizeTurnUrl(token);
			if (!url) {
				errors.urls = `Invalid TURN URL "${token}". Use a turn: or turns: URL with a host, for example turn:turn.example.com:3478?transport=udp.`;
				break;
			}
			if (!seen.has(url)) {
				seen.add(url);
				normalized.push(url);
			}
		}
		if (!errors.urls) {
			urls = normalized;
		}
	}

	const username = (input.username ?? '').trim();
	const rawCredential = input.credential ?? '';
	const credential = rawCredential.trim() ? rawCredential : '';
	const hasUsername = username.length > 0;
	const hasCredential = credential.length > 0;
	if (hasUsername !== hasCredential) {
		errors.credentials =
			'Enter both a username and credential, or leave both blank.';
	}

	if (Object.keys(errors).length > 0) {
		return { ok: false, errors };
	}
	return {
		ok: true,
		config: {
			urls,
			username,
			credential: hasCredential ? credential : '',
		},
	};
}

/**
 * Safely loads a persisted TURN record. Returns null when the value is
 * missing, malformed, or no longer passes validation.
 */
export function sanitizeTurnConfigRecord(raw: unknown): TurnConfigRecord | null {
	let value: unknown = raw;
	if (typeof value === 'string') {
		try {
			value = JSON.parse(value);
		} catch {
			return null;
		}
	}
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return null;
	}
	const record = value as Record<string, unknown>;
	const rawUrls = record.urls;
	let urlsInput = '';
	if (Array.isArray(rawUrls)) {
		if (rawUrls.some((entry) => typeof entry !== 'string')) {
			return null;
		}
		urlsInput = (rawUrls as string[]).join('\n');
	} else if (typeof rawUrls === 'string') {
		urlsInput = rawUrls;
	} else {
		return null;
	}
	const username = typeof record.username === 'string' ? record.username : '';
	const credential =
		typeof record.credential === 'string' ? record.credential : '';
	const result = parseTurnConfigInput({ urls: urlsInput, username, credential });
	return result.ok ? result.config : null;
}

/** Converts a normalized config to Trystero's `turnConfig` option value. */
export function toTrysteroTurnConfig(
	config: TurnConfigRecord,
): TrysteroTurnServerConfig[] {
	if (config.username && config.credential) {
		return [
			{
				urls: [...config.urls],
				username: config.username,
				credential: config.credential,
			},
		];
	}
	return [{ urls: [...config.urls] }];
}
