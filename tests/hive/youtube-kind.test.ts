import { describe, expect, it } from 'vitest';
import { classifyYouTube } from '@/util/youtube-kind';
import { keepPrivate } from '@/core/scrobbler/hive/media-privacy';

const defaults = {
	title: 'Track',
	channel: 'Artist',
	category: 'music',
	duration: 529,
	recognised: false,
} as const;
const decide = (options: Partial<Parameters<typeof classifyYouTube>[0]>) =>
	classifyYouTube({ ...defaults, ...options });

describe('YouTube music and video', () => {
	it.each([
		'Kodaline - All I Want (Official Live Video)',
		'ZAREL - Let Time Tell (Original Mix)',
		'Artist - Track (VÍDEO OFICIAL)',
		'Artist - Track (Clip officiel)',
		'Official Music Video',
		'Official Audio',
		'Artist - Track (Vidéo officielle)',
		'Singer | Full Video Song | Hindi',
		'Song (Lyric Video)',
		'Artist - Song | Hindi Lo-fi Mashup | Romantic Love Song',
		'Singer - Title (Slowed + Reverb)',
		'Song (Extended Mix)',
		'Title (Radio Edit)',
		'Artist 公式ミュージックビデオ',
		'樂團 官方音樂錄影帶',
		'Artist - New song 뮤직비디오',
	])('recognises %s even without a category', (title) => {
		expect(decide({ title, category: 'unknown', duration: 980 })).toEqual({
			isVideo: false,
			uncertain: true,
		});
	});
	it.each([
		'Metallica - Orion (Live at the Arena)',
		'DJ Set',
		'Band - Ao Vivo',
		'Song con letra',
		'Artist - Soundtrack',
		'Track (Instrumental)',
	])('allows %s in Music', (title) => {
		expect(decide({ title, duration: 1500 }).isVideo).toBe(false);
	});
	it('does not let eight minutes or episode numbers overrule a recording', () => {
		expect(
			decide({
				title: 'The Fray - How to Save a Life (Official Music Video)',
				recognised: true,
			}).isVideo,
		).toBe(false);
		expect(
			decide({
				title: 'Rocket League OST (Official Audio)',
				recognised: true,
			}).isVideo,
		).toBe(false);
		expect(decide({ duration: 479 }).isVideo).toBe(false);
		expect(decide({ duration: 529 })).toEqual({
			isVideo: false,
			uncertain: true,
		});
		expect(
			decide({
				title: 'Cowboy Capone (Feat. Timbaland) (Ep. 1)',
				recognised: true,
			}).isVideo,
		).toBe(false);
		expect(
			decide({
				title: 'Minecraft OST (Official Audio)',
				recognised: true,
			}).isVideo,
		).toBe(false);
		expect(
			decide({ title: 'Minecraft Ep. 1', category: 'other' }).isVideo,
		).toBe(true);
	});
	it.each([
		'Reaction to Artist (Official Music Video)',
		'Artist | Music Video | Reaction',
		'Full Podcast #21',
		'How to play guitar (Official Music Video)',
		'Movie - Official Trailer',
		'Minecraft gameplay walkthrough',
		'How to build a Minecraft base Ep. 1 (feat. a friend)',
		'Mix tutorial',
		'Behind the Scenes - Official Audio',
		'Music video review',
		'Full Interview',
		'Track (Official Audio) | Breakdown',
		'Artist - Music Video Explained',
	])('protects non-music content %s even with background audio', (title) => {
		expect(decide({ title, recognised: true }).isVideo).toBe(true);
	});
	it('avoids guessing music from length, separators, or a lone generic signal', () => {
		expect(decide({ category: 'other', duration: 90 }).isVideo).toBe(true);
		expect(decide({ category: 'unknown', duration: 90 }).isVideo).toBe(
			true,
		);
		expect(decide({ title: 'A | B | C' }).isVideo).toBe(true);
		expect(decide({ duration: 1800 }).isVideo).toBe(true);
		expect(
			decide({
				title: 'Song (Video Oficial)',
				channel: 'ArtistVEVO',
				category: 'other',
			}).isVideo,
		).toBe(false);
	});
});

describe('private scrobbles', () => {
	it('applies the stricter privacy preference on uncertain or changed labels', () => {
		const changed = decide({
			category: 'unknown',
			title: 'Song (Official Audio)',
		});
		for (const kind of ['song', 'video'] as const) {
			expect(
				keepPrivate(
					kind,
					{ hivePrivacyVideos: true },
					changed.uncertain,
				),
			).toBe(true);
			expect(keepPrivate(kind, { hivePrivacyMusic: true }, true)).toBe(
				true,
			);
			expect(keepPrivate(kind, {}, true)).toBe(false);
			expect(keepPrivate(kind, null)).toBe(true);
		}
		expect(decide({ category: 'pending' }).uncertain).toBe(true);
	});
	it('retains separate privacy choices for clear songs, videos, podcasts and TV', () => {
		expect(keepPrivate('song', { hivePrivacyVideos: true })).toBe(false);
		expect(keepPrivate('video', { hivePrivacyMusic: true })).toBe(false);
		expect(keepPrivate('podcast', { hivePrivacyMusic: true }, true)).toBe(
			false,
		);
		expect(keepPrivate('episode', { hivePrivacyMoviesTv: true })).toBe(
			true,
		);
		expect(keepPrivate('song', { hivePrivacyMusic: true })).toBe(true);
	});
});
