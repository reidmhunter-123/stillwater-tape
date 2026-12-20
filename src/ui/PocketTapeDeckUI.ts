import { TAPE_PRESETS, type AdaptiveAudioEngine } from '../audio/AdaptiveAudioEngine';
import type { SpotifyPlayerService } from '../audio/SpotifyPlayerService';
import type { MemoryStore } from '../core/MemoryStore';
import type {
  MusicSourceMode,
  ResolutionPreset,
  SceneId,
  TapePresetId,
} from '../core/types';
import {
  TRACK_COUNT,
  TRACKS_PER_SIDE,
  keepsakeForTrack,
  placeForTrack,
  type KeepsakeDefinition,
  type TapeSide,
} from '../story/keepsakes';

const RES_ORDER: ResolutionPreset[] = ['ultra', 'classic', 'dream', 'hd'];
const RES_LABELS: Record<ResolutionPreset, string> = {
  ultra: 'ULTRA 200P',
  classic: 'CLASSIC PS1',
  dream: 'SOFT DREAM',
  hd: 'HD DREAM',
};

export interface TapeDeckCallbacks {
  onClose: () => void;
  onReplayKeepsake: (keepsake: KeepsakeDefinition) => void;
  onHintLockedTrack?: (track: number) => void;
}

/**
 * Retro handheld Pocket Tape Deck UI + ambient whisper subtitles.
 * Supports 4 switchable built-in dream-jazz tapes, clickable stem toggles,
 * local MP3/WAV/OGG file playback (with optional Lo-Fi Tape FX),
 * and full Spotify Account login via OAuth PKCE + Web Playback SDK.
 */
export class PocketTapeDeckUI {
  private readonly memory: MemoryStore;
  private readonly audio: AdaptiveAudioEngine;
  private readonly spotify: SpotifyPlayerService;
  private readonly callbacks: TapeDeckCallbacks;

  private readonly deckEl = document.getElementById('tape-deck')!;
  private readonly closeBtn = document.getElementById('deck-close-btn')!;
  private readonly cassetteNameEl = document.getElementById('cassette-name');
  private readonly tapeSideBtn = document.getElementById('tape-side-btn');
  private readonly cassetteTitleEl = document.getElementById('cassette-label-title')!;
  private readonly cassetteStatusEl = document.getElementById('cassette-status')!;
  private readonly sceneSwitcher = document.getElementById('scene-switcher');

  // Music Source tabs & panels
  private readonly tabBuiltin = document.getElementById('src-tab-builtin')!;
  private readonly tabLocal = document.getElementById('src-tab-local')!;
  private readonly tabSpotify = document.getElementById('src-tab-spotify')!;
  private readonly panelBuiltin = document.getElementById('music-panel-builtin')!;
  private readonly panelLocal = document.getElementById('music-panel-local')!;
  private readonly panelSpotify = document.getElementById('music-panel-spotify')!;
  private readonly tapeGrid = document.getElementById('tape-grid')!;

  // Local audio controls
  private readonly localInput = document.getElementById('local-audio-input') as HTMLInputElement;
  private readonly localLoadBtn = document.getElementById('local-load-btn')!;
  private readonly localFxBtn = document.getElementById('local-fx-btn')!;
  private readonly localTrackBar = document.getElementById('local-track-bar')!;
  private readonly localTrackName = document.getElementById('local-track-name')!;
  private readonly localPlayBtn = document.getElementById('local-play-btn')!;
  private readonly localEjectBtn = document.getElementById('local-eject-btn')!;

