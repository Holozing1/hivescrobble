import type { ArtistTrackInfo, TrackInfoWithAlbum } from '@/core/types';

import {
	classifyYouTube,
	looksLikeMusicSignal,
	looksLikeNonMusicVideo,
} from '@/util/youtube-kind';

/**
 * Quick links to debug and test the connector:
 *
 * https://www.youtube.com/watch?v=WA3hL4hDx9c - auto-generated music video
 * The connector should get info via `getTrackInfoFromDescription` function
 *
 * https://www.youtube.com/watch?v=eYLbteOm42k - video with chapters available
 * The connector should get info via `getTrackInfoFromChapters` function
 *
 * https://www.youtube.com/watch?v=mHnC_vELJsk - regular video
 * The connector should get info via `getTrackInfoFromTitle` function
 */

/**
 * CSS selector of video element. It's common for both players.
 */
const videoSelector = '.html5-main-video';

const chapterNameSelector = '.html5-video-player .ytp-chapter-title-content';
const videoTitleSelector = [
	'.html5-video-player .ytp-title-link',
	'.slim-video-information-title .yt-core-attributed-string',
];
const channelNameSelector = [
	'#top-row .ytd-channel-name a',
	'.slim-owner-channel-name .yt-core-attributed-string',
];
const videoDescriptionSelector = [
	'#description.ytd-expandable-video-description-body-renderer',
	'#meta-contents #description',
	'.crawler-full-description',
];

// Dummy category indicates an actual category is being fetched
const categoryPending = 'YT_DUMMY_CATEGORY_PENDING';
// Fallback value in case when we cannot fetch a category.
const categoryUnknown = 'YT_DUMMY_CATEGORY_UNKNOWN';

const categoryMusic = 'Music';
const categoryEntertainment = 'Entertainment';

/**
 * Array of categories allowed to be scrobbled.
 */
const allowedCategories: string[] = [];

/**
 * "Video Id=Category" map.
 */
const categoryCache = new Map<string, string>();

/**
 * Wether we should only scrobble music recognised by YouTube Music
 */
let scrobbleMusicRecognisedOnly = false;
// When YT Music doesn't recognise a video as music, treat it as a video
// scrobble (kind=video) instead of blocking. Off → legacy block-only.
let scrobbleNonMusicVideos = true;

/**
 * Wether the Youtube Music track info getter is enabled
 */
let getTrackInfoFromYtMusicEnabled = false;

// Always consult YouTube Music's recognition (videoDetails.musicVideoType)
// for the music-vs-video decision in isVideo(), independent of the track-info
// getter flag above. This is the authoritative "is this a music recording?"
// signal — YouTube's own Content-ID match — and it fires even for re-uploads
// on non-VEVO channels (the case heuristics miss most). On by default; the
// per-video lookup is cached. Track-info *extraction* stays gated by the flag
// above (kept conservative — only OMV-typed videos yield a title/artist).
const classifyWithYtMusic = true;

let currentVideoDescription: string | null = null;
let artistTrackFromDescription: TrackInfoWithAlbum | null = null;

const getTrackInfoFromYoutubeMusicCache: {
	[videoId: string]: {
		done?: boolean;
		recognisedByYtMusic?: boolean;
		/**
		 * The lookup never produced an answer (network/permission failure).
		 * Distinct from `recognisedByYtMusic: false`, which means YouTube
		 * Music actively answered "this isn't music". Callers must treat a
		 * failed lookup as "no signal", never as a negative result.
		 */
		lookupFailed?: boolean;
		videoId?: string | null;
		currentTrackInfo?: { artist?: string; track?: string };
	};
} = {};

interface YtMusicPlayerResponse {
	videoDetails?: {
		musicVideoType?: string;
		author?: string;
		title?: string;
	};
}

const trackInfoGetters: (() =>
	| ArtistTrackInfo
	| null
	| undefined
	| Record<string, never>
	| TrackInfoWithAlbum)[] = [
	getTrackInfoFromChapters,
	getTrackInfoFromYoutubeMusic,
	getTrackInfoFromDescription,
	getTrackInfoFromTitle,
];

