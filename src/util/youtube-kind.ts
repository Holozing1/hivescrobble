const STRONG_NON_MUSIC_TITLE_PATTERNS: RegExp[] = [
	// Movie / TV trailers
	/\bofficial\s+trailer\b/i,
	/\bteaser\s+trailer\b/i,
	/\bfinal\s+trailer\b/i,
	/\b(red|green)\s+band\s+trailer\b/i,
	/\bfirst\s+look\s+trailer\b/i,
	/\bnew\s+trailer\b/i,
	/\bmovie\s+trailer\b/i,
	/\bextended\s+trailer\b/i,
	/\btv\s+spot\b/i,
	// Reactions, reviews, rankings
	/\breact(ing|s|ion)\s+to\b/i,
	/\btier\s+list\b/i,
	/\btop\s+\d+\s+(best|worst|greatest)\b/i,
	// Gaming — generic verbs
	/\blet'?s\s+play\b/i,
	/\bplaythrough\b/i,
	/\bwalkthrough\b/i,
	/\bspeedrun\b/i,
	/\bworld\s+record\b/i,
	/\bgameplay\s+(trailer|walkthrough|preview)\b/i,
	// Podcasts / interviews
	/\bpodcast\.?\s*#?\s*\d+\b/i,
	/\bfull\s+(podcast|episode|interview)\b/i,
	/\bjoe\s+rogan\s+experience\b/i,
	// Tutorials / explanations
	/\bhow\s+to\s+\w+/i,
	/\b(tutorial|deep\s+dive|breakdown|explained)\b/i,
	// Vlogs / lifestyle
	/\bday\s+in\s+the\s+life\b/i,
	/\bvlogmas\b/i,
	// Live / streaming
	/\b(live\s+stream|livestream|streaming\s+now)\b/i,
	// Documentaries / behind-the-scenes
	/\b(behind\s+the\s+scenes|making\s+of)\b/i,
	/\bfull\s+documentary\b/i,
	// Tech / unboxings
	/\b(unboxing|hands-on\s+review)\b/i,
];

// A game name or episode number can belong to an actual recording.
// Keep this single list shared by the classifier and the chapter guard.
const GAME_OR_EPISODE = [
	/\bcounter[- ]?strike\b/i,
	/\b(cs:?go|cs2)\b/i,
	/\bvalorant\b/i,
	/\bfortnite\b/i,
	/\bminecraft\b/i,
	/\bleague\s+of\s+legends\b/i,
	/\b(apex\s+legends|apex\s+gameplay)\b/i,
	/\bdota\s*2?\b/i,
	/\bcall\s+of\s+duty\b/i,
	/\b(cod\s+(warzone|mw\d+|black\s+ops))\b/i,
	/\boverwatch\s*2?\b/i,
	/\b(gta\s*[v\d]|grand\s+theft\s+auto)\b/i,
	/\bcyberpunk\s*2077\b/i,
	/\b(world\s+of\s+warcraft|wow\s+(raid|dungeon|pvp))\b/i,
	/\brocket\s+league\b/i,
	/\belden\s+ring\b/i,
	/\bzelda\b/i,
	/\bpokemon\b/i,
	/\bmario\s+(kart|party|odyssey)\b/i,
	/\bsmash\s+(bros|ultimate)\b/i,
	/\b(?:episode|ep)\.?\s*#?\s*\d+/i,
];

const MUSIC_CHANNEL_HINTS = [
	/\bvevo\b/i,
	/\s+-\s+topic$/i,
	/\brecords?$/i,
	/\bofficial\s+music$/i,
];

const MUSIC_TITLE_HINTS = [
	/\bofficial\s+music\s+video\b/i,
	/\bofficial\s+(audio|video|lyric\s+video)\b/i,
	/\b(lyric|lyrics)\s+video\b/i,
	/\bremix\b/i, // remixes are generally still music
];

