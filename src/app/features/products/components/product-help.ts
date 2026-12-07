export const PRODUCT_HELP = {
    basePrice:
        'Precio de venta sugerido. Solo precarga el precio al registrar un ingreso; cada lote guarda su propio precio, así que cambiarlo aquí no modifica lotes ya creados.',
    installationPrice:
        'Lo que se cobra por instalar este producto, aparte de su precio. Vacío = sin precio de instalación; 0 = instalación gratis.',
    usages:
        'Define para qué sirve el producto: se vende, se usa como repuesto en reparaciones o es personalizable. Debe tener al menos uno.',
    hasTax: 'Marca si el producto lleva impuesto. Es el valor por defecto del ingreso; cada lote guarda su copia.',
    priceIncludesTax:
        'Indica si el precio ya trae el impuesto incluido o si se suma aparte. Solo tiene sentido si el producto aplica impuesto.',
    billableInSales: 'Si el producto se puede facturar en ventas. Es el valor por defecto del ingreso.',
    billableInRepairOrders:
        'Si el producto se puede facturar en órdenes de reparación. Requiere que sea facturable en ventas.',
} as const;