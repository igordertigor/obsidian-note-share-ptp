// SPDX-License-Identifier: GPL-3.0-or-later
import {
	toTrysteroTurnConfig,
	type TurnConfigRecord,
	type TrysteroTurnServerConfig,
} from './turn-config';

/**
 * Adds Trystero's `turnConfig` only when a valid TURN configuration exists.
 * With no config the option is omitted entirely, keeping default STUN-only
 * behavior unchanged.
 */
export function withTurnConfig<T extends object>(
	base: T,
	turnConfig: TurnConfigRecord | null,
): Omit<T, 'turnConfig'> & { turnConfig?: TrysteroTurnServerConfig[] } {
	if (!turnConfig || turnConfig.urls.length === 0) {
		return { ...base };
	}
	return {
		...base,
		turnConfig: toTrysteroTurnConfig(turnConfig),
	};
}
