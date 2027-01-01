import { vi } from "vitest";
import type { AssetsApi } from "./useAssets.ts";

export const testAssetsApi = (overrides: Partial<AssetsApi> = {}): AssetsApi => ({
  assets: [],
  loading: false,
  error: "",
  refresh: vi.fn(),
  importImage: vi.fn(),
  rename: vi.fn(),
  generate: vi.fn(),
  save: vi.fn(),
  favorite: vi.fn(),
  accept: vi.fn(),
  commentArt: vi.fn(),
  artPreview: vi.fn(),
  comment: vi.fn(),
  creator: vi.fn(),
  community: {
    browse: vi.fn(),
    file: vi.fn(),
    action: vi.fn(),
    add: vi.fn(),
    importWorktree: vi.fn(),
  },
  file: vi.fn(),
  upload: vi.fn(),
  ...overrides,
});
