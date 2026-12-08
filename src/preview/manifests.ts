// Fixture manifests for the dev-only preview (preview/vite.config.ts aliases both manifests here).
export const CATALOG_FILE = 'catalog-fixture.json';
export const PROFILE_FILES: { core: string; composition: string } | null = {
  core: 'table-core-fixture.json',
  composition: 'table-composition-fixture.json',
};
