export type CatalogKey = 'types' | 'colors' | 'qualities' | 'names' | 'usages' | 'specs' | 'conditions';

export interface CatalogItem {
    id: string;
    name: string;
    isSystem?: boolean;
    [key: string]: unknown;
}