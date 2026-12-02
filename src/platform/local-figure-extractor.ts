import { execFile } from 'child_process';
import { realpath } from 'fs/promises';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import type { Entry } from '../core';
import type { FigureProvider, FigureRef } from '../figures/figure.service';

export interface LocalFigureOptions {
  enabled: boolean;
  pythonPath: string;
  scriptPath: string;
  outputFolder: string;
}

const Manifest = z.object({
  directory: z.string(),
  figures: z
    .array(
      z.object({
        label: z.string(),
        caption: z.string(),
        page: z.number().int().positive(),
        file: z.string(),
      }),
    )
    .max(2000),
  warnings: z.array(z.string()),
});
type FigureManifest = z.infer<typeof Manifest>;

function localPdf(entry: Entry): string {
  const pdf = [
    ...entry.attachments.map((item) => item.path),
    ...(entry.files ?? []),
  ].find(
    (item): item is string => typeof item === 'string' && /\.pdf$/i.test(item),
  );
  if (!pdf) throw new Error('No local PDF attachment was found');
  return pdf.startsWith('file:') ? fileURLToPath(pdf) : pdf;
}

function runExtractor(
  options: LocalFigureOptions,
  pdf: string,
  output: string,
): Promise<string> {
  if (
    !path.isAbsolute(options.pythonPath) ||
    !path.isAbsolute(options.scriptPath)
  ) {
    throw new Error(
      'Configure the local figure extractor executable and script paths',
    );
  }
  return new Promise<string>((resolve, reject) => {
    execFile(
      options.pythonPath,
      [options.scriptPath, pdf, '--output', output],
      {
        timeout: 120000,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
      },
      (error, result, stderr) => {
        if (error) reject(new Error(stderr.trim() || error.message));
        else resolve(result);
      },
    );
  });
}

function inside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return (
    relative === '' ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== '..' &&
      !path.isAbsolute(relative))
  );
}

async function canonicalPath(target: string): Promise<string> {
  try {
    return await realpath(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    const parent = path.dirname(target);
    if (parent === target) throw error;
    return path.join(await canonicalPath(parent), path.basename(target));
  }
}

export class LocalFigureExtractor implements FigureProvider {
  constructor(
    private basePath: string | (() => string),
    private options: () => LocalFigureOptions,
    private notify: (message: string) => void = () => undefined,
  ) {}

  async prepare(entry: Entry, notePath: string): Promise<FigureRef[]> {
    const options = this.options();
    if (!options.enabled) return [];
    const basePath =
      typeof this.basePath === 'function' ? this.basePath() : this.basePath;
    if (!path.isAbsolute(basePath))
      throw new Error('A local vault path is required');
    const root = await realpath(basePath);
    const output = await canonicalPath(
      path.resolve(root, options.outputFolder),
    );
    if (!inside(root, output) || output === root) {
      throw new Error('Figure output must be a folder inside the vault');
    }
    this.notify('Extracting paper figures locally…');
    const stdout = await runExtractor(options, localPdf(entry), output);
    const manifest = Manifest.parse(JSON.parse(stdout));
    const directory = await canonicalPath(path.resolve(manifest.directory));
    if (!inside(output, directory))
      throw new Error('Extractor returned an invalid output directory');
    const figures = this.references({ ...manifest, directory }, root, notePath);
    this.notify(
      `Imported ${figures.length} paper figures.${manifest.warnings.length ? ` ${manifest.warnings.length} caption candidate(s) could not be matched.` : ''}`,
    );
    return figures;
  }

  private references(
    manifest: FigureManifest,
    basePath: string,
    notePath: string,
  ): FigureRef[] {
    const directory = path.resolve(manifest.directory);
    return manifest.figures.map((figure) => {
      if (
        path.basename(figure.file) !== figure.file ||
        !figure.file.endsWith('.png')
      ) {
        throw new Error('Extractor returned an invalid figure filename');
      }
      const vaultPath = path
        .relative(basePath, path.join(directory, figure.file))
        .split(path.sep)
        .join('/');
      const relative = path.posix.relative(
        path.posix.dirname(notePath),
        vaultPath,
      );
      return {
        label: figure.label,
        caption: figure.caption.replace(/[\\`*_{}[\]()#+\-.!|<>]/g, '\\$&'),
        page: figure.page,
        imagePath: relative.split('/').map(encodeURIComponent).join('/'),
      };
    });
  }
}