  // Spotify OAuth + Web Playback SDK controls
  private readonly spotifyAuthBox = document.getElementById('spotify-auth-box')!;
  private readonly spotifyPlayerBox = document.getElementById('spotify-player-box')!;
  private readonly spotifyRedirectEl = document.getElementById('spotify-redirect-uri')!;
  private readonly spotifyClientIdInput = document.getElementById(
    'spotify-client-id-input'
  ) as HTMLInputElement;
  private readonly spotifyConnectBtn = document.getElementById('spotify-connect-btn')!;
  private readonly spotifyConnBadge = document.getElementById('spotify-conn-badge')!;
  private readonly spotifyLogoutBtn = document.getElementById('spotify-logout-btn')!;
  private readonly spotifyPlaylistSelect = document.getElementById(
    'spotify-playlist-select'
  ) as HTMLSelectElement;
  private readonly spotifyPlayPlaylistBtn = document.getElementById('spotify-play-playlist-btn')!;
  private readonly spotifyInput = document.getElementById('spotify-url-input') as HTMLInputElement;
  private readonly spotifyLoadBtn = document.getElementById('spotify-load-btn')!;
  private readonly spotifyTrackName = document.getElementById('spotify-track-name')!;
  private readonly spotifyArtistName = document.getElementById('spotify-artist-name')!;
  private readonly spotifyPrevBtn = document.getElementById('spotify-prev-btn')!;
  private readonly spotifyPlayPauseBtn = document.getElementById('spotify-playpause-btn')!;
  private readonly spotifyNextBtn = document.getElementById('spotify-next-btn')!;
  private readonly spotifyErrorEl = document.getElementById('spotify-status')!;

  // Atmosphere controls
  private readonly rainBtn = document.getElementById('toggle-rain-btn')!;
  private readonly driftBtn = document.getElementById('toggle-drift-btn')!;
  private readonly resBtn = document.getElementById('toggle-res-btn')!;
  private readonly captionsBtn = document.getElementById('toggle-captions-btn')!;
  private readonly camDriftBtn = document.getElementById('toggle-cam-drift-btn');
  private readonly fullscreenBtn = document.getElementById('toggle-fullscreen-btn');
  private readonly dawnToggleRow = document.getElementById('dawn-toggle-row');
  private readonly dawnBtn = document.getElementById('toggle-dawn-btn');
  private readonly resetBtn = document.getElementById('reset-memory-btn')!;

  // Mixer faders
  private readonly faderMusic = document.getElementById('fader-music') as HTMLInputElement;
  private readonly faderAmbience = document.getElementById('fader-ambience') as HTMLInputElement;
  private readonly faderRain = document.getElementById('fader-rain') as HTMLInputElement;
  private readonly faderHiss = document.getElementById('fader-hiss') as HTMLInputElement;
  private readonly valMusic = document.getElementById('val-music')!;
  private readonly labelAmbience = document.getElementById('label-ambience');
  private readonly valAmbience = document.getElementById('val-ambience')!;
  private readonly valRain = document.getElementById('val-rain')!;
  private readonly valHiss = document.getElementById('val-hiss')!;

  private readonly stemsGrid = document.getElementById('stems-grid')!;
  private readonly relicList = document.getElementById('relic-list')!;
  private readonly relicCount = document.getElementById('relic-count')!;
  private readonly deckSceneStat = document.getElementById('deck-scene-stat');
  private readonly fishCount = document.getElementById('fish-count')!;

  private readonly whisperEl = document.getElementById('memory-whisper')!;
  private readonly whisperTitle = this.whisperEl.querySelector('.whisper-title')!;
  private readonly whisperLine = this.whisperEl.querySelector('.whisper-line')!;
  private whisperTimer: number | null = null;

  private open = false;
  private sourceMode: MusicSourceMode = 'builtin';
  private tapeSide: TapeSide = 'A';
  private lastPlaylistCount = -1;

  constructor(
    memory: MemoryStore,
    audio: AdaptiveAudioEngine,
    spotify: SpotifyPlayerService,
    callbacks: TapeDeckCallbacks
  ) {
    this.memory = memory;
    this.audio = audio;
    this.spotify = spotify;
    this.callbacks = callbacks;

    this.spotifyRedirectEl.textContent = this.spotify.getRedirectUri();
    this.spotifyClientIdInput.value = this.spotify.getClientId();
    const savedSpotifyUrl = this.memory.getAtmosphere().spotifyUrl;
    if (savedSpotifyUrl) {
      this.spotifyInput.value = savedSpotifyUrl;
    }

    this.bindEvents();
    this.memory.subscribe(() => this.render());
    this.spotify.subscribe((snap) => {
      if (snap.playing) {
        this.audio.setBuiltinMusicEnabled(false);
        if (this.audio.getLocalAudioInfo().playing) {
          this.audio.toggleLocalPlayPause();
        }
      }
      this.render();
    });

    this.render();
  }