readConnectorOptions();
setupEventListener();

Connector.playerSelector = ['#content', '#player'];

Connector.scrobbleInfoLocationSelector = '#primary #title.ytd-watch-metadata';
Connector.scrobbleInfoStyle = {
	...Connector.scrobbleInfoStyle,
	fontSize: '1.17em',
	fontWeight: '700',
};

Connector.loveButtonSelector =
	'ytd-watch-metadata like-button-view-model button[aria-pressed="false"]';

Connector.unloveButtonSelector =
	'ytd-watch-metadata like-button-view-model button[aria-pressed="true"]';

Connector.getChannelId = () =>
	new URL(
		(
			Util.queryElements([
				'#upload-info .ytd-channel-name .yt-simple-endpoint',
				'.slim-owner-icon-and-title',
			]) as NodeListOf<HTMLAnchorElement>
		)?.[0]?.href ?? 'https://youtube.com/',
	).pathname.slice(1);

Connector.channelLabelSelector = [
	'#primary #title+#top-row ytd-channel-name .yt-formatted-string',
	'.slim-owner-icon-and-title .yt-core-attributed-string',
];

Connector.getTrackInfo = () => {
	const trackInfo: TrackInfoWithAlbum = {};

	if (getTrackInfoFromYtMusicEnabled) {
		const videoId = getVideoId();
		if (!getTrackInfoFromYoutubeMusicCache[videoId ?? '']) {
			// start loading getTrackInfoFromYoutubeMusic
			getTrackInfoFromYoutubeMusic();

			// wait for getTrackInfoFromYoutubeMusic to finish
			return trackInfo;
		}
	}

	for (const getter of trackInfoGetters) {
		const currentTrackInfo = getter();
		if (!currentTrackInfo) {
			continue;
		}

		if (!trackInfo.artist) {
			trackInfo.artist = currentTrackInfo.artist;
		}

		if (!trackInfo.track) {
			trackInfo.track = currentTrackInfo.track;
		}

		if (!trackInfo.album && 'album' in currentTrackInfo) {
			trackInfo.album = currentTrackInfo.album;
		}

		if (!Util.isArtistTrackEmpty(trackInfo)) {
			break;
		}
	}

	return trackInfo;
};

Connector.getTimeInfo = () => {
	const videoElement = document.querySelector(
		videoSelector,
	) as HTMLVideoElement;
	// The <video> clock covers the WHOLE video, so it is meaningless when each
	// chapter is its own track — but for navigation chapters it is exactly
	// right. Withholding it whenever chapters merely existed left
	// web-scrobbler with no duration and no position for the entire video,
	// which is why chaptered videos scrobbled with percent_played = 0 and
	// without a real playback threshold to gate on.
	if (
		videoElement &&
		!(areChaptersAvailable() && chaptersAreSeparateTracks())
	) {
		let { currentTime, duration, playbackRate } = videoElement;

		currentTime /= playbackRate;
		duration /= playbackRate;

		return { currentTime, duration };
	}

	return null;
};

Connector.isPlaying = () => {
	return Util.hasElementClass('.html5-video-player', 'playing-mode');
};

Connector.getOriginUrl = () => {
	const videoId = getVideoId();

	return `https://youtu.be/${videoId}`;
};

function getCurrentVideoDurationSec(): number | null {
	const v = document.querySelector(videoSelector) as HTMLVideoElement | null;
	if (!v || !isFinite(v.duration) || v.duration <= 0) {
		return null;
	}
	return v.duration / (v.playbackRate || 1);
}

function getCurrentVideoTitle(): string | null {
	const el = (
		Util.queryElements(videoTitleSelector) as NodeListOf<HTMLElement>
	)?.[0];
	return el?.textContent?.trim() || null;
}

function getCurrentChannelName(): string | null {
	const el = (
		Util.queryElements(channelNameSelector) as NodeListOf<HTMLElement>
	)?.[0];
	return el?.textContent?.trim() || null;
}

