# AGENTS.md (stock-vouchers, backend): vales de movimiento y revisión

> **Archivo sugerido:** `stock-vouchers/AGENTS.md` en inventory-core (confirmar ruta).
> **Alcance:** contrato gateway ↔ microservicio, validaciones, entidad de cabecera y enums.
> **No cubre:** la lógica de `StockVouchersService` del microservicio (no revisada).

## 1. Flujo

Front → Gateway (`/stock-vouchers`, HTTP) → mensaje `{ cmd }` → inventory-core.

El gateway envía `user = { userId (JWT sub), companyId, branchId }`.

## 2. Endpoints

| HTTP | `cmd` | Notas |
|---|---|---|
| `GET /stock-vouchers` | `list_stock_vouchers` | Ver 3.1 |
| `POST /stock-vouchers` | `create_stock_voucher` | Multipart: `data` + `photos_<n>` |
| `GET /stock-vouchers/:id` | `get_stock_voucher_detail` | |
| `PATCH /stock-vouchers/:id/review` | `review_stock_voucher` | Ver 3.2 |
| `POST /stock-vouchers/auto-seen` | `mark_stock_voucher_auto_seen` | Ver 3.3 |
| `GET /stock-vouchers/new-data` | `get_stock_voucher_new_data` | Datos del formulario |
| `GET /stock-vouchers/products/:productId/lots` | `search_stock_voucher_lots` | Usa `user.branchId` |
| `GET /stock-vouchers/lots/:lotId/units` | `list_stock_voucher_lot_units` | IMEI/serial |
| `GET /stock-vouchers/orders/:orderId` | `get_order_stock_summary` | |
| `GET /stock-vouchers/donors?orderId&q` | `search_stock_voucher_donors` | |
| `POST /stock-vouchers/transfer` | `transfer_stock_voucher_between_orders` | |

Las rutas literales se declaran antes de `:id`.

### Anulaciones

`StockVouchersCancellationController` atiende `approve_spare_cancellation` con `{ id, dto, user }` y llama a `approveCancellation`. No se revisó su ruta en el gateway. El `id` no se valida como UUID en el controller.

## 3. Notificaciones y revisión

### 3.1 Filtros del listado (`ListStockVouchersQueryDto`)

- Paginación y orden: `page`, `limit` (1–100), `sortBy` (`createdAt`, `code`), `sortDir`.
- Filtros: `direction`, `reasonId`, `employeeId`, `orderId`, `from`, `to` (AAAA-MM-DD), `search` (máx. 100).
- Revisión: `reviewStatus` (`PENDING`, `ACCEPTED`, `REJECTED`), `autoUnseen`.
- Otros: `includeFilters`, `transferOnly`, `cancelPending`.

### 3.2 Revisar

- `data`: `{ decision: 'ACCEPT' | 'REJECT', note? }`, `note` máx. 500.
- El DTO del gateway **no** exige `note` al rechazar (el front sí).
- Solo acepta fotos en `photos_0`.

### 3.3 Autoaceptadas vistas

`{ ids }`: de 1 a 100 UUID v4.

## 4. Fotos

Solo imágenes, máx. 5 por línea, 5 MB por foto ya procesada y 25 MB en total. Viajan serializadas en base64 por RabbitMQ.

## 5. Controller del microservicio

- Todo handler de `StockVouchersController` exige `companyId` y `userId`.
- `run()`: relanza `RpcException`, envuelve `HttpException` y convierte el resto en 500 con log.
- Los ids se validan con `uuid()`; `orderId` debe ser entero positivo.

## 6. Entidad `StockVoucher` (cabecera)

- Inmutable: un error se corrige con un retorno (`IN`) que referencia el vale original.
- Únicos: `(companyId, code)` y `(companyId, clientRequestId)`.
- `requestHash` acompaña a `clientRequestId` (uso no revisado, probablemente idempotencia).
- `originVoucherId` es obligatorio si y solo si `direction = IN`.
- `orderId` y `orderNumber` van juntos o ambos nulos.
- `employeeId`, `orderId` y `orderNumber` apuntan a réplicas sin FK.

## 7. Enums

- `VoucherDirection`: `OUT` (salida), `IN` (retorno).
- `ReasonOrderLink`: `REQUIRED`, `FORBIDDEN`.
- Estados de orden: 8 entregada, 9 pasar a bodega, 10 en inventario.
- No se pueden vincular repuestos nuevos en 8, 9 y 10.
- No se pueden registrar retornos en 8.

## 8. Pendientes y riesgos

- **Permisos:** `review` y `auto-seen` tienen `@Groups()` vacío con comentario de "pon el grupo real". `transfer` usa `'GRUPO_INVENTARIO'`, marcado para ajustar. El front limita la campanita a `COMPANY_ADMIN`, `ADMINS` y `CONTADOR`; confirmar que el backend aplique lo mismo.
- **Sucursal en lotes:** el comentario del gateway dice "sucursal principal", pero el código usa la del usuario.
- **Borrado en cascada:** la relación con `CompanyReplica` usa `onDelete: 'CASCADE'`, así que borrar la empresa borra sus vales.

## 9. Sin documentar

- Reglas de `PENDING`, autoaceptación, efecto de aceptar/rechazar en el stock y anulaciones.
- Entidades de líneas, revisión y motivos.
- DTOs de alta y traspaso.
