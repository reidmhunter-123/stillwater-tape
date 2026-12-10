export interface SpotifyPlaylistItem {
  id: string;
  name: string;
  uri: string;
  trackCount: number;
}

export interface SpotifyPlayerSnapshot {
  connected: boolean;
  connecting: boolean;
  deviceReady: boolean;
  playing: boolean;
  trackName: string;
  artistName: string;
  error: string;
  playlists: SpotifyPlaylistItem[];
}

interface StoredSpotifyAuth {
  clientId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

interface SpotifyWebPlaybackState {
  paused: boolean;
  track_window?: {
    current_track?: {
      name: string;
      artists: { name: string }[];
    };
  };
}

interface SpotifySDKPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  togglePlay(): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  nextTrack(): Promise<void>;
  previousTrack(): Promise<void>;
  setVolume(volume: number): Promise<void>;
  activateElement?(): Promise<void>;
  addListener(event: string, cb: (payload: unknown) => void): void;
}

declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: {
      Player: new (opts: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
      }) => SpotifySDKPlayer;
    };
  }
}

const AUTH_STORAGE_KEY = 'stillwater_spotify_auth_v1';
const CLIENT_ID_STORAGE_KEY = 'stillwater_spotify_client_id_v1';
const VERIFIER_STORAGE_KEY = 'stillwater_spotify_pkce_verifier';

const SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-modify-playback-state',
  'user-read-playback-state',
  'playlist-read-private',
  'playlist-read-collaborative',
].join(' ');

function base64UrlEncode(bytes: Uint8Array): string {
  let str = '';
  for (let i = 0; i < bytes.length; i++) {
    str += String.fromCharCode(bytes[i]);
  }
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateVerifier(length = 64): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes).slice(0, length);
}

async function generateChallenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}

export function parseSpotifyUri(raw: string): { uri: string; isTrack: boolean } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(
    /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?(track|album|playlist)\/([a-zA-Z0-9]+)/i
  );
  if (urlMatch) {
    const type = urlMatch[1].toLowerCase();
    return { uri: `spotify:${type}:${urlMatch[2]}`, isTrack: type === 'track' };
  }

  const uriMatch = trimmed.match(/^spotify:(track|album|playlist):([a-zA-Z0-9]+)$/i);
  if (uriMatch) {
    const type = uriMatch[1].toLowerCase();
    return { uri: `spotify:${type}:${uriMatch[2]}`, isTrack: type === 'track' };
  }

  return null;
}

/**
 * Pure frontend Spotify OAuth 2.0 (PKCE) + Spotify Web Playback SDK integration.
 * Plays full tracks directly in the browser with no backend server required.
 */
export class SpotifyPlayerService {
  private auth: StoredSpotifyAuth | null = null;
  private clientId: string;
  private player: SpotifySDKPlayer | null = null;
  private deviceId: string | null = null;
  private volume = 0.85;
  private sdkLoaded = false;

  private snapshot: SpotifyPlayerSnapshot = {
    connected: false,
    connecting: false,
    deviceReady: false,
    playing: false,
    trackName: '',
    artistName: '',
    error: '',
    playlists: [],
  };

  private listeners = new Set<(snap: SpotifyPlayerSnapshot) => void>();

  constructor() {
    const envClient = (import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined) ?? '';
    const savedClient = localStorage.getItem(CLIENT_ID_STORAGE_KEY) ?? '';
    this.clientId = (savedClient || envClient).trim();
    this.loadStoredAuth();
  }

  public getRedirectUri(): string {
    return `${window.location.origin}/`;
  }

  public getClientId(): string {
    return this.clientId;
  }

  public setClientId(id: string): void {
    this.clientId = id.trim();
    try {
      localStorage.setItem(CLIENT_ID_STORAGE_KEY, this.clientId);
    } catch {
      // Ignore storage errors
    }
  }

  public getSnapshot(): SpotifyPlayerSnapshot {
    return this.snapshot;
  }