// Read the unfiltered title. The metadata filter later removes clues such
// as "Official Music Video". Chapter splitting still has its own stricter gate.
Connector.getMediaClassification = () => {
	getTrackInfoFromYoutubeMusic();
	const info = getTrackInfoFromYoutubeMusicCache[getVideoId() ?? ''];
	const category = getVideoCategory();
	return classifyYouTube({
		title: getCurrentVideoTitle() ?? '',
		channel: getCurrentChannelName() ?? '',
		duration: getCurrentVideoDurationSec(),
		category:
			category == null || category === categoryPending
				? 'pending'
				: category === categoryUnknown
					? 'unknown'
					: category === categoryMusic
						? 'music'
						: 'other',
		recognised:
			info?.done && !info.lookupFailed
				? !!info.recognisedByYtMusic
				: null,
	});
};

Connector.getTrackArt = () => {
	const videoId = getVideoId();
	return videoId
		? `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`
		: null;
};

Connector.getUniqueID = () => {
	// Only let chapters dissolve the video's identity when they genuinely are
	// separate tracks (album / live set / DJ mix). For navigation chapters the
	// whole video is ONE item and the video id is its stable identity.
	//
	// Returning null whenever chapters merely EXIST made identity depend on
	// areChaptersAvailable(), which is DOM-timing dependent — the chapter
	// overlay text and the lazily-rendered macro-marker list it cross-checks
	// both come and go during playback. Identity therefore oscillated between
	// the video id and null, and every flip looked like a brand-new song, so
	// one chaptered video scrobbled 3+ times in a single sitting.
	if (areChaptersAvailable() && chaptersAreSeparateTracks()) {
		return null;
	}

	return getVideoId();
};

Connector.scrobblingDisallowedReason = () => {
	if (document.querySelector('.ad-showing')) {
		return 'IsAd';
	}

	// Workaround to prevent scrobbling the video opened in a background tab.
	if (!isVideoStartedPlaying()) {
		return 'Other';
	}

	if (scrobbleMusicRecognisedOnly) {
		const videoId = getVideoId();
		const ytMusicCache = getTrackInfoFromYoutubeMusicCache[videoId ?? ''];

		if (!ytMusicCache) {
			// start loading getTrackInfoFromYoutubeMusic
			getTrackInfoFromYoutubeMusic();
			return 'IsLoading';
		}

		if (!ytMusicCache.done) {
			// not done loading yet
			return 'IsLoading';
		}

		// A failed lookup is not a "no" — fall through and let the category
		// and title heuristics decide. Blocking here would mute every
		// scrobble whenever the lookup is unreachable, with a popup message
		// blaming YouTube Music for something it was never asked.
		if (!ytMusicCache.recognisedByYtMusic && !ytMusicCache.lookupFailed) {
			const category = getVideoCategory();

			// Category is still resolving. Report that rather than blocking
			// on a signal we don't have yet — the fetch always settles, so
			// this clears on a later state change.
			if (category == null || category === categoryPending) {
				return 'IsLoading';
			}

			// YouTube's own "Music" category is signal enough on its own.
			// YT Music's catalogue misses indie, live and personal-channel
			// uploads, and no setting rescued those, so never block them.
			//
			// Otherwise the video isn't music by either signal. If
			// scrobbleNonMusicVideos is on, fall through — the classifier
			// returns true for non-music categories, so the hive scrobbler
			// will tag it as kind=video and it'll land in the videos history
			// instead of polluting the music feed.
			if (category !== categoryMusic && !scrobbleNonMusicVideos) {
				return 'NotOnYouTubeMusic';
			}
		}
	}

	return isVideoCategoryAllowed() ? null : 'ForbiddenYouTubeCategory';
};

Connector.applyFilter(
	MetadataFilter.createYouTubeFilter().append({
		artist: [removeLtrRtlChars, removeNumericPrefix],
		track: [removeLtrRtlChars, removeNumericPrefix, removeQualitySuffix],
	}),
);

function setupEventListener() {
	document
		.querySelector(videoSelector)
		?.addEventListener('timeupdate', Connector.onStateChanged);
}