export function looksLikeMusicSignal(
	title: string | null | undefined,
	channel: string | null | undefined,
): boolean {
	if (channel && MUSIC_CHANNEL_HINTS.some((re) => re.test(channel))) {
		return true;
	}
	if (title && MUSIC_TITLE_HINTS.some((re) => re.test(title))) {
		return true;
	}
	return false;
}

const NON_MUSIC_CHANNEL_PATTERNS: RegExp[] = [
	// Movie studios + aggregators
	/movieclips/i,
	/marvel\s*(entertainment|studios)?/i,
	/warner\s+bros/i,
	/sony\s+pictures/i,
	/universal\s+pictures/i,
	/20th\s+century/i,
	/paramount\s+pictures/i,
	/lionsgate/i,
	/disney(\s|$)/i,
	/pixar/i,
	/apple\s+tv/i,
	/amazon\s+mgm/i,
	/rotten\s+tomatoes/i,
	/ign\s+movies/i,
	/fandango/i,
	/kinocheck/i,
	/netflix/i,
	/\bhbo\b/i,
	/hulu/i,
	/\ba24\b/i,
	// Late-night / talk shows. Add by show name; their official YouTube
	// uploads use these channel names exactly. Without these patterns, a
	// 10-min Late Show clip with a "Trump: ... | When ... | Don't ..." title
	// got misparsed as song "Trump — I Don't Think About Anybody".
	/\blate\s+show\b/i,
	/\btonight\s+show\b/i,
	/\bdaily\s+show\b/i,
	/\bsaturday\s+night\s+live\b/i,
	/\bsnl\b/i,
	/\blate\s+late\s+show\b/i,
	/\bjimmy\s+(kimmel|fallon)\b/i,
	/\bjames\s+corden\b/i,
	/\bconan\s+o'?brien\b/i,
	/\bstephen\s+colbert\b/i,
	/\bseth\s+meyers\b/i,
	/\btrevor\s+noah\b/i,
	/\bjohn\s+oliver\b/i,
	/\blast\s+week\s+tonight\b/i,
	// Common non-music patterns in channel names
	/\bgaming\b/i,
	/\bplays\b/i,
	/\bgameplay\b/i,
	/\bpodcast\b/i,
	/\bnews\b/i,
	/\btech\b/i,
	/\breviews?\b/i,
];

const WEAK_NON_MUSIC_TITLE_KEYWORDS =
	/\b(trailer|teaser|review|reviewing|interview|podcast|vlog|reaction|gameplay|highlights?|montage)\b/i;

// Pipes occur in both talk-show segments and multilingual music titles.
const MULTI_PIPE_TITLE = /(?:\s\|\s.+){2,}/;

function videoSignals(title: string, channel: string) {
	const hardNegative = STRONG_NON_MUSIC_TITLE_PATTERNS.some((re) =>
		re.test(title),
	);
	const gameOrEpisode = GAME_OR_EPISODE.some((re) => re.test(title));
	const channelMatch =
		WEAK_NON_MUSIC_TITLE_KEYWORDS.test(title) &&
		NON_MUSIC_CHANNEL_PATTERNS.some((re) => re.test(channel));
	return {
		hardNegative,
		gameOrEpisode,
		negative: hardNegative || gameOrEpisode || channelMatch,
	};
}

export function looksLikeNonMusicVideo(
	title: string | null,
	channel: string | null,
): boolean {
	return videoSignals(title ?? '', channel ?? '').negative;
}