  public isOpen(): boolean {
    return this.open;
  }

  public getSelectedSide(): TapeSide {
    return this.tapeSide;
  }

  public setOpen(open: boolean): void {
    this.open = open;
    this.deckEl.classList.toggle('deck-closed', !open);
    if (open) {
      this.render();
    }
  }

  public selectSpotifyTab(): void {
    this.sourceMode = 'spotify';
    this.render();
  }

  public showWhisper(
    title: string,
    line: string,
    durationMs = 6800,
    variant: 'story' | 'guide' = 'story'
  ): void {
    if (variant === 'story' && !this.memory.getAtmosphere().whispersEnabled) return;
    if (this.whisperTimer !== null) {
      window.clearTimeout(this.whisperTimer);
    }
    this.whisperEl.classList.toggle('guide-mode', variant === 'guide');
    this.whisperTitle.textContent = title;
    this.whisperLine.textContent = line;
    this.whisperEl.classList.remove('hidden');
    void this.whisperEl.offsetWidth;
    this.whisperEl.classList.add('visible');

    this.whisperTimer = window.setTimeout(() => {
      this.whisperEl.classList.remove('visible');
      this.whisperTimer = window.setTimeout(() => {
        this.whisperEl.classList.add('hidden');
      }, 1150);
    }, durationMs);
  }