function areChaptersAvailable() {
	const text = Util.getTextFromSelectors(chapterNameSelector);

	// SponsorBlock extension hijacks chapter element. Ignore it.
	if (
		document.querySelector(
			'.ytp-chapter-title-content.sponsorBlock-segment-title',
		)
	) {
		return false;
	}

	if (text) {
		// YouTube introduced putting text into the current chapter element for
		// referring users to the timeline ("In this video"). hard to check for
		// because that text gets translated, we can however check if the
		// description has a chapter like that, if not it's not a real chapter
		if (
			!document.querySelector(
				`.ytd-watch-metadata ytd-macro-markers-list-item-renderer #details:has([title="${CSS.escape(text)}"]):has(#time)`,
			)
		) {
			return false;
		}
	}

	// Return the text if no sponsorblock text.
	return text;
}

function getVideoId() {
	/*
	 * ytd-watch-flexy element contains ID of a first played video
	 * if the miniplayer is visible, so we should check
	 * if URL of a current video in miniplayer is accessible.
	 */
	const miniPlayerVideoUrl = Util.getAttrFromSelectors(
		'ytd-miniplayer[active] [selected] a',
		'href',
	);
	if (miniPlayerVideoUrl) {
		return Util.getYtVideoIdFromUrl(miniPlayerVideoUrl);
	}

	const videoIDDesktop = Util.getAttrFromSelectors(
		'ytd-watch-flexy',
		'video-id',
	);
	if (videoIDDesktop) {
		return videoIDDesktop;
	}

	// as a fallback on mobile, try to get the video ID from the URL
	const videoIDMobile = new URLSearchParams(window.location.search).get('v');
	return videoIDMobile;
}

function getVideoCategory() {
	const videoId = getVideoId();

	if (!videoId) {
		return null;
	}

	if (categoryCache.has(videoId)) {
		return categoryCache.get(videoId);
	}

	/*
	 * Add dummy category for videoId to prevent
	 * fetching category multiple times.
	 */
	categoryCache.set(videoId, categoryPending);

	fetchCategoryName(videoId)
		.then((category) => {
			Util.debugLog(`Fetched category for ${videoId}: ${category}`);
			categoryCache.set(videoId, category);
		})
		.catch((err) => {
			Util.debugLog(
				`Failed to fetch category for ${videoId}: ${err}`,
				'warn',
			);
			categoryCache.set(videoId, categoryUnknown);
		});

	return null;
}

async function fetchCategoryName(videoId: string) {
	/*
	 * We cannot use `location.href`, since it could miss the video URL
	 * in case when YouTube mini player is visible.
	 */
	const videoUrl = `${location.origin}/watch?v=${videoId}`;

	try {
		/*
		 * Category info is not available via DOM API, so we should search it
		 * in a page source.
		 *
		 * But we cannot use `document.documentElement.outerHtml`, since it
		 * is not updated on video change.
		 */
		const response = await fetch(videoUrl);
		const rawHtml = await response.text();

		const categoryMatch = rawHtml.match(/"category":"(.+?)"/);
		if (categoryMatch !== null) {
			return categoryMatch[1];
		}
	} catch {
		// Do nothing
	}

	return categoryUnknown;
}

/**
 * Asynchronously read connector options.
 */
async function readConnectorOptions() {
	if (await Util.getOption('YouTube', 'scrobbleMusicOnly')) {
		allowedCategories.push(categoryMusic);
	}
	if (await Util.getOption('YouTube', 'scrobbleEntertainmentOnly')) {
		allowedCategories.push(categoryEntertainment);
	}
	Util.debugLog(`Allowed categories: ${allowedCategories.join(', ')}`);

	if (await Util.getOption('YouTube', 'scrobbleMusicRecognisedOnly')) {
		scrobbleMusicRecognisedOnly = true;
		Util.debugLog('Only scrobbling when recognised by YouTube Music');
	}

	// User can disable the non-music → kind=video routing. Defaults to true
	// (option lives in DEFAULT_CONNECTOR_OPTIONS); reading the actual stored
	// value here lets opt-outs take effect.
	scrobbleNonMusicVideos = Boolean(
		await Util.getOption('YouTube', 'scrobbleNonMusicVideos'),
	);
	Util.debugLog(
		scrobbleNonMusicVideos
			? 'Non-music YouTube videos will be scrobbled as kind=video'
			: 'Non-music YouTube videos will be ignored',
	);

	if (await Util.getOption('YouTube', 'enableGetTrackInfoFromYtMusic')) {
		getTrackInfoFromYtMusicEnabled = true;
		Util.debugLog('Get track info from YouTube Music enabled');
	}
}