// Keep the original non-music and channel tests for chapter splitting.
// An OST or song in a series can be music without being a multi-track album.
const SPOKEN_OR_GAMEPLAY =
	/\b(?:reactions?|react(?:s|ing)?\s+to|podcasts?|interviews?|tutorials?|gameplay|playthrough|walkthrough|speedrun|let'?s play|trailers?|unboxing|documentary|behind the scenes|making of|review(?:ing)?|tier list|full episode|vlog|highlights?|explained|live stream|livestream)\b/i;
const RECORDING =
	/\b(?:official (?:music video|audio|(?:live|lyrics?|performance) video)|lyrics? video|music video|full (?:video )?song|original mix|extended (?:mix|version)|radio edit|mashup|acoustic version|mtv unplugged|live (?:session|performance)|slowed\s*(?:\+|&|and)?\s*reverb|v[ií]deo(?:clip)? (?:musical )?of{1,2}icial|clip officiel|vidéo officielle|audio oficial|v[ií]deo de letras|offizielles musikvideo)\b|公式(?:ミュージックビデオ|MV)|官方(?:音樂錄影帶|音乐视频|MV)|뮤직비디오/iu;
const SUPPORT =
	/\b(?:lyrics?|letra|ao vivo|en vivo|remix|concert|unplugged|instrumental|ost|soundtrack|dj set|live (?:at|from|in)|feat\.?|ft\.?)\b/i;
const MUSIC_CHANNEL =
	/(?:vevo$|(?:^|\s)(?:music|lyrics|records|recordings|m[uú]sica)$)/i;
type YouTubeEvidence = {
	title: string;
	channel: string;
	duration: number | null;
	category: 'pending' | 'unknown' | 'music' | 'other';
	recognised: boolean | null;
};

export function classifyYouTube({
	title,
	channel,
	duration,
	category,
	recognised,
}: YouTubeEvidence) {
	const { negative, gameOrEpisode, hardNegative } = videoSignals(
		title,
		channel,
	);
	const traditionalHint = looksLikeMusicSignal(title, channel);
	const long = duration != null && duration > 8 * 60;
	const pipes = MULTI_PIPE_TITLE.test(title);
	const music = category === 'music';
	const knownVideo = category === 'other';
	const recording = RECORDING.test(title);
	const support = SUPPORT.test(title);
	const musicChannel =
		MUSIC_CHANNEL.test(channel) ||
		MUSIC_CHANNEL_HINTS.some((re) => re.test(channel));

	// Music recognition can come from background audio in a reaction or trailer.
	// A game name or episode number alone is weaker than a matching recording.
	const backedByRecording = recording || (support && (music || recognised));
	// A real song title can itself start with "How to". Require a named
	// artist, a recording format and independent recognition in this case.
	const namedSong =
		music &&
		recognised &&
		recording &&
		/\s[-–—]\s+how to\b/i.test(title) &&
		!/\b(?:tutorial|lesson|play guitar|breakdown)\b/i.test(title);
	const exception =
		namedSong || (gameOrEpisode && !hardNegative && backedByRecording);
	let isVideo: boolean;
	if (SPOKEN_OR_GAMEPLAY.test(title) || (negative && !exception)) {
		isVideo = true;
	} else if (recognised) {
		isVideo = false;
	} else if (knownVideo) {
		// Respect an explicit non-music category unless it conflicts with
		// both a named recording format and a music channel.
		isVideo = !(recording && musicChannel);
	} else if (
		recording ||
		traditionalHint ||
		(support && (music || musicChannel))
	) {
		isVideo = false;
	} else if (category === 'unknown') {
		isVideo = !musicChannel;
	} else {
		// Duration alone should not veto a song in the Music category.
		isVideo = pipes || (long && !(music && duration <= 15 * 60));
	}

	// Use the stricter of the two privacy settings on changed decisions or
	// unresolved evidence. This bit is internal and never goes on Hive.
	const previous =
		negative ||
		(!recognised &&
			(knownVideo ||
				category === 'unknown' ||
				((long || pipes) && !traditionalHint)));
	const uncertain =
		!title ||
		category === 'pending' ||
		previous !== isVideo ||
		(category === 'unknown' && !recognised) ||
		(isVideo && (recording || !!recognised)) ||
		(!isVideo && !music && !recognised) ||
		(recognised == null && !recording && !negative && !music);
	return { isVideo, uncertain };
}
