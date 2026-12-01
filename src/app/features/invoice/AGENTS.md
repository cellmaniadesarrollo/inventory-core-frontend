## 1. Estado

| Pantalla | Ruta | Guard | Estado |
|---|---|---|---|
| Documentos (listado unificado) | `/facturas` | `roleGuard` `ACCESS.invoices` (en `app.routes.ts`) | Facturas, notas de crédito/débito, recibos y retornos en una sola lista, con tiempo real |
| Nueva venta | `/facturas/nueva` | el de `/facturas` | Una venta genera factura SRI y/o recibo |
| Catálogo de servicios | `/facturas/servicios` | `roleGuard` `MANAGEMENT_GROUPS` | Ver sección 4 |
| Corregir factura | `/facturas/corregir/:id` | `adminGuard` | Corrige comprador, código, descripción, precio e IVA y reenvía |
| Nota de crédito | `/facturas/notas-credito/nueva[/:id]` | `adminGuard` | Sobre facturas autorizadas |
| Retorno | `/facturas/retornos/nuevo[/:id]` | `roleGuard` `MANAGEMENT_GROUPS` | Sobre recibos emitidos |

Rutas en `invoices.routes.ts` (`INVOICES_ROUTES`), cargadas con `loadChildren` desde `app.routes.ts` (path `facturas`). Los enlaces relativos del listado (`retornos/nuevo`, `notas-credito/nueva`, `corregir`) dependen de estar bajo `/facturas`.

## 2. Estructura

```
features/invoice/
├── invoices.routes.ts
├── page/        # singular (la raíz usa `pages/`)
│   ├── invoice-list/  invoice-form/  invoice-fix/
│   ├── credit-note-form/  return-form/  service-catalog/
├── components/  # service-dialog/, discount-dialog/, service-picker-dialog/ (los dos últimos sin ver)
├── services/    # invoice.service.ts (InvoicesService), sales.service.ts (SalesService),
│                # discounts.service.ts (DiscountsService), services-catalog(s).service.ts
└── types/       # billing-service.type.ts, invoice.type.ts, sale-product.type.ts
```

### Dependencias con otras features
- `invoice-form` importa de **clients**: `ClientBillingDialog`, `ClientsService`, `BillingClient`, `BillingDialogResult`. También `getCatalogs()` y `searchByText()`.
- `invoice-form` importa de **signature**: `EmissionPointService` y `EmissionPoint`.
- Usa de `shared`: `ScanSearch` y `ScannedLabel` (`shared/utils/qr-label`).
- `invoice-list` usa `RealtimeService` (`core/services/realtime.service`).

## 3. Permisos de la feature

Valores de `core/constants/groups.ts` (verificados):
- `GROUPS`: `COMPANY_ADMIN`, `ADMINS`, `CASHIERS`, `BOSS`, `CONTADOR`, `VENDEDOR`.
- `ADMIN_GROUPS` = COMPANY_ADMIN, ADMINS.
- `MANAGEMENT_GROUPS` = ADMIN_GROUPS + BOSS + CONTADOR.
- `ALL_ACCESS_GROUPS` = MANAGEMENT_GROUPS + VENDEDOR.
- `ACCESS.invoices` = `ALL_ACCESS_GROUPS`.
- **`CASHIERS` existe pero no está en ninguna lista de acceso**: un usuario solo con ese grupo no entra a ninguna pantalla.

Guards:
- `roleGuard` lee `route.data['roles']`. Sin grupo permitido y sin acceso a `ACCESS.dashboard`, redirige a `/login` (el usuario ve "La navegación fue rechazada").
- `adminGuard`: si no hay sesión → `/login`; si no es admin → `/`.
- Un usuario sin grupos asignados en el backend no entra a ninguna pantalla; los grupos se asignan en el backend. Revisar primero `groups` del token.