  public subscribe(listener: (snap: SpotifyPlayerSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Call once on app startup: completes any returning OAuth PKCE redirect
   * or reconnects an existing stored Spotify session.
   */
  public async init(): Promise<boolean> {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const authError = params.get('error');

    if (authError) {
      this.cleanQueryParams();
      this.patch({ error: `Spotify login canceled (${authError}).`, connecting: false });
      return false;
    }

    if (code) {
      this.cleanQueryParams();
      await this.exchangeCodeForToken(code);
      return this.snapshot.connected;
    }

    if (this.auth) {
      const token = await this.getValidAccessToken();
      if (token) {
        this.patch({ connected: true, connecting: true, error: '' });
        await this.initializeSdkPlayer();
        await this.fetchUserPlaylists();
        return true;
      }
    }

    return false;
  }

  public async beginLogin(clientIdInput?: string): Promise<void> {
    if (clientIdInput !== undefined) {
      this.setClientId(clientIdInput);
    }
    if (!this.clientId) {
      this.patch({ error: 'Paste your Spotify App Client ID first.' });
      return;
    }

    this.patch({ error: '', connecting: true });
    const verifier = generateVerifier(64);
    const challenge = await generateChallenge(verifier);
    sessionStorage.setItem(VERIFIER_STORAGE_KEY, verifier);

    const authUrl = new URL('https://accounts.spotify.com/authorize');
    authUrl.searchParams.set('client_id', this.clientId);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('redirect_uri', this.getRedirectUri());
    authUrl.searchParams.set('scope', SCOPES);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    authUrl.searchParams.set('code_challenge', challenge);

    window.location.assign(authUrl.toString());
  }

  public disconnect(): void {
    this.player?.disconnect();
    this.player = null;
    this.deviceId = null;
    this.auth = null;
    try {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    } catch {
      // ignore
    }
    this.patch({
      connected: false,
      connecting: false,
      deviceReady: false,
      playing: false,
      trackName: '',
      artistName: '',
      error: '',
      playlists: [],
    });
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.player && this.snapshot.deviceReady) {
      this.player.setVolume(this.volume).catch(() => {});
    }
  }

  public async playUri(rawUrlOrUri: string): Promise<boolean> {
    const parsed = parseSpotifyUri(rawUrlOrUri);
    if (!parsed) {
      this.patch({ error: 'Invalid Spotify link. Paste a playlist, album, or track URL.' });
      return false;
    }

    const token = await this.getValidAccessToken();
    if (!token || !this.deviceId) {
      this.patch({ error: 'Spotify player is still connecting. Try again in a moment.' });
      return false;
    }

    this.patch({ error: '' });
    // Activate audio element inside user gesture so browser autoplay permits full playback
    await this.player?.activateElement?.().catch(() => {});

    const body = parsed.isTrack
      ? { uris: [parsed.uri] }
      : { context_uri: parsed.uri };

    const res = await fetch(
      `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(this.deviceId)}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      }
    );

    if (!res.ok) {
      if (res.status === 403) {
        this.patch({ error: 'Full browser playback requires a Spotify Premium account.' });
      } else if (res.status === 404) {
        this.patch({ error: 'Player device not active yet—try pressing Play again.' });
      } else {
        this.patch({ error: `Spotify playback error (${res.status}).` });
      }
      return false;
    }

    return true;
  }

  public async togglePlay(): Promise<void> {
    if (!this.player) return;
    await this.player.activateElement?.().catch(() => {});
    await this.player.togglePlay().catch(() => {});
  }

  public async pause(): Promise<void> {
    if (!this.player || !this.snapshot.playing) return;
    await this.player.pause().catch(() => {});
  }

  public async nextTrack(): Promise<void> {
    if (!this.player) return;
    await this.player.nextTrack().catch(() => {});
  }

  public async previousTrack(): Promise<void> {
    if (!this.player) return;
    await this.player.previousTrack().catch(() => {});
  }

  // -------------------- OAuth PKCE & SDK Helpers --------------------

  private async exchangeCodeForToken(code: string): Promise<void> {
    const verifier = sessionStorage.getItem(VERIFIER_STORAGE_KEY);
    sessionStorage.removeItem(VERIFIER_STORAGE_KEY);
    if (!verifier || !this.clientId) {
      this.patch({ error: 'Missing PKCE verifier or Client ID. Try connecting again.' });
      return;
    }

    this.patch({ connecting: true, error: '' });
    try {
      const body = new URLSearchParams({
        client_id: this.clientId,
        grant_type: 'authorization_code',
        code,
        redirect_uri: this.getRedirectUri(),
        code_verifier: verifier,
      });

      const res = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      if (!res.ok) {
        throw new Error(`Token exchange failed (${res.status})`);
      }
      const data = (await res.json()) as {
        access_token: string;
        refresh_token?: string;
        expires_in: number;
      };

      this.auth = {
        clientId: this.clientId,
        accessToken: data.access_token,
        refreshToken: data.refresh_token ?? '',
        expiresAt: Date.now() + data.expires_in * 1000,
      };
      this.saveStoredAuth();
      this.patch({ connected: true, connecting: true, error: '' });
      await this.initializeSdkPlayer();
      await this.fetchUserPlaylists();
    } catch (err) {
      this.patch({
        connected: false,
        connecting: false,
        error: err instanceof Error ? err.message : 'Spotify login failed.',
      });
    }
  }

  private async getValidAccessToken(): Promise<string | null> {
    if (!this.auth) return null;
    // Refresh 2 minutes before expiry
    if (Date.now() < this.auth.expiresAt - 120_000) {
      return this.auth.accessToken;
    }
    if (!this.auth.refreshToken) {
      this.disconnect();
      return null;
    }

    try {
      const body = new URLSearchParams({
        client_id: this.auth.clientId,
        grant_type: 'refresh_token',
        refresh_token: this.auth.refreshToken,
      });
      const res = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      if (!res.ok) {
        this.disconnect();
        return null;
      }
      const data = (await res.json()) as {
        access_token: string;
        refresh_token?: string;
        expires_in: number;
      };
      this.auth = {
        clientId: this.auth.clientId,
        accessToken: data.access_token,
        refreshToken: data.refresh_token || this.auth.refreshToken,
        expiresAt: Date.now() + data.expires_in * 1000,
      };
      this.saveStoredAuth();
      return this.auth.accessToken;
    } catch {
      return null;
    }
  }

  private async initializeSdkPlayer(): Promise<void> {
    await this.loadSpotifySdkScript();
    if (!window.Spotify) {
      this.patch({ connecting: false, error: 'Spotify Web Playback SDK failed to load.' });
      return;
    }

    this.player?.disconnect();
    const player = new window.Spotify.Player({
      name: 'Stillwater Tape Deck',
      getOAuthToken: (cb) => {
        void this.getValidAccessToken().then((t) => {
          if (t) cb(t);
        });
      },
      volume: this.volume,
    });

    player.addListener('ready', (payload) => {
      const { device_id } = payload as { device_id: string };
      this.deviceId = device_id;
      this.patch({ connected: true, connecting: false, deviceReady: true, error: '' });
    });

    player.addListener('not_ready', () => {
      this.deviceId = null;
      this.patch({ deviceReady: false });
    });

    player.addListener('player_state_changed', (payload) => {
      const state = payload as SpotifyWebPlaybackState | null;
      if (!state) {
        this.patch({ playing: false });
        return;
      }
      const track = state.track_window?.current_track;
      this.patch({
        playing: !state.paused,
        trackName: track?.name ?? '',
        artistName: track?.artists.map((a) => a.name).join(', ') ?? '',
      });
    });

    player.addListener('account_error', () => {
      this.patch({
        connecting: false,
        error: 'Spotify Premium is required for full in-browser playback.',
      });
    });

    player.addListener('authentication_error', () => {
      this.disconnect();
      this.patch({ error: 'Spotify session expired. Please reconnect.' });
    });

    this.player = player;
    await player.connect();
  }

  private loadSpotifySdkScript(): Promise<void> {
    if (this.sdkLoaded && window.Spotify) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      window.onSpotifyWebPlaybackSDKReady = () => {
        this.sdkLoaded = true;
        resolve();
      };
      if (document.getElementById('spotify-web-playback-sdk')) {
        if (window.Spotify) {
          this.sdkLoaded = true;
          resolve();
        }
        return;
      }
      const script = document.createElement('script');
      script.id = 'spotify-web-playback-sdk';
      script.src = 'https://sdk.scdn.co/spotify-player.js';
      script.async = true;
      document.head.appendChild(script);
    });
  }

  private async fetchUserPlaylists(): Promise<void> {
    const token = await this.getValidAccessToken();
    if (!token) return;
    try {
      const res = await fetch('https://api.spotify.com/v1/me/playlists?limit=25', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        items: { id: string; name: string; uri: string; tracks: { total: number } }[];
      };
      const playlists: SpotifyPlaylistItem[] = (data.items ?? [])
        .filter((p) => Boolean(p && p.uri))
        .map((p) => ({
          id: p.id,
          name: p.name,
          uri: p.uri,
          trackCount: p.tracks?.total ?? 0,
        }));
      this.patch({ playlists });
    } catch {
      // Non-fatal if playlists fail to load
    }
  }

  private cleanQueryParams(): void {
    const url = new URL(window.location.href);
    url.searchParams.delete('code');
    url.searchParams.delete('state');
    url.searchParams.delete('error');
    window.history.replaceState({}, document.title, url.pathname + url.search);
  }

  private loadStoredAuth(): void {
    try {
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as StoredSpotifyAuth;
      if (parsed.accessToken && parsed.clientId) {
        this.auth = parsed;
        if (!this.clientId) {
          this.clientId = parsed.clientId;
        }
      }
    } catch {
      // ignore
    }
  }

  private saveStoredAuth(): void {
    if (!this.auth) return;
    try {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(this.auth));
    } catch {
      // ignore
    }
  }

  private patch(next: Partial<SpotifyPlayerSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...next };
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}
