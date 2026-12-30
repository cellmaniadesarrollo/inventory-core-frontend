# AGENTS.md — sales-orders (pedidos de venta)

Frontend de inventario (Angular). Responder y escribir los textos de la interfaz en español.

## Estructura

- `pages/sales-order-form`: crear pedido y, opcionalmente, registrar el abono inicial.
- `pages/sales-order-detail`: detalle, abonos y facturación.
- `pages/sales-order-list`: listado de pedidos.
- `services/sales-orders.service.ts`: llamadas al backend.
- `types/sales-order.types.ts`: tipos del módulo.
- `sales-orders.routes.ts`: rutas (la lista es `/pedidos`).

## Convenciones

- Componentes con `inject()`, signals y control de flujo `@if` / `@for`.
- Formularios reactivos con `NonNullableFormBuilder`.
- Estilos con clases utilitarias y `surface-card`, `input-field`, `btn-primary`.
- Los montos se redondean a 2 decimales.

## Reglas de negocio

### Crear pedido
- Cada envío lleva un `clientRequestId` que se conserva al reintentar, para no duplicar.
- El precio de la línea es estimado; el real lo fija el backend al reservar stock.
- Cada línea envía `description`, `quantity`, `unitPrice` y, si se usó la selección rápida,
  `brandId`, `brandName`, `modelId`, `modelName` y `partType`.
- No quitar esos campos: órdenes los necesita para las solicitudes de repuesto.
- Al limpiar los selectores (`clearingPicker`) no se deben borrar los datos de la línea.
- Si el pedido se crea y el abono falla, se reintenta solo el abono.

### Detalle y facturación
- La factura sale a nombre del cliente del pedido (`customerId`); no se vuelve a elegir.
- El buscador de cliente solo aparece si no se pudieron cargar sus datos.
- El botón "Facturar" va en la tarjeta superior, solo con etapa `LISTO_PARA_FACTURAR`,
  y pide confirmación antes de emitir.
- Consumidor final: máximo $50 (el servidor también lo valida).
- Los abonos no se editan ni se borran; solo se anulan.
- La forma de pago `20` exige número de referencia y admite comprobante.

### Etapas (`stage`, las calcula el backend)
`POR_IDENTIFICAR`, `ESPERANDO_MERCADERIA`, `SIN_CONEXION_INVENTARIO`, `PENDIENTE_PAGO`,
`LISTO_PARA_FACTURAR`, `SALDO_A_FAVOR`, `CANCELLED`, `INVOICED`.

## Integración con órdenes (repuestos)

El frontend no crea solicitudes. Al crear el pedido, `ms-billing` publica en Kafka
`sales-order.parts-requested` lo que falta en stock, y `ms-orders` crea las solicitudes.
En órdenes se identifican como `[PV-<número de pedido>]`.

Limitaciones actuales:
- Cancelar un pedido o cambiar un producto no actualiza sus solicitudes.
- Si Kafka falla al crear el pedido, la solicitud se pierde.

## Antes de terminar un cambio

- Ejecutar `ng build`.
- Si cambian los campos de una línea, actualizar también el DTO del gateway
  (`sales-order-gateway.dto.ts`) y `ms-billing`.