function getVideoDescription() {
	return Util.getTextFromSelectors(videoDescriptionSelector)?.trim() ?? null;
}

function getTrackInfoFromDescription() {
	const description = getVideoDescription();
	if (currentVideoDescription === description) {
		return artistTrackFromDescription;
	}

	currentVideoDescription = description;
	artistTrackFromDescription = Util.parseYtVideoDescription(description);

	return artistTrackFromDescription;
}

function getTrackInfoFromYoutubeMusic():
	| ArtistTrackInfo
	| Record<string, never>
	| undefined {
	// Skip only if NEITHER the track-info getter, the recognised-only gate,
	// NOR the classification use needs it. classifyWithYtMusic keeps the
	// recognition fetch running (to populate recognisedByYtMusic for
	// isVideo) even when the track-info getter flag is off.
	if (
		!getTrackInfoFromYtMusicEnabled &&
		!scrobbleMusicRecognisedOnly &&
		!classifyWithYtMusic
	) {
		return {};
	}

	const videoId = getVideoId();

	if (!getTrackInfoFromYoutubeMusicCache[videoId ?? '']) {
		getTrackInfoFromYoutubeMusicCache[videoId ?? ''] = {
			videoId: null,
			done: false,
			currentTrackInfo: {},
		};
	} else {
		if (!getTrackInfoFromYtMusicEnabled) {
			// this means that only scrobbleMusicRecognisedOnly is enabled,
			// therefore only the cache is used and we return {} for the
			// actual getter
			return {};
		}

		if (getTrackInfoFromYoutubeMusicCache[videoId ?? ''].done) {
			// already ran!
			return getTrackInfoFromYoutubeMusicCache[videoId ?? '']
				.currentTrackInfo;
		}
		// still running, lets be patient
		return {};
	}

	const body = JSON.stringify({
		context: {
			client: {
				// parameters are needed, you get a 400 if you omit these
				// specific values are just what I got when doing a request
				// using firefox
				clientName: 'WEB_REMIX',
				clientVersion: '1.20221212.01.00',
			},
		},
		captionParams: {},
		videoId,
	});

	// This request MUST go through the service worker. Under Manifest V3 a
	// cross-origin fetch made directly from a content script is subject to
	// page CORS, and Firefox sends the extension's own origin
	// (moz-extension://...) rather than the page's — which
	// music.youtube.com rejects outright with a 403. That made every lookup
	// fail on Firefox, and every YouTube scrobble get blocked as "not
	// recognised as music". The service worker's request is covered by
	// host_permissions instead, so it behaves identically on both browsers.
	Util.fetchFromServiceWorker(
		'https://music.youtube.com/youtubei/v1/player',
		'json',
		{
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
			},
			body,
		},
	)
		.then((response) => {
			if (!response.ok) {
				throw new Error('YouTube Music player request failed');
			}

			const videoInfo = response.content as YtMusicPlayerResponse;

			getTrackInfoFromYoutubeMusicCache[videoId ?? ''] = {
				done: true,

				recognisedByYtMusic:
					videoInfo.videoDetails?.musicVideoType?.startsWith(
						'MUSIC_VIDEO_',
					) || false,
			};

			// if videoDetails is not MUSIC_VIDEO_TYPE_OMV, it seems like it's
			// not something youtube music actually knows, so it usually gives
			// wrong results, so we only return if it is that musicVideoType
			if (
				videoInfo.videoDetails?.musicVideoType ===
				'MUSIC_VIDEO_TYPE_OMV'
			) {
				getTrackInfoFromYoutubeMusicCache[
					videoId ?? ''
				].currentTrackInfo = {
					artist: videoInfo.videoDetails.author,

					track: videoInfo.videoDetails.title,
				};
			}
		})
		.catch((err) => {
			Util.debugLog(
				`Failed to fetch youtube music data for ${videoId}: ${err}`,
				'warn',
			);
			// Fail OPEN. A lookup that never answered is not evidence that
			// the video isn't music, so it must not be recorded as a "no" —
			// callers key off `lookupFailed` and fall back to the category
			// and title heuristics instead of blocking the scrobble.
			getTrackInfoFromYoutubeMusicCache[videoId ?? ''] = {
				done: true,
				recognisedByYtMusic: false,
				lookupFailed: true,
			};
		});
}

