export interface TemplateFileRecord {
  readonly fileName: string;
  readonly yamlText: string;
  readonly sha256: string;
}

export interface FileTemplateLoaderPort {
  listTemplateFiles(): readonly TemplateFileRecord[];
  readTemplateFileByName(fileName: string): TemplateFileRecord | null;
}

export interface ExplorerBundleAssets {
  readonly shellHtml: string;
  readonly inlineCss: string;
  readonly inlineJs: string;
  readonly appCommitHash: string;
  readonly baseAssetBytes?: number;
}

export interface ExplorerBundleLoaderPort {
  loadBundleAssets(): ExplorerBundleAssets;
}
