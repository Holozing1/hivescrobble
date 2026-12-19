import type { HiveScrobblePayload } from './hive.types';
import type { GlobalOptions } from '@/core/storage/options';

export function keepPrivate(
	kind: HiveScrobblePayload['kind'],
	options: Partial<GlobalOptions> | null,
	uncertain = false,
): boolean {
	if (!options) {
		return true;
	}
	if (uncertain && (kind === 'song' || kind === 'video')) {
		return !!(options.hivePrivacyMusic || options.hivePrivacyVideos);
	}
	switch (kind) {
		case 'video':
			return !!options.hivePrivacyVideos;
		case 'movie':
		case 'episode':
			return !!options.hivePrivacyMoviesTv;
		case 'podcast':
			return !!options.hivePrivacyPodcasts;
		default:
			return !!options.hivePrivacyMusic;
	}
}