Quién ve qué:
- `/facturas` y `/facturas/nueva`: cualquier grupo de `ALL_ACCESS_GROUPS` (incluye `VENDEDOR`).
- Botón "Retorno" y "Devolver": `canManage()` (`MANAGEMENT_GROUPS`).
- Botón "Nota de crédito", "Emitir nota de crédito" y "Corregir y reenviar": `isAdmin()`.
- Ocultar en la UI no protege el endpoint (sin confirmar que el backend exija los mismos grupos).
## 5. Listado de documentos (`InvoiceList`)

- Une dos fuentes: `InvoicesService.list()` (facturas y notas) y `SalesService.listReceipts()` (recibos y retornos). Ambas responden `{ items }`. **No hay paginación ni filtros de servidor**: todo se filtra y ordena en el cliente.
- Si una fuente falla, muestra lo de la otra con aviso. Si fallan las dos, el aviso es "No se pudieron cargar los documentos.".
- Se mapea a `DocItem` con `toInvoiceItem` y `toReceiptItem`. El mismo mapeo sirve para la carga HTTP y para el evento en vivo.
- `kind` de facturas sale de `documentTypeCode`: `'01'` FACTURA, `'04'` NOTA_CREDITO, `'05'` NOTA_DEBITO. Recibos: `kind === 'RETORNO'` → RETORNO, si no, RECIBO.
- Número de factura: `series.slice(0,3)-series.slice(3)-sequence`. Recibos usan `number` tal cual.
- Orden: `createdAt` descendente. Chips por tipo, solo los que tienen documentos.
- **Tiempo real:** `realtime.on('invoice.updated')` y `on('receipt.updated')` hacen `upsert` por `kind + id`. Al reconectar, recarga (`wasConnected`).
- Estados de factura: `BORRADOR`, `FIRMADO`, `RECIBIDO`, `PPR`, `AUT`, `NAT`, `DEVUELTO`. Estados de recibo: `EMITIDO`, `ANULADO`.
- Reglas de botones:
  - `canRetry`: FACTURA o NOTA_CREDITO en `BORRADOR`, `FIRMADO`, `RECIBIDO` o `PPR`.
  - `canPrint`: FACTURA en `AUT`, o RECIBO en `EMITIDO`.
  - `canCredit`: admin y FACTURA en `AUT`.
  - `canFix`: admin, FACTURA en `DEVUELTO` o `NAT`.
  - `canReturn`: `canManage` y RECIBO en `EMITIDO`.
- `retry` y `print` bloquean el doble clic con un signal de id en curso (`retrying`, `printing`). El mensaje de impresión desaparece a los 4 s (`setTimeout`).
- `modifiedNumber` y `relatedNumber` solo resuelven si el documento relacionado está en la lista cargada.
- Los totales se muestran como llegan (string).

## 6. Nueva venta (`InvoiceForm`)

- Una venta puede generar **una factura SRI** (líneas `billable = true`) **y un recibo** (el resto). Se envían en paralelo con `forkJoin([invoice$, receipt$])`; si solo hay un tipo, el otro es `of(null)`.
- **Idempotencia:** `invoiceRequestId` y `receiptRequestId` se generan una vez por instancia de la página (`crypto.randomUUID()`) y se reutilizan en reintentos. Si uno falla, reintentar no duplica el otro.
- La fecha de emisión es la de guardar (`todayLocal()`). No se elige.
- **IVA fijo 15%** (`VAT_PCT`), código `VAT_CODE = '4'` (asumido, sin confirmar con el catálogo del backend). El control `vatRateCode` está deshabilitado.
- **Precios:**
  - La factura lleva `unitPrice` SIN IVA.
  - El recibo envía `unitPrice = withVat(unitPrice)` (CON IVA).
  - En productos del sistema: si `lot.hasTax` es true, `salePrice` incluye IVA y se divide entre 1.15; si no, es el precio sin IVA.
