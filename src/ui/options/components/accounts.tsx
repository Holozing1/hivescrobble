import { t } from '@/util/i18n';
import type HiveScrobbler from '@/core/scrobbler/hive/hive-scrobbler';
import type { ScrobblerLabel } from '@/core/object/scrobble-service';
import ScrobbleService from '@/core/object/scrobble-service';
import { Show, createMemo, createResource, onCleanup } from 'solid-js';
import styles from './components.module.scss';
import { debugLog } from '@/util/util';
import browser from 'webextension-polyfill';

/**
 * Component that allows the user to connect their Hive account via Keychain.
 */
export default function Accounts() {
	return (
		<>
			<h1>{t('optionsAccounts')}</h1>
			<ScrobblerDisplay label="Hive" />
		</>
	);
}

function ScrobblerDisplay(props: { label: ScrobblerLabel }) {
	const scrobbler = createMemo(() =>
		ScrobbleService.getScrobblerByLabel(props.label),
	);
	const [session, setSession] = createResource(() =>
		scrobbler()?.getSession(),
	);
	const [profileUrl, setProfileUrl] = createResource(() =>
		scrobbler()?.getProfileUrl(),
	);
	// Guest (Google) credential the auth-sync content script stores after a
	// Google login on scrobble.life. A guest's getSession() returns an EMPTY
	// sessionID (so the scrobbler still binds), so the Hive block keys on a
	// non-empty sessionID. The Hive and Google sections render independently,
	// so a graduated user (Hive account + linked Google) sees BOTH.
	const [guestAuth] = createResource(async () => {
		try {
			const d = await browser.storage.local.get('GuestAuth');
			return (
				(d?.GuestAuth as
					| { username: string | null; origin: string }
					| undefined) ?? null
			);
		} catch {
			return null;
		}
	});
	const hiveSession = () =>
		!session.error && session()?.sessionID ? session() : null;

	const onFocus = async () => {
		try {
			if (await scrobbler()?.isReadyForGrantAccess()) {
				await scrobbler()?.getSession();
				setSession.refetch();
				setProfileUrl.refetch();
			}
		} catch (err) {
			debugLog(
				`${scrobbler()?.getLabel()}: Error while fetching session`,
				'warn',
			);
			debugLog(err, 'warn');
		}
	};
	const onFocusWrapper = () => void onFocus();
	window.addEventListener('focus', onFocusWrapper);
	onCleanup(() => window.removeEventListener('focus', onFocusWrapper));

	return (
		<div role="group" aria-label={scrobbler()?.getLabel()}>
			<h2>{scrobbler()?.getLabel()}</h2>

			{/* Hive (Keychain) section */}
			<Show
				when={hiveSession()}
				fallback={
					<button
						class={styles.button}
						onClick={() =>
							void (async () => {
								// Keychain only injects into http/https pages, not extension
								// pages. Build a candidate list — active tab first, then any
								// other http/https tab — so a tab in an error state (Chrome
								// raises "Frame with ID 0 is showing error page" when
								// executeScript hits a failed-to-load tab) falls through to
								// the next candidate instead of failing the whole flow.
								const activeTabs = await browser.tabs.query({
									active: true,
									url: ['http://*/*', 'https://*/*'],
								});
								const otherTabs = await browser.tabs.query({
									url: ['http://*/*', 'https://*/*'],
								});
								const candidates = [
									...activeTabs,
									...otherTabs.filter(
										(t) =>
											!activeTabs.some(
												(a) => a.id === t.id,
											),
									),
								];

								// No usable tab — open scrobble.life and use that. Wait
								// briefly for it to start loading before attempting injection.
								if (candidates.length === 0) {
									const created = await browser.tabs.create({
										url: 'https://scrobble.life',
										active: true,
									});
									if (created.id) {
										await new Promise((r) =>
											setTimeout(r, 1500),
										);
										candidates.push(created);
									}
								}

								let lastErr: unknown = null;
								for (const tab of candidates) {
									if (!tab.id) {
										continue;
									}
									try {
										await (
											scrobbler() as HiveScrobbler
										).connect(tab.id);
										setSession.refetch();
										setProfileUrl.refetch();
										return;
									} catch (err) {
										lastErr = err;
										const msg =
											err instanceof Error
												? err.message
												: String(err);
										// Injection failures (error page, restricted URL, frame
										// gone) — try the next candidate. Anything else (Keychain
										// rejected, user closed popup, network) is real, surface
										// it and stop.
										//
										// 'non-structured-clonable' is Firefox refusing to clone
										// the injected script's result back across the MAIN-world
										// boundary. It says nothing about the tab the user picked,
										// so stopping on it was wrong: a user hit exactly this on
										// 2026-10-03 and got a dead end instead of the next
										// candidate. The relay now returns an explicit primitive
										// so it should not recur, but this stays as the belt —
										// an injection-shaped failure should never be terminal
										// while other tabs remain untried.
										if (
											msg.includes('error page') ||
											msg.includes('Cannot access') ||
											msg.includes('Frame with ID') ||
											msg.includes('No tab with id') ||
											msg.includes('non-structured-clonable')
										) {
											continue;
										}
										alert(`Connection failed: ${msg}`);
										return;
									}
								}
								alert(
									`Connection failed — every open tab refused script injection. Open https://scrobble.life or any music site in a fresh tab and try again.${
										lastErr instanceof Error
											? `\n\n(${lastErr.message})`
											: ''
									}`,
								);
							})()
						}
					>
						{t('hiveConnectWithKeychain')}
					</button>
				}
			>
				<p>
					{t(
						'accountsSignedInAs',
						hiveSession()?.sessionName || 'anonymous',
					)}
				</p>
				<div class={styles.buttonContainer}>
					<a
						class={styles.button}
						href={profileUrl.error ? '#' : profileUrl()}
						target="_blank"
						rel="noopener noreferrer"
					>
						{t('accountsProfile')}
					</a>
					<button
						class={styles.button}
						onClick={() =>
							void (async () => {
								await scrobbler()?.signOut();
								setSession.refetch();
								setProfileUrl.refetch();
							})()
						}
					>
						{t('accountsSignOut')}
					</button>
					<button
						class={styles.button}
						title="DEBUG: derive (or load cached) the privacy secret and show a hex preview"
						onClick={() =>
							void (async () => {
								// Reuse the same tab-finding pattern as Connect — privacy
								// derivation needs an http(s) tab to inject the MAIN-world relay.
								const tabs = await browser.tabs.query({});
								const candidates = tabs.filter(
									(t) =>
										t.id != null &&
										t.url &&
										/^https?:/.test(t.url),
								);
								if (candidates.length === 0) {
									alert(
										'No http(s) tab open — privacy derivation needs one to inject the Keychain relay. Open scrobble.life or any music site first.',
									);
									return;
								}
								let lastErr: unknown = null;
								for (const tab of candidates) {
									if (!tab.id) {
										continue;
									}
									try {
										const result = await (
											scrobbler() as HiveScrobbler
										).testPrivacySecret(tab.id);
										const lines = [
											`Secret (${result.cached ? 'cached' : 'fresh'}): ${result.hexPreview}`,
											`Blob length: ${result.blobLength} chars`,
											`Blob preview: ${result.blobPreview}`,
											`Encrypt → decrypt round-trip: ${result.roundTripOk ? '✅ OK' : '❌ FAILED'}`,
										];
										alert(lines.join('\n'));
										return;
									} catch (err) {
										lastErr = err;
										const msg =
											err instanceof Error
												? err.message
												: String(err);
										if (
											msg.includes('error page') ||
											msg.includes('Cannot access') ||
											msg.includes('Frame with ID') ||
											msg.includes('No tab with id')
										) {
											continue;
										}
										alert(
											`Privacy derivation failed: ${msg}`,
										);
										return;
									}
								}
								alert(
									`Privacy derivation failed — every open tab refused script injection.${
										lastErr instanceof Error
											? `\n\n(${lastErr.message})`
											: ''
									}`,
								);
							})()
						}
					>
						🔒 Test privacy secret
					</button>
				</div>
			</Show>

			{/* Google (guest) section — renders independently of Hive, so a
			    graduated user who has both sees both. */}
			<Show when={guestAuth()}>
				<p>
					{hiveSession()
						? 'Also linked with Google'
						: 'Signed in with Google'}
					<Show when={guestAuth()?.username}>
						{' '}
						as <strong>{guestAuth()?.username}</strong>
					</Show>
				</p>
				<Show when={!hiveSession()}>
					<p>
						Your scrobbles are saved to scrobble.life. Claim a free
						Hive account once you&apos;ve scrobbled enough to own
						your history on-chain.
					</p>
				</Show>
				<Show when={guestAuth()?.username}>
					<a
						class={styles.button}
						href={`${guestAuth()?.origin}/g/${encodeURIComponent(
							guestAuth()?.username ?? '',
						)}`}
						target="_blank"
						rel="noopener noreferrer"
					>
						{t('accountsProfile')}
					</a>
				</Show>
			</Show>
		</div>
	);
}