// Chapter names that are song *sections* rather than separate tracks.
// On a music video with structural chapters (Verse 1 / Pre-Chorus /
// Chorus / Bridge / Outro), the chapter getter would otherwise treat
// each as its own track and scrobble e.g. "Vicetone — Chorus" instead
// of "Vicetone — Nevada". Falling through to the title-based getter
// recovers the real track name.
const SONG_SECTION_NAMES =
	/^(intro|pre[-\s]?intro|verse(\s*\d+)?|pre[-\s]?chorus|chorus(\s*\d+)?|hook|drop|build([-\s]?up)?|breakdown|bridge|interlude|outro|coda|refrain|ad[-\s]?lib|instrumental|solo)$/i;

// Strong positive: title contains an explicit album / live / mix / set
// keyword. These almost always mean "this video is a compilation; each
// chapter is its own track."
const ALBUM_LIKE_TITLE =
	/(?:\bfull\s+album\b|\bthe\s+album\b|\bcomplete\s+album\b|\blive\s+(?:at|in|from|@)\b|\bconcert\b|\blive\s+(?:set|show|recording)\b|\bdj\s+set\b|\bfull\s+set\b|\bsetlist\b|\bmix(?:tape)?\b|\btracklist\b)/i;

/**
 * Decide whether the video's chapters represent *separate tracks* (an
 * album / live set / DJ mix) or *navigation markers within a single
 * piece of content* (a music video with sections, a movie with acts,
 * a tutorial with steps).
 *
 * Conservative default — only treats chapters as tracks when at least
 * one positive music-compilation signal fires. Otherwise the caller
 * falls through to the title-based getter, so the WHOLE video
 * scrobbles as one track and chapter transitions don't re-trigger.
 *
 * Fixes the dudeontheweb-reported bug where each chapter of a
 * chaptered video (e.g. a movie or tutorial) was firing a Keychain
 * prompt + notification.
 */
function chaptersLookLikeTracks(): boolean {
	const title = getCurrentVideoTitle();
	const channel = getCurrentChannelName();
	const duration = getCurrentVideoDurationSec();
	const category = getVideoCategory();

	// Strong NEGATIVES — bail out fast.
	if (looksLikeNonMusicVideo(title, channel)) {
		return false;
	}
	if (
		category != null &&
		category !== categoryPending &&
		category !== categoryMusic
	) {
		return false;
	}

	// Strong POSITIVES — title literally says "album" / "live" / "set" / "mix".
	if (title && ALBUM_LIKE_TITLE.test(title)) {
		return true;
	}

	// Duration gate: an "album" or "concert" worth chaptering is
	// almost always at least ~15 minutes. Anything shorter is much
	// more likely to be a single song with section markers OR a
	// regular video with navigation chapters.
	if (duration == null || duration < 15 * 60) {
		return false;
	}

	// Long video + recognisable music channel/title pattern = album.
	// (vevo / -topic / official music video, etc.)
	if (looksLikeMusicSignal(title, channel)) {
		return true;
	}

	// Long video + explicit YouTube "Music" category — treat as album
	// only when we've confirmed the category fetched (categoryPending
	// is a stub set before the fetch lands).
	if (category === categoryMusic) {
		return true;
	}

	// Default: chapters are navigation markers, not separate tracks.
	return false;
}

// chaptersLookLikeTracks() walks the DOM and runs several regexes, and it is
// consulted from getTimeInfo(), which fires on every `timeupdate`. Cache the
// verdict per video to keep that cheap — and, more importantly, so the answer
// cannot change mid-video as lazily-rendered DOM appears. An unstable verdict
// is what let a single video's identity oscillate and scrobble repeatedly.
let chaptersAsTracksCache: { videoId: string; verdict: boolean } | null = null;

