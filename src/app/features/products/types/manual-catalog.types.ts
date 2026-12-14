export type ModelCategory = 'phone' | 'tablet' | 'laptop' | 'smartwatch' | 'desktop' | 'other';

export const MODEL_CATEGORIES: { value: ModelCategory; label: string }[] = [
    { value: 'phone', label: 'Teléfono' },
    { value: 'tablet', label: 'Tablet' },
    { value: 'laptop', label: 'Laptop' },
    { value: 'smartwatch', label: 'Smartwatch' },
    { value: 'desktop', label: 'Escritorio / All-in-one' },
    { value: 'other', label: 'Otro' },
];

export interface SpecItemInput { key: string; value: string; }
export interface SpecGroupInput { category: string; items: SpecItemInput[]; }

export interface ManualBrand { id: number; sourceId: string; name: string; }

export interface CreateManualBrandRequest { name: string; }
export interface CreateManualBrandResponse { brand: ManualBrand; created: boolean; }

export interface CreateManualModelRequest {
    brandId: number;
    name: string;
    category: ModelCategory;
    description?: string;
    imgUrl?: string;
    technicalModels?: string[];
    groups?: SpecGroupInput[];
}
export interface CreateManualModelResponse {
    sourceId: string;
    numericId: number;
    brand: ManualBrand;
}