  public render(): void {
    const atmo = this.memory.getAtmosphere();
    const localInfo = this.audio.getLocalAudioInfo();
    const sp = this.spotify.getSnapshot();

    // Music source tabs
    this.tabBuiltin.classList.toggle('active', this.sourceMode === 'builtin');
    this.tabLocal.classList.toggle('active', this.sourceMode === 'local');
    this.tabSpotify.classList.toggle('active', this.sourceMode === 'spotify');
    this.panelBuiltin.classList.toggle('hidden', this.sourceMode !== 'builtin');
    this.panelLocal.classList.toggle('hidden', this.sourceMode !== 'local');
    this.panelSpotify.classList.toggle('hidden', this.sourceMode !== 'spotify');

    // Update spinning cassette label
    if (sp.playing && sp.trackName) {
      this.cassetteTitleEl.textContent = sp.trackName.toUpperCase();
      this.cassetteStatusEl.textContent = `SPOTIFY · ${sp.artistName || 'FULL PLAYBACK'}`;
    } else if (this.sourceMode === 'local' && localInfo.loaded) {
      this.cassetteTitleEl.textContent = `CUSTOM — ${localInfo.fileName.toUpperCase()}`;
      this.cassetteStatusEl.textContent = atmo.localTapeFx
        ? 'LOCAL TAPE · LO-FI REVERB ON'
        : 'LOCAL TAPE · CLEAN STEREO';
    } else {
      const preset = TAPE_PRESETS[atmo.tapePreset];
      this.cassetteTitleEl.textContent = preset.cassetteTitle;
      this.cassetteStatusEl.textContent = preset.subtitle;
    }

    // Highlight active location scene button
    if (this.sceneSwitcher) {
      const sceneBtns = this.sceneSwitcher.querySelectorAll<HTMLButtonElement>('[data-scene]');
      for (const btn of Array.from(sceneBtns)) {
        btn.classList.toggle('active', btn.dataset.scene === atmo.activeScene);
      }
    }

    // Built-in tape buttons
    const tapeBtns = this.tapeGrid.querySelectorAll<HTMLButtonElement>('[data-tape]');
    for (const btn of Array.from(tapeBtns)) {
      btn.classList.toggle('active', btn.dataset.tape === atmo.tapePreset);
    }

    // Local audio state
    this.localFxBtn.textContent = `LO-FI FX: ${atmo.localTapeFx ? 'ON' : 'OFF'}`;
    this.localFxBtn.classList.toggle('active', atmo.localTapeFx);
    this.localTrackBar.classList.toggle('hidden', !localInfo.loaded);
    if (localInfo.loaded) {
      this.localTrackName.textContent = localInfo.fileName;
      this.localPlayBtn.textContent = localInfo.playing ? 'PAUSE' : 'PLAY';
    }

    // Spotify OAuth + Web Playback SDK UI
    this.spotifyAuthBox.classList.toggle('hidden', sp.connected);
    this.spotifyPlayerBox.classList.toggle('hidden', !sp.connected);
    if (sp.connected) {
      this.spotifyConnBadge.textContent = sp.deviceReady
        ? 'CONNECTED · STILLWATER DECK READY'
        : 'CONNECTING SPOTIFY PLAYER...';
      this.spotifyTrackName.textContent = sp.trackName || 'Ready to play full tracks';
      this.spotifyArtistName.textContent =
        sp.artistName || 'Pick a playlist above or paste any Spotify link';
      this.spotifyPlayPauseBtn.textContent = sp.playing ? 'PAUSE' : 'PLAY';

      if (sp.playlists.length !== this.lastPlaylistCount) {
        this.lastPlaylistCount = sp.playlists.length;
        const prevValue = this.spotifyPlaylistSelect.value;
        this.spotifyPlaylistSelect.innerHTML = '';
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent =
          sp.playlists.length > 0
            ? `Your playlists (${sp.playlists.length})...`
            : 'No playlists found — paste a URL below';
        this.spotifyPlaylistSelect.appendChild(placeholder);
        for (const pl of sp.playlists) {
          const opt = document.createElement('option');
          opt.value = pl.uri;
          opt.textContent = `${pl.name} (${pl.trackCount})`;
          this.spotifyPlaylistSelect.appendChild(opt);
        }
        if (prevValue) {
          this.spotifyPlaylistSelect.value = prevValue;
        }
      }
    }

    if (sp.error) {
      this.spotifyErrorEl.textContent = sp.error;
      this.spotifyErrorEl.classList.remove('hidden');
    } else {
      this.spotifyErrorEl.classList.add('hidden');
    }

    // Scene-aware Atmosphere & Mixer labels
    const rainLabel =
      atmo.activeScene === 'zen-garden'
        ? 'COURTYARD RAIN'
        : atmo.activeScene === 'sunset-beach'
          ? 'COASTAL RAIN'
          : atmo.activeScene === 'snow-station'
            ? 'HEAVY BLIZZARD'
            : 'RAIN ON LAKE';
    this.rainBtn.textContent = `${rainLabel}: ${atmo.rainEnabled ? 'ON' : 'OFF'}`;
    this.rainBtn.classList.toggle('active', atmo.rainEnabled);

    if (this.labelAmbience) {
      this.labelAmbience.textContent =
        atmo.activeScene === 'zen-garden'
          ? 'BAMBOO, WIND & BASIN'
          : atmo.activeScene === 'sunset-beach'
            ? 'OCEAN SURF & BREEZE'
            : atmo.activeScene === 'snow-station'
              ? 'WINTER WIND & RAILS'
              : 'LAKE, PINES & CABIN';
    }

    if (this.deckSceneStat) {
      if (atmo.activeScene === 'zen-garden') {
        this.deckSceneStat.innerHTML = 'PLACE: <strong>AUTUMN · ZEN GARDEN</strong>';
      } else if (atmo.activeScene === 'sunset-beach') {
        this.deckSceneStat.innerHTML = 'PLACE: <strong>LATE SUMMER · SHORE</strong>';
      } else if (atmo.activeScene === 'snow-station') {
        this.deckSceneStat.innerHTML = 'PLACE: <strong>WINTER · SNOW STATION</strong>';
      } else {
        this.deckSceneStat.innerHTML = `CAUGHT FISH: <strong id="fish-count">${this.memory.getFishCaught()}</strong>`;
      }
    }

    this.driftBtn.textContent = `HIDE HUD: ${atmo.driftMode ? 'ON' : 'OFF'}`;
    this.driftBtn.classList.toggle('active', atmo.driftMode);

    this.resBtn.textContent = `PS1: ${RES_LABELS[atmo.resolutionPreset]}`;

    this.captionsBtn.textContent = `WHISPERS: ${atmo.whispersEnabled ? 'ON' : 'OFF'}`;
    this.captionsBtn.classList.toggle('active', atmo.whispersEnabled);

    if (this.camDriftBtn) {
      this.camDriftBtn.textContent = `DRIFT CAM: ${atmo.cameraDrift ? 'ON' : 'OFF'}`;
      this.camDriftBtn.classList.toggle('active', atmo.cameraDrift);
    }

    if (this.fullscreenBtn) {
      const isFs = Boolean(document.fullscreenElement);
      this.fullscreenBtn.textContent = `FULLSCREEN: ${isFs ? 'ON' : 'OFF'}`;
      this.fullscreenBtn.classList.toggle('active', isFs);
    }

    if (this.dawnToggleRow && this.dawnBtn) {
      const unlocked = this.memory.isEndingReached();
      this.dawnToggleRow.classList.toggle('hidden', !unlocked);
      if (unlocked) {
        const isDawn = this.memory.isDawnActive();
        this.dawnBtn.textContent = isDawn ? 'LAKE TIME: DAWN' : 'LAKE TIME: 02:14 AM';
        this.dawnBtn.classList.toggle('active', isDawn);
      }
    }

    // Mixer faders
    const m = atmo.mixer;
    this.faderMusic.value = String(Math.round(m.music * 100));
    this.faderAmbience.value = String(Math.round(m.ambience * 100));
    this.faderRain.value = String(Math.round(m.rain * 100));
    this.faderHiss.value = String(Math.round(m.hiss * 100));
    this.valMusic.textContent = `${Math.round(m.music * 100)}%`;
    this.valAmbience.textContent = `${Math.round(m.ambience * 100)}%`;
    this.valRain.textContent = `${Math.round(m.rain * 100)}%`;
    this.valHiss.textContent = `${Math.round(m.hiss * 100)}%`;

    // Only show Built-in Synth Stems when on TAPES tab (keeps Spotify / Local view super clean!)
    const stemsSection = this.stemsGrid.closest('.deck-section');
    stemsSection?.classList.toggle('hidden', this.sourceMode !== 'builtin');

    // Active dream-jazz stems (clickable when unlocked)
    const stems = this.audio.getStemSnapshot();
    this.stemsGrid.innerHTML = '';
    for (const s of stems) {
      const pill = document.createElement('span');
      if (s.unlocked) {
        pill.className = `stem-pill ${s.muted ? 'muted' : 'on'}`;
        pill.title = s.muted ? 'Click to unmute stem' : 'Click to mute stem';
        pill.addEventListener('click', () => {
          this.audio.playUiClick();
          this.audio.toggleStemMute(s.id);
          this.render();
        });
      } else {
        pill.className = 'stem-pill';
        pill.title = 'Recover more tracks on the tape to unlock this stem';
      }
      pill.textContent = s.label;
      this.stemsGrid.appendChild(pill);
    }

    this.renderTape();
  }

