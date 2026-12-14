// UI state of the music panel that should survive switching tabs or closing the panel.
import { create } from "zustand";
import type { Imported, PlaylistRow, Track } from "./api";

export interface MusicUiState {
  query: string;
  source: "youtube" | "audius";
  results: Track[] | null;
  searching: boolean;
  searchError: string | null;
  imported: Imported | null;
  importing: boolean;
  radioQuery: string;
  radioTag: string;
  stations: Track[] | null;
  radioLoading: boolean;
  radioError: string | null;
  localTracks: Track[] | null;
  localLoading: boolean;
  localFilter: string;
  playlists: PlaylistRow[] | null;
  openPlaylist: string | null;
  trending: Track[] | null;
}

export const useMusicUi = create<MusicUiState>(() => ({
  query: "",
  source: "youtube",
  results: null,
  searching: false,
  searchError: null,
  imported: null,
  importing: false,
  radioQuery: "",
  radioTag: "lofi",
  stations: null,
  radioLoading: false,
  radioError: null,
  localTracks: null,
  localLoading: false,
  localFilter: "",
  playlists: null,
  openPlaylist: null,
  trending: null,
}));
