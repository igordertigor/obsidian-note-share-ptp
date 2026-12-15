export interface CapturedRoom {
	config: Record<string, unknown>;
	roomId: string;
	left: boolean;
}

export const joins: CapturedRoom[] = [];

export function resetJoins(): void {
	joins.length = 0;
}

export function joinRoom(
	config: Record<string, unknown>,
	roomId: string,
): Record<string, unknown> {
	const entry: CapturedRoom = { config, roomId, left: false };
	joins.push(entry);
	const noopUnsub = (): void => undefined;
	const makeAction = () => ({
		send: async (): Promise<void> => undefined,
		onMessage: () => noopUnsub,
	});
	return {
		ready: Promise.resolve(),
		getSelf: async () => ({ userId: 'local-test-user' }),
		makeAction,
		onPeerJoin: () => noopUnsub,
		onPeerLeave: () => noopUnsub,
		onError: () => noopUnsub,
		leave: async (): Promise<void> => {
			entry.left = true;
		},
		getPeers: () => ({}),
	};
}