  /** The keepsake tape: soaked label, Side A / Side B flip, and 12 tracks per side. */
  private renderTape(): void {
    if (this.cassetteNameEl) {
      this.cassetteNameEl.textContent = this.memory.getTapeLabel();
    }
    if (this.tapeSideBtn) {
      this.tapeSideBtn.textContent =
        this.tapeSide === 'A' ? `SIDE A · 1–${TRACKS_PER_SIDE}` : `SIDE B · ${TRACKS_PER_SIDE + 1}–${TRACK_COUNT}`;
    }

    this.relicCount.textContent = `${this.memory.getFoundTrackCount()}/${TRACK_COUNT}`;

    const first = this.tapeSide === 'A' ? 1 : TRACKS_PER_SIDE + 1;
    this.relicList.innerHTML = '';
    for (let track = first; track < first + TRACKS_PER_SIDE; track++) {
      const keepsake = keepsakeForTrack(track);
      const found = keepsake ? this.memory.hasKeepsake(keepsake) : false;
      const place = placeForTrack(track);

      const row = document.createElement('div');
      row.className = `relic-row ${found ? 'found' : 'locked'}`;

      const main = document.createElement('span');
      main.className = 'relic-row-main';

      const num = document.createElement('span');
      num.className = 'relic-row-track';
      num.textContent = String(track).padStart(2, '0');

      const name = document.createElement('span');
      name.className = 'relic-row-name';
      name.textContent = found && keepsake ? keepsake.name : '· · · tape hiss · · ·';

      main.append(num, name);
      if (place) {
        const placeEl = document.createElement('span');
        placeEl.className = 'relic-row-place';
        placeEl.textContent = place.label;
        main.appendChild(placeEl);
      }

      const tag = document.createElement('span');
      tag.className = 'relic-row-tag';
      tag.textContent = found ? 'PLAY ▸' : 'HINT ?';

      row.append(main, tag);
      if (found && keepsake) {
        row.title = keepsake.tag;
        row.addEventListener('click', () => {
          this.callbacks.onReplayKeepsake(keepsake);
        });
      } else {
        row.title = 'Click for a spoiler-free hint on how to find this track';
        row.addEventListener('click', () => {
          this.callbacks.onHintLockedTrack?.(track);
        });
      }
      this.relicList.appendChild(row);
    }
  }

