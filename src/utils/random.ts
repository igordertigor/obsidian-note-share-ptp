// SPDX-License-Identifier: GPL-3.0-or-later
/** Cryptographically random id helpers. */

const BASE62_ALPHABET =
	'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

const PAIRING_WORDS = [
	'amber',
	'anchor',
	'apple',
	'arrow',
	'autumn',
	'bamboo',
	'beacon',
	'berry',
	'blossom',
	'breeze',
	'bridge',
	'brook',
	'cactus',
	'canyon',
	'cedar',
	'cherry',
	'cloud',
	'coral',
	'crane',
	'creek',
	'crystal',
	'daisy',
	'dawn',
	'delta',
	'desert',
	'dingo',
	'dolphin',
	'eagle',
	'ember',
	'falcon',
	'fennel',
	'fern',
	'field',
	'finch',
	'fjord',
	'flame',
	'flint',
	'forest',
	'fox',
	'frost',
	'garden',
	'gecko',
	'ginger',
	'glade',
	'gold',
	'granite',
	'grove',
	'harbor',
	'hazel',
	'heron',
	'hickory',
	'hill',
	'holly',
	'honey',
	'horizon',
	'island',
	'ivory',
	'jade',
	'jasper',
	'juniper',
	'kelp',
	'kernel',
	'kite',
	'koala',
	'lake',
	'lantern',
	'laurel',
	'leaf',
	'lemon',
	'lilac',
	'lily',
	'linden',
	'lion',
	'lodge',
	'lotus',
	'mango',
	'maple',
	'meadow',
	'melon',
	'mesa',
	'mint',
	'mist',
	'moon',
	'moss',
	'mountain',
	'myrtle',
	'nectar',
	'night',
	'oat',
	'oak',
	'oasis',
	'ocean',
	'olive',
	'onyx',
	'opal',
	'orchard',
	'otter',
	'owl',
	'palm',
	'panda',
	'peach',
	'pear',
	'pebble',
	'pine',
	'plum',
	'pond',
	'poppy',
	'prairie',
	'quarts',
	'quill',
	'rain',
	'raven',
	'reef',
	'ridge',
	'river',
	'robin',
	'rose',
	'ruby',
	'sage',
	'sand',
	'sapphire',
	'seal',
	'shadow',
	'shell',
	'silver',
	'sky',
	'snow',
	'spruce',
	'star',
	'stone',
	'storm',
	'stream',
	'sun',
	'swan',
	'tiger',
	'timber',
	'trail',
	'valley',
	'velvet',
	'violet',
	'willow',
	'wind',
	'winter',
	'wolf',
	'wren',
	'zenith',
] as const;

function randomBytes(length: number): Uint8Array {
	const bytes = new Uint8Array(length);
	crypto.getRandomValues(bytes);
	return bytes;
}

/** Returns `length` random characters from a 62-character alphabet. */
export function randomBase62(length: number): string {
	const bytes = randomBytes(length);
	let out = '';
	for (let i = 0; i < length; i++) {
		const byte = bytes[i] ?? 0;
		out += BASE62_ALPHABET.charAt(byte % BASE62_ALPHABET.length);
	}
	return out;
}

/** Generates a 16-character base62 share id (fits Trystero action namespaces). */
export function generateShareId(): string {
	return randomBase62(16);
}

/** Generates an unguessable per-device-pair room credential. */
export function generatePairRoomToken(): string {
	return randomBase62(32);
}

/** Generates a four-word, hyphen-separated pairing code. */
export function generatePairingCode(wordCount = 4): string {
	const bytes = randomBytes(wordCount);
	const words: string[] = [];
	for (let i = 0; i < wordCount; i++) {
		const byte = bytes[i] ?? 0;
		words.push(PAIRING_WORDS[byte % PAIRING_WORDS.length] ?? 'amber');
	}
	return words.join('-');
}

/** Normalizes user-entered pairing codes (case/whitespace/hyphen tolerant). */
export function normalizePairingCode(input: string): string {
	return input
		.trim()
		.toLowerCase()
		.split(/[\s-]+/)
		.filter((part) => part.length > 0)
		.join('-');
}

/** Whether a normalized pairing code has the canonical word-count/words. */
export function isValidPairingCode(code: string): boolean {
	const parts = code.split('-');
	if (parts.length !== 4) {
		return false;
	}
	const known = new Set<string>(PAIRING_WORDS);
	return parts.every((part) => known.has(part));
}
