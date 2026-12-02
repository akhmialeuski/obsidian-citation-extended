import type { Entry } from '../core';
import type { FigureRef } from '../core/types/figure';
export type { FigureRef } from '../core/types/figure';

export interface FigureProvider {
  prepare(entry: Entry, notePath: string): Promise<FigureRef[]>;
}
