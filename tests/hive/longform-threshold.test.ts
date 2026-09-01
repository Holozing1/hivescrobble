import { describe, expect, it } from 'vitest';

import {
	DEFAULT_SCROBBLE_PERCENT,
	MAX_SCROBBLE_TIME,
	getSecondsToScrobble,
} from '@/util/util';

/**
 * The extension has never produced a single movie or episode scrobble — 0 of
 * 8,564 long-form rows in the live database, against thousands of songs from
 * the same code path.
 *
 * The cause is not proven, and the comment in util.ts says so: the controller
 * runs in the CONTENT SCRIPT, not the service worker, so its `setTimeout`
 * survives as long as the tab does. What IS true is that an uncapped
 * percentage asked a two-hour film for an unbroken 72-minute timer, and every
 * long-form connector we ship is a single-page app that re-initialises on
 * internal navigation. Until `isScrobbled` is set the controller never sends
 * `hiveFinalize`, so the 80% gate is never even evaluated.
 *
 * These pin the two properties that make the path reachable at all.
 */
describe('scrobble threshold stays reachable on long content', () => {
	const MINUTE = 60;

	it('never asks for a timer longer than the cap', () => {
		// No duration may put a multi-hour timer on the critical path.
		for (const minutes of [3, 6, 10, 22, 45, 90, 120, 240]) {
			const secs = getSecondsToScrobble(
				minutes * MINUTE,
				DEFAULT_SCROBBLE_PERCENT,
			);
			expect(
				secs,
				`${minutes}-minute item asked for ${secs}s`,
			).toBeLessThanOrEqual(MAX_SCROBBLE_TIME);
		}
	});

	it('long-form is reachable in minutes, not in most of the runtime', () => {
		// Before the cap a 2h film wanted 4320s. Anything of that order means the
		// flag depends on an unbroken multi-hour timer again.
		const film = getSecondsToScrobble(120 * MINUTE, DEFAULT_SCROBBLE_PERCENT);
		expect(film).toBe(MAX_SCROBBLE_TIME);
		expect(film).toBeLessThan(10 * MINUTE);
	});

	it('leaves ordinary music alone', () => {
		// The cap must only bind above ~6.7 minutes at the default percent —
		// capping normal songs would scrobble them earlier than intended.
		expect(getSecondsToScrobble(3 * MINUTE, DEFAULT_SCROBBLE_PERCENT)).toBe(108);
		expect(getSecondsToScrobble(5 * MINUTE, DEFAULT_SCROBBLE_PERCENT)).toBe(180);
		// Just past the crossover, the cap takes over.
		expect(getSecondsToScrobble(7 * MINUTE, DEFAULT_SCROBBLE_PERCENT)).toBe(
			MAX_SCROBBLE_TIME,
		);
	});

	it('still refuses tracks below the minimum duration', () => {
		expect(getSecondsToScrobble(10, DEFAULT_SCROBBLE_PERCENT)).toBe(-1);
	});
});

/**
 * The second half: once the flag is reachable, the 80% gate must be measured by
 * POSITION REACHED rather than accumulated wall-clock, or a film watched to the
 * end across any controller reset reports only the minutes since that reset and
 * is silently dropped.
 *
 * This mirrors the expression in HiveScrobbler.finalize. It is a small enough
 * rule that duplicating it is worth having the property pinned — but it means
 * the assertions below verify the RULE, not the shipped call site.
 */
describe('long-form progress survives a controller reset', () => {
	const watchedFraction = (
		duration: number,
		playSeconds: number,
		watchedSeconds?: number,
	) => {
		const watched = Math.max(
			playSeconds,
			typeof watchedSeconds === 'number' && Number.isFinite(watchedSeconds)
				? watchedSeconds
				: 0,
		);
		return duration > 0 ? watched / duration : 0;
	};

	const FILM = 120 * 60;

	it('credits a film finished after the controller was reset', () => {
		// Controller reset at the 100-minute mark; wall-clock since then is 8
		// minutes, but the player reached 118 of 120 minutes.
		expect(watchedFraction(FILM, 8 * 60, 118 * 60)).toBeGreaterThanOrEqual(0.8);
	});

	it('without the position it would have been dropped', () => {
		// Exactly the old behaviour, kept as the contrast that explains the fix.
		expect(watchedFraction(FILM, 8 * 60)).toBeLessThan(0.8);
	});

	it('still refuses a film that was genuinely abandoned', () => {
		// Twenty minutes in and stopped: neither measure should rescue it.
		expect(watchedFraction(FILM, 20 * 60, 20 * 60)).toBeLessThan(0.8);
	});

	it('a rewatch is not penalised by the position going backwards', () => {
		// Watched it twice: position tops out at the end, wall-clock exceeds it.
		// max() keeps the larger, so neither measure can subtract from the other.
		expect(watchedFraction(FILM, 200 * 60, 119 * 60)).toBeGreaterThanOrEqual(0.8);
	});

	it('ignores a missing or nonsense position', () => {
		expect(watchedFraction(FILM, 110 * 60, undefined)).toBeGreaterThanOrEqual(0.8);
		expect(watchedFraction(FILM, 110 * 60, Number.NaN)).toBeGreaterThanOrEqual(0.8);
	});
});
