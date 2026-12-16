// SPDX-License-Identifier: GPL-3.0-or-later
import {
	toTrysteroTurnConfig,
	type TurnConfigRecord,
} from './turn-config';

export interface TurnTestIceError {
	url?: string;
	errorCode?: number;
	errorText?: string;
}

export interface TurnTestResult {
	ok: boolean;
	reason: 'success' | 'unsupported' | 'no-relay-candidate' | 'error';
	message: string;
	relayProtocol?: string;
	errors: TurnTestIceError[];
}

export interface TurnTestOptions {
	timeoutMs?: number;
	createPeerConnection?: (
		configuration: RTCConfiguration,
	) => RTCPeerConnection;
}

const DEFAULT_TIMEOUT_MS = 10_000;

function describeErrors(errors: TurnTestIceError[]): string {
	const first = errors[0];
	if (!first) {
		return '';
	}
	const parts: string[] = [];
	if (first.url) {
		parts.push(`from ${first.url}`);
	}
	if (first.errorCode !== undefined) {
		parts.push(`error ${first.errorCode}`);
	}
	if (first.errorText) {
		parts.push(first.errorText);
	}
	return parts.length > 0 ? ` (${parts.join(', ')})` : '';
}

function iceServersFor(config: TurnConfigRecord): RTCIceServer[] {
	return toTrysteroTurnConfig(config).map((server) => {
		const iceServer: RTCIceServer = { urls: server.urls };
		if (server.username !== undefined) {
			iceServer.username = server.username;
		}
		if (server.credential !== undefined) {
			iceServer.credential = server.credential;
		}
		return iceServer;
	});
}

/**
 * Probes the configured TURN server(s) by creating a temporary WebRTC peer
 * connection, gathering ICE candidates, and reporting whether a relay
 * candidate was allocated. Never logs or returns the credential value.
 */
export async function testTurnConnection(
	config: TurnConfigRecord,
	options: TurnTestOptions = {},
): Promise<TurnTestResult> {
	const create =
		options.createPeerConnection ??
		(typeof RTCPeerConnection === 'undefined'
			? undefined
			: (configuration: RTCConfiguration) =>
					new RTCPeerConnection(configuration));
	if (!create) {
		return {
			ok: false,
			reason: 'unsupported',
			message: 'TURN test is not supported in this environment.',
			errors: [],
		};
	}
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	let pc: RTCPeerConnection;
	try {
		pc = create({ iceServers: iceServersFor(config) });
	} catch {
		return {
			ok: false,
			reason: 'error',
			message: 'TURN test could not start a WebRTC peer connection.',
			errors: [],
		};
	}

	const errors: TurnTestIceError[] = [];
	return new Promise<TurnTestResult>((resolve) => {
		let settled = false;
		let timer: number | undefined;

		const finish = (result: TurnTestResult): void => {
			if (settled) {
				return;
			}
			settled = true;
			if (timer !== undefined) {
				window.clearTimeout(timer);
			}
			pc.onicecandidate = null;
			pc.onicecandidateerror = null;
			pc.onicegatheringstatechange = null;
			try {
				pc.close();
			} catch {
				// Closing the probe connection is best-effort.
			}
			resolve(result);
		};

		const finishFailure = (
			reason: 'no-relay-candidate' | 'error',
			prefix: string,
		): void => {
			finish({
				ok: false,
				reason,
				message: `${prefix}${describeErrors(errors)}`,
				errors: [...errors],
			});
		};

		const finishByGathering = (): void => {
			if (relayProtocol) {
				finish({
					ok: true,
					reason: 'success',
					message: `TURN test succeeded: relay candidate received (${relayProtocol}).`,
					relayProtocol,
					errors: [...errors],
				});
				return;
			}
			finishFailure(
				'no-relay-candidate',
				'TURN test failed: no relay candidate was received. Check the URLs, username/credential, and whether this network allows the TURN ports.',
			);
		};

		let relayProtocol: string | undefined;
		timer = window.setTimeout(finishByGathering, timeoutMs);
		pc.onicecandidate = (event) => {
			const candidate = event.candidate;
			if (!candidate) {
				return;
			}
			const isRelay =
				candidate.type === 'relay' ||
				(typeof candidate.candidate === 'string' &&
					/\btyp relay\b/.test(candidate.candidate));
			if (!isRelay) {
				return;
			}
			relayProtocol = candidate.protocol || 'unknown';
			finish({
				ok: true,
				reason: 'success',
				message: `TURN test succeeded: relay candidate received (${relayProtocol}).`,
				relayProtocol,
				errors: [...errors],
			});
		};
		pc.onicecandidateerror = (event) => {
			errors.push({
				url: event.url,
				errorCode: event.errorCode,
				errorText: event.errorText,
			});
		};
		pc.onicegatheringstatechange = () => {
			if (pc.iceGatheringState === 'complete') {
				finishByGathering();
			}
		};

		try {
			pc.createDataChannel('turn-test');
		} catch {
			finishFailure('error', 'TURN test failed: could not open a data channel.');
			return;
		}
		try {
			void pc
				.createOffer()
				.then((offer) => pc.setLocalDescription(offer))
				.catch(() => {
					finishFailure(
						'error',
						'TURN test failed: WebRTC could not start ICE gathering.',
					);
				});
		} catch {
			finishFailure(
				'error',
				'TURN test failed: WebRTC could not start ICE gathering.',
			);
		}
	});
}