- Productos del sistema (`locked`): solo cantidad y descuento son editables. Por serial, la cantidad queda fija en 1. Por lote, la cantidad máxima es `lot.available`. `billable` lo define `lot.billableInSales`.
- Servicios (`ServicePickerDialog`) y líneas manuales: el usuario elige factura o recibo en la línea. Un servicio repetido en factura solo suma 1 a la cantidad. `serviceId` **aún no se envía al backend**.
- **Descuentos:** catálogo en `discounts()` (vía `DiscountsService.available()`, tratado como arreglo). `PERCENT` = bruto × %. `AMOUNT` = monto con IVA convertido a base sin IVA, sin superar el bruto. Se envía solo `discountId`; el servidor calcula el monto.
- **Vista previa** (`preview`) en centavos, informativa; el valor oficial lo calcula el servidor. Es una excepción a "solo se muestran, no se calculan" de la raíz.
- **Comprador:**
  - Búsqueda con debounce de 300 ms y mínimo 2 caracteres (`ClientsService.searchByText`).
  - Enter elige el primer resultado. "+ Nuevo" abre `ClientBillingDialog`.
  - "Consumidor final": tipo `'07'`, número `'9999999999999'`.
  - Es obligatorio solo si hay líneas de factura. El recibo envía `buyerIdNumber` y `buyerName` opcionales.
  - Aviso si consumidor final supera 5000 centavos ($50); "verifica el tope vigente" (valor del código, sin confirmar).
- **Punto de emisión:** sale de `auth.user().branchId` con `EmissionPointService.listMine(branchId)`. Elige el `isDefault` o el primero; sin lista, se envía `undefined` y el backend usa el por defecto. Si no hay `branchId` en la sesión, no se puede guardar.
- **Impresión:** `printChoice` (`NONE`, `INVOICE`, `RECEIPT`, `BOTH`) se manda como `autoPrint` en cada request. La factura se imprime al autorizarse; el recibo, al guardar.
- Pago: una sola `paymentMethod` y un solo pago por el total de la factura. El recibo envía `paymentMethod` y `total`.
- Enter no envía el formulario (`blockEnter`); solo el botón Guardar.
- QR: `onScan` asume `label.batch` = número de lote (**PENDIENTE** confirmar el formato en `labels/`).
- Al guardar con éxito navega a `/facturas`.

## 7. Corregir factura (`InvoiceFix`)

- Carga `InvoicesService.get(id)` y `vatRates()` con `forkJoin`.
- Solo se puede corregir en `DEVUELTO` o `NAT` (`canCorrect`); si no, muestra aviso con el estado.
- Editable: tipo y número de identificación, nombre, dirección, correo y, por línea, `mainCode`, `description`, `unitPrice` (sin IVA) y `vatRateCode`. **Cantidad y descuento no se pueden cambiar.**
- Llama `InvoicesService.correct(id, {...})`. **No usa `clientRequestId`.** Al éxito, `location.back()`. Un 403 muestra "No tienes permisos para corregir facturas.".
- Aquí el IVA se elige de `rates()`, a diferencia de la venta nueva (IVA fijo 15%).
- Los tipos de identificación están fijos en el `.ts` (`ID_TYPES`: 04 RUC, 05 Cédula, 06 Pasaporte, 07 Consumidor final, 08 Exterior).
- El total mostrado es aproximado; el backend recalcula.

## 8. Nota de crédito (`CreditNoteForm`)