/**
 * Cached `chaptersLookLikeTracks()`.
 *
 * Only caches once the category lookup has settled: while it is pending the
 * verdict can still change, and freezing the pending answer would misfile an
 * album as a navigation-chaptered video.
 */
function chaptersAreSeparateTracks(): boolean {
	const videoId = getVideoId();
	if (!videoId) {
		return false;
	}

	if (chaptersAsTracksCache?.videoId === videoId) {
		return chaptersAsTracksCache.verdict;
	}

	const verdict = chaptersLookLikeTracks();
	if (getVideoCategory() !== categoryPending) {
		chaptersAsTracksCache = { videoId, verdict };
	}
	return verdict;
}

function getTrackInfoFromChapters() {
	// Short circuit if chapters not available — also dodges SponsorBlock
	// hijacking the chapter element.
	if (!areChaptersAvailable()) {
		return {
			artist: null,
			track: null,
		};
	}

	// Gate: only treat chapters as separate tracks when the video
	// looks like an album / live set / DJ mix. Otherwise the chapters
	// are navigation markers and we scrobble the whole video as one
	// track via the title-based getter (no per-chapter notifications,
	// no per-chapter Keychain prompts).
	if (!chaptersAreSeparateTracks()) {
		return { artist: null, track: null };
	}

	const chapterName = Util.getTextFromSelectors(chapterNameSelector);
	// Belt-and-braces: even on a confirmed album video, a single
	// chapter labelled "Intro" / "Outro" / "Bridge" is still a section
	// label, not a track. Fall through.
	if (chapterName && SONG_SECTION_NAMES.test(chapterName.trim())) {
		return { artist: null, track: null };
	}

	const artistTrack = Util.processYtVideoTitle(chapterName);
	if (!artistTrack.track) {
		artistTrack.track = chapterName;
	}
	return artistTrack;
}

function getTrackInfoFromTitle(): ArtistTrackInfo {
	let { artist, track } = Util.processYtVideoTitle(
		Util.getTextFromSelectors(videoTitleSelector),
	);
	if (!artist) {
		artist = Util.getTextFromSelectors(channelNameSelector);
	}

	return { artist, track };
}

function removeQualitySuffix(text: string) {
	return MetadataFilter.filterWithFilterRules(text, [
		// (4K), (8K), (2K), (1K)
		{ source: /\(\s*\d[kK]\s*\)/g, target: '' },
		// (2160p), (1440p), (1080p), (720p), (480p), (360p), (240p), (144p)
		{ source: /\(\s*\d{3,4}p\s*\)/gi, target: '' },
		// trailing whitespace left behind
		{ source: /\s{2,}/g, target: ' ' },
		{ source: /\s+$/, target: '' },
	]);
}

function removeLtrRtlChars(text: string) {
	return MetadataFilter.filterWithFilterRules(text, [
		{ source: /\u200e/g, target: '' },
		{ source: /\u200f/g, target: '' },
	]);
}

function removeNumericPrefix(text: string) {
	return MetadataFilter.filterWithFilterRules(text, [
		// `NN.` or `NN)`
		{ source: /^\d{1,2}[.)]\s?/, target: '' },
		/*
		 * `(NN).` Ref: https://www.youtube.com/watch?v=KyabZRQeQgk
		 * NOTE Initial tracklist format is (NN)  dd:dd  Artist - Track
		 * YouTube adds a dot symbol after the numeric prefix.
		 */
		{ source: /^\(\d{1,2}\)\./, target: '' },
	]);
}

function isVideoStartedPlaying() {
	const videoElement = document.querySelector(
		videoSelector,
	) as HTMLVideoElement;
	return videoElement && videoElement.currentTime > 0;
}

function isVideoCategoryAllowed() {
	if (allowedCategories.length === 0) {
		return true;
	}

	const videoCategory = getVideoCategory();
	if (!videoCategory) {
		return false;
	}

	return (
		allowedCategories.includes(videoCategory) ||
		videoCategory === categoryUnknown
	);
}
