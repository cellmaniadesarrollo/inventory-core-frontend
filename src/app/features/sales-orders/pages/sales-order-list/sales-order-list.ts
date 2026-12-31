import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SalesOrdersService } from '../../services/sales-orders.service';

@Component({
  selector: 'app-sales-order-list',
  imports: [CurrencyPipe, DatePipe, RouterLink],
  templateUrl: './sales-order-list.html',
  styleUrl: './sales-order-list.css',
})
export class SalesOrderList implements OnInit {
  private readonly service = inject(SalesOrdersService);

  readonly orders = signal<any[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');

  ngOnInit() {
    this.service.list().subscribe({
      next: (res) => {
        this.orders.set(res.items);
        this.loading.set(false);
      },
      error: (e) => {
        this.error.set(e.error?.message ?? 'No se pudieron cargar los pedidos');
        this.loading.set(false);
      },
    });
  }

  statusLabel(status: string) {
    return status === 'OPEN' ? 'Abierto' : status;
  }
}