- Candidatas: `InvoicesService.list()` filtrado en el cliente por `documentTypeCode === '01'` y `statusCode === 'AUT'`. Búsqueda local por nombre, cédula/RUC o número (mínimo 2 caracteres, máximo 8 resultados).
- Con `:id` en la ruta, selecciona esa factura al cargar. Cada selección carga `InvoicesService.get(id)` y **genera un `requestId` nuevo**; se mantiene en reintentos.
- Solo si `statusCode === 'AUT'` y hay líneas con `pendingQuantity > 0`.
- Cada línea: `quantity` entre 0 y `pendingQuantity` (si falta, usa `quantity`). Líneas ya devueltas quedan deshabilitadas. Botones "Todo" y "Nada".
- Campos: `issueDate` (editable, `min` = fecha de la factura, formato `AAAA-MM-DD`) y `reason` (obligatorio, máx. 300).
- Envío: `createNoteCredit` → `InvoicesService.createCreditNote({ clientRequestId, modifiedDocumentId, issueDate, reason, lines: [{ sourceLineId, quantity }] })`. `returnStock` está comentado: el stock se reingresa automáticamente al autorizarse la nota.
- Al éxito muestra `done` con el número; el envío al SRI es en segundo plano. 403 → "No tienes permisos para emitir notas de crédito.".

## 9. Retorno (`ReturnForm`)

- Misma estructura que la nota de crédito, pero sobre recibos: `SalesService.listReceipts()` filtrado por `kind === 'RECIBO'` y `statusCode === 'EMITIDO'`; detalle con `getReceipt(id)`.
- Línea: `quantity` entre 0 y `pendingQuantity`. Muestra `returnedQuantity`.
- Envío: `SalesService.createReturn({ clientRequestId, relatedReceiptId, issueDate, lines: [{ sourceLineId, quantity }] })`. `requestId` nuevo al cambiar de recibo.
- El stock se reingresa automáticamente; no hay desglose de IVA (el estimado es total sin IVA aparte).
- 403 → "No tienes permisos para registrar retornos.".
## 10. Reglas / NO hacer (propias de esta feature)

- No omitir `canCreateType` al abrir `ServiceDialog`.
- No guardar el precio con IVA en servicios: se envía el subtotal.
- No enviar `code` al crear un servicio.
- No enviar `unitPrice` con IVA en facturas; solo en recibos (`withVat`).
- No generar un `clientRequestId` nuevo en un reintento de venta, nota de crédito o retorno. Solo cambia al cambiar de factura o recibo.
- No agregar un grupo a un guard sin actualizar `core/constants/groups.ts`.
- No registrar rutas de facturas fuera de `invoices.routes.ts`.

## 11. Pendientes

- **Nombre del servicio del catálogo:** el comentario de cabecera dice `services-catalog.service.ts`, pero los imports usan `services-catalogs.service`. Confirmar y unificar.
- `service-catalog`, `invoice-fix`, `credit-note-form` y `return-form` no tienen `styleUrl` (la raíz pide 3 archivos por componente).
- `CASHIERS` no está en ninguna lista de acceso: confirmar si es intencional.
- `serviceId` de las líneas aún no se envía al backend.
- Confirmar el código SRI `'4'` = 15% (`VAT_CODE`) y el tope de consumidor final ($50).
- El comentario de `invoice-form` dice que `GET /discounts` devuelve `{ items }`, pero el código usa la respuesta como arreglo.
- `ClientBillingDialog` se abre sin `data` (marcado "ASUMIDO" en el código): verificar contra el diálogo real.
- Listado de documentos sin paginación: puede crecer sin límite.
- Código sin uso en `invoice-form`: `rateLabel`, `invalid()`, `rates()` (solo valida que no esté vacío).
- Confirmar que el listado de servicios y tipos devuelve arreglo (asumido).
- Confirmar que el backend exige `ADMINS` o `COMPANY_ADMIN` en `POST /billing-services/types`.

## 12. Datos que NO están en el contexto

- `invoice.service.ts`, `sales.service.ts`, `discounts.service.ts`: rutas reales de los endpoints.
- `types/invoice.type.ts` y `types/sale-product.type.ts`.
- `DiscountDialog`, `ServicePickerDialog`, `ClientBillingDialog`, `ScanSearch`, `RealtimeService`, `EmissionPointService`.
- Contratos del backend de facturas, notas de crédito, recibos y retornos.
- Si `/facturas` y `/facturas/nueva` tienen validación de rol en el backend.