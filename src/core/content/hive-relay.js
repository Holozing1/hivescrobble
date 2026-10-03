/**
 * Hive Scrobbler relay — injected on-demand into the MAIN world of the active music tab.
 * Calls window.hive_keychain and relays results back to the ISOLATED content script
 * via window.postMessage.
 *
 * Messages in:  { __hive_scrobbler: true, type, id, payload? }
 * Messages out: { __hive_scrobbler: true, type: '<type>Result', id, ... }
 */
(function () {
	'use strict';

	// Guard against duplicate installs: injectRelay() runs on every broadcast,
	// and every run would otherwise add another `message` listener. With N
	// listeners, a single hiveBroadcast triggers N requestCustomJson calls →
	// N duplicate transactions on-chain.
	if (window.__hive_scrobbler_relay_installed) {
		return;
	}
	window.__hive_scrobbler_relay_installed = true;

	window.addEventListener('message', function (event) {
		if (event.source !== window) {
			return;
		}
		const d = event.data;
		if (!d || !d.__hive_scrobbler) {
			return;
		}

		const kc = window.hive_keychain;

		if (d.type === 'hiveConnect') {
			const id = d.id;
			if (!kc) {
				window.postMessage(
					{
						__hive_scrobbler: true,
						type: 'hiveConnectResult',
						id,
						error: 'Hive Keychain extension not detected. Please install it.',
					},
					'*',
				);
				return;
			}
			kc.requestSignBuffer(
				null,
				'Connect to Hive Scrobbler',
				'Posting',
				function (response) {
					if (
						response.success &&
						response.data &&
						response.data.username
					) {
						window.postMessage(
							{
								__hive_scrobbler: true,
								type: 'hiveConnectResult',
								id,
								username: response.data.username,
							},
							'*',
						);
					} else {
						window.postMessage(
							{
								__hive_scrobbler: true,
								type: 'hiveConnectResult',
								id,
								error:
									response.message ||
									'Keychain authentication failed',
							},
							'*',
						);
					}
				},
			);
		}

		// NOTE: privacy-key signing is intentionally NOT handled here. It must
		// not transit the page via window.postMessage (any co-resident script
		// could read the signature and derive the AES key). It runs via a
		// direct MAIN-world executeScript call on scrobble.life instead — see
		// privacy-secret.ts:signChallenge.

		if (d.type === 'hiveBroadcast') {
			const reqId = d.id;
			const p = d.payload || {};
			if (!kc) {
				window.postMessage(
					{
						__hive_scrobbler: true,
						type: 'hiveBroadcastResult',
						id: reqId,
						success: false,
					},
					'*',
				);
				return;
			}
			kc.requestCustomJson(
				p.username,
				p.id,
				'Posting',
				p.json,
				p.displayMsg,
				function (response) {
					window.postMessage(
						{
							__hive_scrobbler: true,
							type: 'hiveBroadcastResult',
							id: reqId,
							success: !!(response && response.success),
						},
						'*',
					);
				},
			);
		}
	});
})();

// ⚠ FIREFOX REQUIRES THE INJECTED SCRIPT'S RESULT TO BE STRUCTURED-CLONEABLE.
// executeScript returns the completion value of the last statement, and Firefox
// clones it across the MAIN-world boundary; anything it cannot clone fails the
// whole injection with "result is non-structured-clonable data" — which is what
// a user hit on Firefox 2026-10-03 when pressing Connect with Keychain, with no
// scrobbling possible afterwards. Chrome only needs JSON-serialisability and is
// far more forgiving, so this never showed up there.
//
// The IIFE above should already evaluate to undefined, but "should" is doing
// too much work for something that silently breaks one whole browser: this
// trailing literal makes the completion value an explicit, unambiguous
// primitive no matter what the IIFE returns or how the engine evaluates it.
// Nothing reads it — injectRelay ignores the result entirely.
true;