  private setSourceMode(mode: MusicSourceMode): void {
    this.sourceMode = mode;
    if (mode === 'builtin') {
      this.audio.setBuiltinMusicEnabled(true);
      if (this.audio.getLocalAudioInfo().playing) {
        this.audio.toggleLocalPlayPause();
      }
      void this.spotify.pause();
    } else if (mode === 'local') {
      if (this.audio.getLocalAudioInfo().loaded) {
        this.audio.setBuiltinMusicEnabled(false);
      }
      void this.spotify.pause();
    } else if (mode === 'spotify') {
      if (this.audio.getLocalAudioInfo().playing) {
        this.audio.toggleLocalPlayPause();
      }
    }
    this.render();
  }

  private bindEvents(): void {
    this.tapeSideBtn?.addEventListener('click', () => {
      this.audio.playUiClick();
      this.tapeSide = this.tapeSide === 'A' ? 'B' : 'A';
      this.renderTape();
    });

    this.closeBtn.addEventListener('click', () => {
      this.audio.playUiClick();
      this.callbacks.onClose();
    });

    // Location Scene Switcher (01 Dark Lake / 02 Zen Garden)
    this.sceneSwitcher?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-scene]');
      if (!btn || !btn.dataset.scene) return;
      this.audio.playUiClick();
      this.memory.setActiveScene(btn.dataset.scene as SceneId);
    });

    // Source tabs
    this.tabBuiltin.addEventListener('click', () => {
      this.audio.playUiClick();
      this.setSourceMode('builtin');
    });
    this.tabLocal.addEventListener('click', () => {
      this.audio.playUiClick();
      this.setSourceMode('local');
    });
    this.tabSpotify.addEventListener('click', () => {
      this.audio.playUiClick();
      this.setSourceMode('spotify');
    });

    // Built-in tape buttons
    this.tapeGrid.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tape]');
      if (!btn || !btn.dataset.tape) return;
      this.audio.playUiClick();
      this.memory.setTapePreset(btn.dataset.tape as TapePresetId);
      this.setSourceMode('builtin');
    });

    // Local audio loader
    this.localLoadBtn.addEventListener('click', () => {
      this.audio.playUiClick();
      this.localInput.click();
    });

    this.localInput.addEventListener('change', async () => {
      const file = this.localInput.files?.[0];
      if (!file) return;
      try {
        this.audio.setBuiltinMusicEnabled(false);
        void this.spotify.pause();
        await this.audio.loadLocalAudioFile(file);
        this.sourceMode = 'local';
        this.render();
      } catch {
        this.localTrackName.textContent = 'Could not play audio file';
      }
      this.localInput.value = '';
    });

    this.localFxBtn.addEventListener('click', () => {
      this.audio.playUiClick();
      this.memory.setLocalTapeFx(!this.memory.getAtmosphere().localTapeFx);
    });

    this.localPlayBtn.addEventListener('click', () => {
      this.audio.playUiClick();
      this.audio.toggleLocalPlayPause();
      this.render();
    });

    this.localEjectBtn.addEventListener('click', () => {
      this.audio.playUiClick();
      this.audio.ejectLocalAudio();
      this.audio.setBuiltinMusicEnabled(true);
      this.setSourceMode('builtin');
    });

    // Spotify OAuth Login & Full Playback controls
    this.spotifyConnectBtn.addEventListener('click', () => {
      this.audio.playUiClick();
      void this.spotify.beginLogin(this.spotifyClientIdInput.value);
    });
    this.spotifyClientIdInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void this.spotify.beginLogin(this.spotifyClientIdInput.value);
      }
    });
    this.spotifyLogoutBtn.addEventListener('click', () => {
      this.audio.playUiClick();
      this.spotify.disconnect();
      this.audio.setBuiltinMusicEnabled(true);
      this.render();
    });

    this.spotifyPlayPlaylistBtn.addEventListener('click', async () => {
      const uri = this.spotifyPlaylistSelect.value;
      if (!uri) return;
      this.audio.playUiClick();
      this.audio.setBuiltinMusicEnabled(false);
      await this.spotify.playUri(uri);
    });

    this.spotifyLoadBtn.addEventListener('click', async () => {
      const raw = this.spotifyInput.value.trim();
      if (!raw) return;
      this.audio.playUiClick();
      this.memory.setSpotifyUrl(raw);
      this.audio.setBuiltinMusicEnabled(false);
      await this.spotify.playUri(raw);
    });
    this.spotifyInput.addEventListener('keydown', async (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const raw = this.spotifyInput.value.trim();
        if (!raw) return;
        this.memory.setSpotifyUrl(raw);
        this.audio.setBuiltinMusicEnabled(false);
        await this.spotify.playUri(raw);
      }
    });

    this.spotifyPrevBtn.addEventListener('click', () => {
      this.audio.playUiClick();
      void this.spotify.previousTrack();
    });
    this.spotifyPlayPauseBtn.addEventListener('click', () => {
      this.audio.playUiClick();
      this.audio.setBuiltinMusicEnabled(false);
      void this.spotify.togglePlay();
    });
    this.spotifyNextBtn.addEventListener('click', () => {
      this.audio.playUiClick();
      void this.spotify.nextTrack();
    });

    // Atmosphere toggles
    this.rainBtn.addEventListener('click', () => {
      this.audio.playUiClick();
      this.memory.setRainEnabled(!this.memory.getAtmosphere().rainEnabled);
    });

    this.driftBtn.addEventListener('click', () => {
      this.audio.playUiClick();
      this.memory.setDriftMode(!this.memory.getAtmosphere().driftMode);
    });

    this.resBtn.addEventListener('click', () => {
      this.audio.playUiClick();
      const current = this.memory.getAtmosphere().resolutionPreset;
      const next = RES_ORDER[(RES_ORDER.indexOf(current) + 1) % RES_ORDER.length];
      this.memory.setResolutionPreset(next);
    });

    this.captionsBtn.addEventListener('click', () => {
      this.audio.playUiClick();
      this.memory.setWhispersEnabled(!this.memory.getAtmosphere().whispersEnabled);
    });

    this.camDriftBtn?.addEventListener('click', () => {
      this.audio.playUiClick();
      this.memory.setCameraDrift(!this.memory.getAtmosphere().cameraDrift);
    });

    this.fullscreenBtn?.addEventListener('click', () => {
      this.audio.playUiClick();
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      } else {
        void document.documentElement.requestFullscreen().catch(() => {});
      }
    });

    this.dawnBtn?.addEventListener('click', () => {
      this.audio.playUiClick();
      this.memory.setDawnActive(!this.memory.isDawnActive());
    });

    document.addEventListener('fullscreenchange', () => {
      this.render();
    });

    // Mixer faders
    this.faderMusic.addEventListener('input', () => {
      this.memory.setMixerValue('music', Number(this.faderMusic.value) / 100);
    });
    this.faderAmbience.addEventListener('input', () => {
      this.memory.setMixerValue('ambience', Number(this.faderAmbience.value) / 100);
    });
    this.faderRain.addEventListener('input', () => {
      this.memory.setMixerValue('rain', Number(this.faderRain.value) / 100);
    });
    this.faderHiss.addEventListener('input', () => {
      this.memory.setMixerValue('hiss', Number(this.faderHiss.value) / 100);
    });

    this.resetBtn.addEventListener('click', () => {
      this.audio.playUiClick();
      this.memory.resetAllMemories();
    });
  }
}
